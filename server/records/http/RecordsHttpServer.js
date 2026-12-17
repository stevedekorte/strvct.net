"use strict";

/**
 * The records protocol over plain HTTP: `POST <basePath>/<route>` with a JSON
 * body, answered with JSON. A refusal answers `{ error, code }` with the
 * status its code stands for. Node's http module only.
 *
 *   const server = new RecordsHttpServer({ service, identity, allowedOrigins });
 *   await server.listen(8787, "127.0.0.1");
 *
 * `allowedOrigins` lists the browser origins (scheme, host and port) that may
 * call it from a page; none by default.
 *
 * `records-watch` (when the service has a notifier) answers a stream of
 * Server-Sent Events instead of one JSON answer:
 *
 *   event: ready     data: { versions: { poolId: version }, refused: [poolId] }
 *   event: version   data: { poolId, version }      (as commits land)
 *   : ping                                          (every heartbeatMs, for proxies)
 *
 * It is a POST like every route, so a client reads it with fetch (EventSource
 * can only GET and cannot send a token) and reconnects itself.
 *
 * With blobs (core/BlobService.js), two more paths take raw bytes:
 * `GET <basePath>/blobs/<hash>` serves a blob to anyone holding its hash,
 * and `PUT <basePath>/blobs/<hash>?expires=…&signature=…` takes the bytes
 * for an upload URL that blob-upload-url signed.
 */

const http = require("node:http");

const WATCH_ROUTE = "records-watch";
const CLOSE_GRACE_MS = 2000;

const STATUS_FOR_CODE = {
    "invalid-argument": 400,
    "unauthenticated": 401,
    "permission-denied": 403,
    "not-found": 404,
    "failed-precondition": 409,
    "payload-too-large": 413,
    "unavailable": 503
};

class RecordsHttpServer {

    /**
     * @param {Object} options - { service: RecordsService, identity, basePath?: "/records", allowedOrigins?: [], heartbeatMs?: 25000 }
     */
    constructor (options) {
        this._heartbeatMs = options.heartbeatMs || 25000;
        this._watchStreams = new Set();
        this._isClosing = false;
        this._service = options.service;
        this._identity = options.identity;
        this._basePath = options.basePath || "/records";
        this._allowedOrigins = new Set(options.allowedOrigins || []);
        this._server = http.createServer((request, response) => this.handle(request, response));
    }

    service () {
        return this._service;
    }

    identity () {
        return this._identity;
    }

    basePath () {
        return this._basePath;
    }

    server () {
        return this._server;
    }

    /** The largest request body taken: a commit at the limit, with room for its JSON. */
    maxBodyBytes () {
        const limits = this.service().limits();
        const base64Blob = Math.ceil((limits.maxBlobBytes || 0) * 4 / 3); // upload-blob sends a blob as base64
        return Math.max(limits.maxBytesPerCommit * 2, base64Blob) + 1024 * 1024;
    }

    /** Starts listening; answers the port (useful with port 0). */
    listen (port = 8787, host = "127.0.0.1") {
        return new Promise((resolve, reject) => {
            this.server().once("error", reject);
            this.server().listen(port, host, () => resolve(this.server().address().port));
        });
    }

    /**
     * Stops listening. Open watch streams are cut (their sockets destroyed,
     * not ended: an ended stream's socket would linger as a keep-alive
     * connection and hold the close open), and so is a watch still opening
     * (openWatchStream checks). Requests in flight get CLOSE_GRACE_MS to
     * finish; then every connection left is cut.
     */
    close () {
        this._isClosing = true;
        const closed = new Promise(resolve => this.server().close(() => resolve()));
        this._watchStreams.forEach(response => response.destroy());
        this.server().closeIdleConnections();
        const cutoff = setTimeout(() => this.server().closeAllConnections(), CLOSE_GRACE_MS);
        cutoff.unref();
        return closed.finally(() => clearTimeout(cutoff));
    }

    watchStreamCount () {
        return this._watchStreams.size;
    }

    // --- one request ---

    async handle (request, response) {
        this.addCorsHeaders(request, response);
        if (request.method === "OPTIONS") {
            response.writeHead(204).end();
            return;
        }
        try {
            const blobHash = this.blobHashOf(request);
            if (blobHash !== null) {
                await this.handleBlob(request, response, blobHash);
                return;
            }
            const name = this.routeNameOf(request);
            const uid = await this.identity().callerOf(request);
            const body = await this.readJsonBody(request);
            if (name === WATCH_ROUTE) {
                await this.openWatchStream(response, uid, body);
                return;
            }
            this.send(response, 200, await this.service().answer(name, uid, body));
        } catch (error) {
            this.sendError(response, error);
        }
    }

