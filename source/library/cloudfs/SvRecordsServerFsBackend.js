"use strict";

/**
 * @module library.cloudfs
 */

/**
 * @class SvRecordsServerFsBackend
 * @extends SvFsBackend
 * @classdesc The blob half of SvFsBackend against strvct's records server
 * (server/records; Plans/Records Server, step 5), so SvFsClient's blob
 * calls work there unchanged: has-blobs, upload-blob, blob-upload-url and
 * finalize-blob go to the server's routes through an SvRecordsHttpBackend,
 * and a blob's URL is `<baseUrl>/blobs/<hash>`. Holding the hash is the
 * permission to read it, so that URL needs no token: an `<img>` or another
 * service can fetch it.
 *
 *     const records = SvRecordsHttpBackend.clone().setBaseUrl("http://127.0.0.1:8787/records");
 *     SvFsClient.shared().setBackend(SvRecordsServerFsBackend.clone().setRecordsBackend(records));
 *
 * The server keeps no nodes, invites or multiplayer channels, so the rest
 * of SvFsBackend is refused by it ("not-found").
 */
(class SvRecordsServerFsBackend extends SvFsBackend {

    initPrototypeSlots () {
        {
            const slot = this.newSlot("recordsBackend", null);
            slot.setSlotType("SvRecordsHttpBackend");
            slot.setAllowsNullValue(true);
            slot.setDescription("the server's routes, its base URL and token");
        }
    }

    /**
     * @description Calls one of the server's routes.
     * @param {String} name
     * @param {Object} args
     * @returns {Promise<Object>}
     * @category Calls
     */
    async callFunction (name, args) {
        return this.recordsBackend().callFunction(name, args);
    }

    /**
     * @description The server answers an upload URL relative to its base URL;
     * this makes it whole, for SvFsClient's PUT.
     * @param {Object} args - { hash, scopeRootId, mimeType }
     * @returns {Promise<Object>}
     * @category Blobs
     */
    async blobUploadUrl (args) {
        const answer = await super.blobUploadUrl(args);
        if (answer.uploadUrl) {
            answer.uploadUrl = new URL(answer.uploadUrl, this.baseUrlWithSlash()).href;
        }
        return answer;
    }

    /**
     * @description Where a blob's bytes are read: `<baseUrl>/blobs/sha256:<hex>`.
     * @param {String} hash - "sha256:<hex>" or bare hex
     * @returns {Promise<String>}
     * @category Blobs
     */
    async blobUrl (hash) {
        const fullHash = hash.startsWith("sha256:") ? hash : "sha256:" + hash;
        return this.baseUrlWithSlash() + "blobs/" + fullHash;
    }

    baseUrlWithSlash () {
        return this.recordsBackend().baseUrl() + "/";
    }

}.initThisClass());
