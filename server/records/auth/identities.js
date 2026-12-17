"use strict";

/**
 * Who an HTTP request comes from. An identity answers `callerOf(request)`:
 * a uid, or null for a caller not signed in. It may refuse a request
 * outright by throwing a protocol error.
 *
 *   DevIdentity     one local user, and only from this machine
 *   TokenIdentity   "Authorization: Bearer <token>", each token naming a user
 *
 * A JWT identity (Firebase ID tokens, a JWKS url) is planned; Plans/Records Server.
 */

const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

function refuse (code, message) {
    const error = new Error(message);
    error.code = code;
    throw error;
}

/**
 * Every request is the one local user. A request that does not come from
 * this machine is refused, so a dev server cannot be exposed by accident.
 */
class DevIdentity {

    constructor (uid = "local") {
        this._uid = uid;
    }

    uid () {
        return this._uid;
    }

    callerOf (request) {
        const address = request.socket && request.socket.remoteAddress;
        if (!LOOPBACK.has(address)) refuse("permission-denied", "the dev identity serves this machine only, not " + address);
        return this.uid();
    }
}

/** Bearer tokens, each naming a user: { "<token>": "<uid>" }. A request without one is not signed in. */
class TokenIdentity {

    constructor (usersByToken) {
        this._usersByToken = new Map(Object.entries(usersByToken || {}));
    }

    usersByToken () {
        return this._usersByToken;
    }

    callerOf (request) {
        const header = request.headers.authorization || "";
        if (!header.startsWith("Bearer ")) return null;
        const uid = this.usersByToken().get(header.slice("Bearer ".length));
        if (!uid) refuse("unauthenticated", "unknown token");
        return uid;
    }
}

module.exports = { DevIdentity, TokenIdentity };