    // --- blobs ---

    /** The hash a blob path names, or null for any other path. */
    blobHashOf (request) {
        const path = new URL(request.url, "http://localhost").pathname;
        const prefix = this.basePath() + "/blobs/";
        return path.startsWith(prefix) ? decodeURIComponent(path.slice(prefix.length)) : null;
    }

    async handleBlob (request, response, hash) {
        const blobs = this.service().blobs();
        if (!blobs) this.refuse("not-found", "this server does not store blobs");
        if (request.method === "GET" || request.method === "HEAD") {
            await this.sendBlob(request, response, await blobs.readable(hash));
        } else if (request.method === "PUT") {
            this.send(response, 200, await blobs.putSigned(hash, new URL(request.url, "http://localhost").searchParams, request));
        } else {
            this.refuse("not-found", "GET or PUT a blob");
        }
    }

    async sendBlob (request, response, blob) {
        if (!blob) this.refuse("not-found", "no such blob");
        response.writeHead(200, { "Content-Type": blob.mimeType, "Content-Length": blob.bytes, "Cache-Control": "public, max-age=31536000, immutable" });
        if (request.method === "HEAD") {
            response.end();
            return;
        }
        blob.stream().on("error", () => response.destroy()).pipe(response);
    }

    // --- the watch stream ---

    /**
     * Opens the watch, then streams it: the ready event, then a version event
     * per notice. Notices that arrive while the watch opens wait for the
     * ready event. A refusal before the stream starts is a JSON error.
     */
    async openWatchStream (response, uid, body) {
        const early = [];
        let tell = notice => early.push(notice);
        const watch = await this.service().openWatch(uid, body, notice => tell(notice));
        if (this._isClosing || response.socket === null || response.socket.destroyed) { // the server closing, or the client gone, while the watch opened
            watch.close();
            response.destroy();
            return;
        }
        response.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", "Connection": "close", "X-Accel-Buffering": "no" });
        this.writeEvent(response, "ready", { versions: watch.versions, refused: watch.refused });
        tell = notice => this.writeEvent(response, "version", notice);
        early.forEach(tell);
        const heartbeat = setInterval(() => response.write(": ping\n\n"), this._heartbeatMs);
        this._watchStreams.add(response);
        response.on("close", () => {
            clearInterval(heartbeat);
            watch.close();
            this._watchStreams.delete(response);
        });
    }

    writeEvent (response, event, data) {
        response.write("event: " + event + "\ndata: " + JSON.stringify(data) + "\n\n");
    }

    routeNameOf (request) {
        const path = new URL(request.url, "http://localhost").pathname;
        const prefix = this.basePath() + "/";
        if (request.method !== "POST" || !path.startsWith(prefix)) this.refuse("not-found", "POST " + prefix + "<route>");
        return decodeURIComponent(path.slice(prefix.length));
    }

    async readJsonBody (request) {
        const chunks = [];
        let size = 0;
        for await (const chunk of request) {
            size += chunk.length;
            if (size > this.maxBodyBytes()) this.refuse("payload-too-large", "request body over " + this.maxBodyBytes() + " bytes");
            chunks.push(chunk);
        }
        const text = Buffer.concat(chunks).toString("utf8");
        if (text.length === 0) return {};
        try {
            return JSON.parse(text);
        } catch {
            return this.refuse("invalid-argument", "the body is not JSON");
        }
    }

    refuse (code, message) {
        const error = new Error(message);
        error.code = code;
        throw error;
    }

    addCorsHeaders (request, response) {
        const origin = request.headers.origin;
        if (origin && this._allowedOrigins.has(origin)) {
            response.setHeader("Access-Control-Allow-Origin", origin);
            response.setHeader("Vary", "Origin");
            response.setHeader("Access-Control-Allow-Methods", "GET, PUT, POST, OPTIONS");
            response.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
        }
    }

    send (response, status, answer) {
        response.writeHead(status, { "Content-Type": "application/json" });
        response.end(JSON.stringify(answer));
    }

    sendError (response, error) {
        const status = STATUS_FOR_CODE[error && error.code] || 500;
        if (status === 500) console.error("records server:", error);
        this.send(response, status, { error: (error && error.message) || "failed", code: status === 500 ? "internal" : error.code });
    }
}

module.exports = { RecordsHttpServer, STATUS_FOR_CODE };
