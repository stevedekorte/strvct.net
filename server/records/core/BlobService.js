"use strict";

/**
 * Content-addressed blobs (Plans/Records Server, step 5; feature "blobs").
 * A record names a blob by its hash ("sha256:<hex>"); the client stores the
 * bytes here and fetches them by that hash. The routes are the ones
 * undreamedof.ai's server answers and SvFsBackend sends, with the same
 * answers:
 *
 *   has-blobs        { hashes }  (at most 500) → { ok, existing, missing }
 *   upload-blob      { hash, fileData (base64), scopeRootId, mimeType? } → { ok, hash, bytes, created }
 *   blob-upload-url  { hash, scopeRootId, mimeType? } → { ok, hash, exists, uploadUrl?, contentType? }
 *   finalize-blob    { hash, scopeRootId, mimeType? } → { ok, hash, bytes, created }
 *
 * plus two raw HTTP paths the HTTP server serves from `readable` and
 * `putSigned`:
 *
 *   GET <base>/blobs/<hash>                          the bytes; no token needed
 *   PUT <base>/blobs/<hash>?expires=…&signature=…    the bytes, from blob-upload-url
 *
 * Who may do what:
 * - Uploading needs an editor of `scopeRootId` (a scope id here), and bytes
 *   that hash to the claimed hash.
 * - Reading needs only the hash. A 256-bit hash cannot be guessed, so having
 *   it is the permission, as on undreamedof.ai's server (storage.rules), so a
 *   service with no token (an AI model fetching an image) can read the URL.
 *
 * GC (`sweep`) is undreamedof.ai's two-phase sweep over BlobRefs. A blob no
 * record names is marked; a marked blob still unnamed after the grace period
 * is deleted; a mark comes off when a record names it again, or when
 * has-blobs, blob-upload-url, upload-blob or finalize-blob asks for it.
 */

const crypto = require("node:crypto");
const { fail } = require("./protocolChecks");
const { FileBlobStore } = require("../blobs/FileBlobStore");

const MAX_HASHES = 500;
const UPLOAD_URL_MS = 15 * 60 * 1000;
const GRACE_MS = 24 * 60 * 60 * 1000;

class BlobService {

    /**
     * @param {Object} options - { storage, authorizer, files: FileBlobStore, maxBlobBytes?: 64 MB, secret?: a random one }
     */
    constructor (options) {
        this._storage = options.storage;
        this._authorizer = options.authorizer;
        this._files = options.files;
        this._maxBlobBytes = options.maxBlobBytes || 64 * 1024 * 1024;
        this._secret = options.secret || crypto.randomBytes(32);
    }

    storage () {
        return this._storage;
    }

    files () {
        return this._files;
    }

    maxBlobBytes () {
        return this._maxBlobBytes;
    }

    /** The routes, for RecordsService to answer: name → (uid, body). */
    routes () {
        return new Map([
            ["has-blobs", (uid, body) => this.hasBlobs(body)],
            ["upload-blob", (uid, body) => this.uploadBlob(uid, body)],
            ["blob-upload-url", (uid, body) => this.uploadUrl(uid, body)],
            ["finalize-blob", (uid, body) => this.finalize(uid, body)]
        ]);
    }

    // --- checks ---

    assertHash (hash) {
        if (!FileBlobStore.hexOf(hash)) fail("invalid-argument", "invalid hash format; expected 'sha256:<64 hex>'");
        return hash;
    }

    async assertCanUpload (uid, scopeId) {
        if (typeof scopeId !== "string" || scopeId.length === 0) fail("invalid-argument", "scopeRootId is required");
        const role = await this._authorizer.roleOf(uid, scopeId);
        if (role !== "owner" && role !== "editor") fail("permission-denied", "caller is not an editor of the requested scope");
    }

    // --- routes ---

    async hasBlobs ({ hashes }) {
        if (!Array.isArray(hashes) || hashes.length === 0 || hashes.length > MAX_HASHES) fail("invalid-argument", "hashes must be an array of 1 to " + MAX_HASHES + " hashes");
        hashes.forEach(hash => this.assertHash(hash));
        const stored = new Set(await this.storage().storedBlobHashes(hashes));
        const existing = hashes.filter(hash => stored.has(hash));
        await this.storage().clearBlobTombstones(existing);
        return { ok: true, existing, missing: hashes.filter(hash => !stored.has(hash)) };
    }

    /** upload-blob: the bytes inline, as base64 (a data URL's prefix is dropped). */
    async uploadBlob (uid, { hash, fileData, scopeRootId, mimeType }) {
        this.assertHash(hash);
        if (typeof fileData !== "string") fail("invalid-argument", "fileData must be a base64 string");
        await this.assertCanUpload(uid, scopeRootId);
        const known = await this.knownBlobAnswer(hash);
        if (known) return known;
        const bytes = Buffer.from(fileData.replace(/^data:[^,]*,/, ""), "base64");
        await this.files().write(hash, bytes, this.maxBlobBytes());
        return this.recordBlob({ hash, scopeId: scopeRootId, mimeType });
    }

