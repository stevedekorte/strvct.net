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
 */

const http = require("node:http");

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
     * @param {Object} options - { service: RecordsService, identity, basePath?: "/records", allowedOrigins?: [] }
     */
    constructor (options) {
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

    close () {
        return new Promise(resolve => this.server().close(() => resolve()));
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
            this.send(response, 200, await this.service().answer(name, uid, body));
        } catch (error) {
            this.sendError(response, error);
        }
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
