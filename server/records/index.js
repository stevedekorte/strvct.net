"use strict";

/**
 * The records reference server (Plans/Records Server): the protocol's core,
 * its SQLite storage, the scope authorizer, identities and the HTTP server.
 * `createRecordsServer` puts the usual ones together.
 */

const { RecordsService, PROTOCOL_VERSION } = require("./core/RecordsService");
const { InProcessNotifier } = require("./core/InProcessNotifier");
const { SqliteRecordsStorage } = require("./storage/SqliteRecordsStorage");
const { ScopeAuthorizer } = require("./auth/ScopeAuthorizer");
const { DevIdentity, TokenIdentity } = require("./auth/identities");
const { RecordsHttpServer } = require("./http/RecordsHttpServer");

/**
 * A records server on SQLite, not yet listening.
 * @param {Object} [options] - { database: a file path or ":memory:", identity: DevIdentity by default, allowedOrigins, limits, heartbeatMs }
 * @returns {{ http: RecordsHttpServer, service: RecordsService, storage: SqliteRecordsStorage, authorizer: ScopeAuthorizer, notifier: InProcessNotifier }}
 */
function createRecordsServer (options = {}) {
    const storage = new SqliteRecordsStorage(options.database || ":memory:");
    const authorizer = new ScopeAuthorizer(storage);
    const notifier = new InProcessNotifier();
    const service = new RecordsService({ storage, authorizer, notifier, limits: options.limits });
    const http = new RecordsHttpServer({ service, identity: options.identity || new DevIdentity(), allowedOrigins: options.allowedOrigins, heartbeatMs: options.heartbeatMs });
    return { http, service, storage, authorizer, notifier };
}

module.exports = {
    createRecordsServer, PROTOCOL_VERSION,
    RecordsService, InProcessNotifier, SqliteRecordsStorage, ScopeAuthorizer, DevIdentity, TokenIdentity, RecordsHttpServer
};
