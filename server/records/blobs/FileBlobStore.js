"use strict";

/**
 * Blob bytes as files on disk, named by their SHA-256 (Plans/Records
 * Server, step 5): `<directory>/<first two hex>/<hex>`. A file appears only
 * once its bytes are known to hash to its name: it is written to a
 * temporary file, hashed as it is written, and renamed into place.
 *
 * Without a directory, a temporary one is made on first write and removed
 * by `close()` (for a server on ":memory:").
 */

const crypto = require("node:crypto");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");

const HASH_RE = /^sha256:([0-9a-f]{64})$/;

class FileBlobStore {

    /**
     * @param {string|null} directory - where the files go; null for a temporary one
     */
    constructor (directory = null) {
        this._directory = directory;
        this._isTemporary = !directory;
    }

    /** The directory, made when first needed. */
    directory () {
        if (!this._directory) {
            this._directory = fs.mkdtempSync(path.join(os.tmpdir(), "strvct-records-blobs-"));
        }
        fs.mkdirSync(this._directory, { recursive: true });
        return this._directory;
    }

    /** The bare hex of a "sha256:<hex>" hash, or null when it is not one. */
    static hexOf (hash) {
        const match = typeof hash === "string" ? HASH_RE.exec(hash) : null;
        return match ? match[1] : null;
    }

    pathOf (hash) {
        const hex = FileBlobStore.hexOf(hash);
        return path.join(this.directory(), hex.slice(0, 2), hex);
    }

    has (hash) {
        return fs.existsSync(this.pathOf(hash));
    }

    /** The file's size, or null when there is none. */
    sizeOf (hash) {
        try {
            return fs.statSync(this.pathOf(hash)).size;
        } catch {
            return null;
        }
    }

    readStream (hash) {
        return fs.createReadStream(this.pathOf(hash));
    }

    /**
     * Writes bytes under their hash, once they are known to hash to it.
     * @param {string} hash - the claimed "sha256:<hex>"
     * @param {Buffer|AsyncIterable<Buffer>} source
     * @param {number} maxBytes
     * @returns {Promise<number>} the size
     */
    async write (hash, source, maxBytes) {
        const temporary = path.join(this.directory(), "tmp-" + crypto.randomUUID());
        try {
            const bytes = await this.writeHashed(temporary, Buffer.isBuffer(source) ? [source] : source, hash, maxBytes);
            await fsp.mkdir(path.dirname(this.pathOf(hash)), { recursive: true });
            await fsp.rename(temporary, this.pathOf(hash));
            return bytes;
        } finally {
            await fsp.rm(temporary, { force: true });
        }
    }

    async writeHashed (file, chunks, hash, maxBytes) {
        const digest = crypto.createHash("sha256");
        const handle = await fsp.open(file, "w");
        let bytes = 0;
        try {
            for await (const chunk of chunks) {
                bytes += chunk.length;
                if (bytes > maxBytes) refuse("payload-too-large", "a blob over " + maxBytes + " bytes");
                digest.update(chunk);
                await handle.write(chunk);
            }
        } finally {
            await handle.close();
        }
        const computed = "sha256:" + digest.digest("hex");
        if (computed !== hash) refuse("permission-denied", "hash mismatch: claimed " + hash + ", computed " + computed);
        return bytes;
    }

    /** Removes a blob's file now (a missing one is already gone). */
    removeSync (hash) {
        fs.rmSync(this.pathOf(hash), { force: true });
    }

    /** Removes a temporary directory; a named one stays. */
    close () {
        if (this._isTemporary && this._directory) {
            fs.rmSync(this._directory, { recursive: true, force: true });
            this._directory = null;
        }
    }
}

function refuse (code, message) {
    const error = new Error(message);
    error.code = code;
    throw error;
}

module.exports = { FileBlobStore, HASH_RE };