    async uploadUrl (uid, { hash, scopeRootId, mimeType }) {
        this.assertHash(hash);
        await this.assertCanUpload(uid, scopeRootId);
        if (await this.knownBlobAnswer(hash)) return { ok: true, hash, exists: true };
        const expires = Date.now() + UPLOAD_URL_MS;
        const uploadUrl = "blobs/" + hash + "?expires=" + expires + "&signature=" + this.signature(hash, expires);
        return { ok: true, hash, exists: false, uploadUrl, contentType: mimeType || "application/octet-stream" };
    }

    /** finalize-blob: after a PUT, the blob is recorded (its bytes were checked as they were written). */
    async finalize (uid, { hash, scopeRootId, mimeType }) {
        this.assertHash(hash);
        await this.assertCanUpload(uid, scopeRootId);
        const known = await this.knownBlobAnswer(hash);
        if (known) return known;
        if (!this.files().has(hash)) fail("failed-precondition", "no bytes for " + hash + "; PUT them to the upload URL first");
        return this.recordBlob({ hash, scopeId: scopeRootId, mimeType });
    }

    /** The answer for a blob already stored (its GC mark taken off), or null. */
    async knownBlobAnswer (hash) {
        const blob = await this.storage().blob(hash);
        if (!blob) return null;
        await this.storage().clearBlobTombstones([hash]);
        return { ok: true, hash, bytes: blob.bytes, created: false };
    }

    async recordBlob ({ hash, scopeId, mimeType }) {
        const bytes = this.files().sizeOf(hash);
        const created = await this.storage().putBlob({ hash, bytes, mimeType, scopeId, createdAt: new Date().toISOString() });
        return { ok: true, hash, bytes, created };
    }

    // --- the raw paths ---

    signature (hash, expires) {
        return crypto.createHmac("sha256", this._secret).update("put\n" + hash + "\n" + expires).digest("hex");
    }

    assertSigned (hash, expires, signature) {
        const expected = Buffer.from(this.signature(hash, expires));
        const given = Buffer.from(String(signature || ""));
        if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) fail("permission-denied", "the upload URL's signature is not valid");
        if (!(Number(expires) > Date.now())) fail("permission-denied", "the upload URL has expired");
    }

    /**
     * PUT to a signed upload URL: the bytes, kept once they hash to the
     * claimed hash. finalize-blob records the blob.
     * @param {string} hash
     * @param {URLSearchParams} query - expires, signature
     * @param {AsyncIterable<Buffer>} body
     */
    async putSigned (hash, query, body) {
        this.assertHash(hash);
        this.assertSigned(hash, query.get("expires"), query.get("signature"));
        const bytes = await this.files().write(hash, body, this.maxBlobBytes());
        return { ok: true, hash, bytes };
    }

    /** A stored blob to serve: { bytes, mimeType, stream() }, or null. */
    async readable (hash) {
        const blob = FileBlobStore.hexOf(hash) ? await this.storage().blob(hash) : null;
        if (!blob || !this.files().has(hash)) return null;
        return { bytes: blob.bytes, mimeType: blob.mimeType || "application/octet-stream", stream: () => this.files().readStream(hash) };
    }

    // --- GC ---

    /**
     * One GC pass: marks blobs no record names, deletes those marked longer
     * than the grace period, and unmarks those named again.
     * @param {Object} [options] - { now: Date.now(), graceMs: 24 hours }
     * @returns {Promise<{ marked: string[], deleted: string[], revived: string[] }>}
     */
    sweep ({ now = Date.now(), graceMs = GRACE_MS } = {}) {
        return this.storage().transaction(tx => this.sweepIn(tx, now, graceMs));
    }

    sweepIn (tx, now, graceMs) {
        const result = { marked: [], deleted: [], revived: [] };
        for (const blob of tx.blobsForSweep()) {
            if (blob.isReferenced) {
                if (blob.tombstoneAt) this.revive(tx, blob.hash, result);
            } else if (!blob.tombstoneAt) {
                tx.setBlobTombstone(blob.hash, new Date(now + graceMs).toISOString());
                result.marked.push(blob.hash);
            } else if (Date.parse(blob.tombstoneAt) <= now) {
                this.files().removeSync(blob.hash);
                tx.deleteBlob(blob.hash);
                result.deleted.push(blob.hash);
            }
        }
        return result;
    }

    revive (tx, hash, result) {
        tx.clearBlobTombstones([hash]);
        result.revived.push(hash);
    }
}

module.exports = { BlobService, BlobServiceLimits: { MAX_HASHES, UPLOAD_URL_MS, GRACE_MS } };
