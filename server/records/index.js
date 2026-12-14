"use strict";

/**
 * The records reference server (Plans/Records Server): the protocol's core,
 * its SQLite storage, the scope authorizer, identities and the HTTP server.
 * `createRecordsServer` puts the usual ones together.
 */

const { RecordsService, PROTOCOL_VERSION } = require("./core/RecordsService");
const { InProcessNotifier } = require("./core/InProcessNotifier");
const { BlobService } = require("./core/BlobService");
const { FileBlobStore } = require("./blobs/FileBlobStore");
const { SqliteRecordsStorage } = require("./storage/SqliteRecordsStorage");
const { SpannerRecordsStorage, SPANNER_SCHEMA } = require("./storage/SpannerRecordsStorage");
const { ScopeAuthorizer } = require("./auth/ScopeAuthorizer");
const { DevIdentity, TokenIdentity } = require("./auth/identities");
const { RecordsHttpServer } = require("./http/RecordsHttpServer");

/**
 * A records server on SQLite, not yet listening.
 * @param {Object} [options] - { database: a file path or ":memory:", identity: DevIdentity by default, allowedOrigins, limits, heartbeatMs,
 *   blobDirectory: beside the database ("<database>.blobs"), or a temporary one for ":memory:"; maxBlobBytes }
 * @returns {{ http: RecordsHttpServer, service: RecordsService, storage: SqliteRecordsStorage, authorizer: ScopeAuthorizer,
 *   notifier: InProcessNotifier, blobs: BlobService, close: Function }} close() stops it all
 */
function createRecordsServer (options = {}) {
    const storage = new SqliteRecordsStorage(options.database || ":memory:");
    const authorizer = new ScopeAuthorizer(storage);
    const notifier = new InProcessNotifier();
    const files = new FileBlobStore(blobDirectoryFor(options));
    const blobs = new BlobService({ storage, authorizer, files, maxBlobBytes: options.maxBlobBytes });
    const service = new RecordsService({ storage, authorizer, notifier, blobs, limits: options.limits });
    const http = new RecordsHttpServer({ service, identity: options.identity || new DevIdentity(), allowedOrigins: options.allowedOrigins, heartbeatMs: options.heartbeatMs });
    const close = async () => {
        await http.close();
        await storage.close();
        files.close();
    };
    return { http, service, storage, authorizer, notifier, blobs, close };
}

/** Blobs live beside a database file; a database in memory gets a temporary directory. */
function blobDirectoryFor (options) {
    if (options.blobDirectory) return options.blobDirectory;
    const database = options.database || ":memory:";
    return database === ":memory:" ? null : database + ".blobs";
}

module.exports = {
    createRecordsServer, PROTOCOL_VERSION,
    RecordsService, InProcessNotifier, BlobService, FileBlobStore, SqliteRecordsStorage, SpannerRecordsStorage, SPANNER_SCHEMA, ScopeAuthorizer, DevIdentity, TokenIdentity, RecordsHttpServer
};
