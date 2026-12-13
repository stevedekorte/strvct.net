"use strict";

/**
 * The blob hashes a record payload names, so blob GC knows which blobs are in
 * use. SvBlobPool writes a hash as bare hex; cloud writes may prefix it
 * ("sha256:<hex>"). Answers the prefixed form, sorted and without repeats.
 */

const PREFIXED = /sha256:[0-9a-f]{64}/g;
const BARE = /(?<![0-9a-f])[0-9a-f]{64}(?![0-9a-f])/g;

/**
 * @param {string} payloadJson
 * @returns {string[]} "sha256:<hex>" hashes
 */
function extractBlobHashes (payloadJson) {
    const hashes = new Set();
    for (const match of payloadJson.matchAll(PREFIXED)) hashes.add(match[0]);
    for (const match of payloadJson.matchAll(BARE)) hashes.add("sha256:" + match[0]);
    return Array.from(hashes).sort();
}

module.exports = { extractBlobHashes };
