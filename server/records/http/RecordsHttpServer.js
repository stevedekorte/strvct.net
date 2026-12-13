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
 */

const http = require("node:http");

const WATCH_ROUTE = "records-watch";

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
        return this.service().limits().maxBytesPerCommit * 2 + 1024 * 1024;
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
     * connection and hold the close open), so it does not wait on them.
     */
    close () {
        const closed = new Promise(resolve => this.server().close(() => resolve()));
        this._watchStreams.forEach(response => response.destroy());
        this.server().closeIdleConnections();
        return closed;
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
        if (response.socket === null || response.socket.destroyed) { // gone while the watch opened
            watch.close();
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
            response.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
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
