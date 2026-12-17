"use strict";

/**
 * Who may read and write a scope, from the server's own storage (Plans/Records
 * Server: scopes stay in the protocol; who belongs to one is the
 * authorizer's business):
 *
 *   - a caller's home scope is their uid, and they own it;
 *   - any other scope's members and roles ("owner", "editor", "viewer") are
 *     rows in the storage's scope_members; owners and editors write, viewers read;
 *   - a public scope is readable by anyone signed in.
 *
 * Who the caller is was decided before this, by the HTTP layer's identity
 * (http/identities.js).
 */

class ScopeAuthorizer {

    /**
     * @param {Object} storage - answers scopeRole, scopeIsPublic, setScopeRole, setScopeVisibility
     */
    constructor (storage) {
        this._storage = storage;
    }

    storage () {
        return this._storage;
    }

    homeScopeOf (uid) {
        return uid;
    }

    /** "owner", "editor", "viewer" or null; `reader` is the transaction when there is one. */
    async roleOf (uid, scopeId, reader) {
        if (scopeId === this.homeScopeOf(uid)) return "owner";
        return (reader || this.storage()).scopeRole(scopeId, uid);
    }

    async isPublic (scopeId, reader) {
        return (reader || this.storage()).scopeIsPublic(scopeId);
    }

    // --- administration ---

    /** Gives a user a role in a scope; null removes them. */
    async setRole (scopeId, uid, role) {
        if (role !== null && !["owner", "editor", "viewer"].includes(role)) throw new Error("unknown role " + role);
        return this.storage().setScopeRole(scopeId, uid, role);
    }

    /** "public" (readable by anyone signed in) or "private". */
    async setVisibility (scopeId, visibility) {
        return this.storage().setScopeVisibility(scopeId, visibility);
    }
}

module.exports = { ScopeAuthorizer };
