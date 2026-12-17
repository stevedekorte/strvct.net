"use strict";

/**
 * The records protocol's rules that need no storage (docs/Persistence/Records
 * Protocol): pool and record ids, the checks on what a client may send, and
 * cutting a root row down to what a list shows.
 */

const ROW_ENTRY_NAMES = new Set(["title", "subtitle", "thumbnailHash", "rowDetailsJson"]);
const SERVER_OWNED_COLUMNS = ["version", "state", "snapshotJson", "minDeltaVersion", "scopeId", "generationId"];

/** Throws a refusal: an Error with a protocol code ("invalid-argument", …). */
function fail (code, message) {
    const error = new Error(message);
    error.code = code;
    throw error;
}

// --- ids ---

/** The local part of a pool id: "<scopeId>:<localId>" → localId; an unscoped id is its own. */
function localPoolId (poolId) {
    const i = poolId.lastIndexOf(":");
    return i === -1 ? poolId : poolId.slice(i + 1);
}

/** The scope a pool id names, or null for an unscoped id. */
function scopeOfPoolId (poolId) {
    const i = poolId.lastIndexOf(":");
    return i === -1 ? null : poolId.slice(0, i);
}

function isRootRow (row) {
    return row.objectId === localPoolId(row.poolId);
}

// --- what a client may send ---

const isSet = (value) => value !== undefined && value !== null;

/** A write: identity, placement and payload only; anything the server owns is refused, not ignored. */
function validateWrite (row, poolId) {
    if (!row || typeof row !== "object") fail("invalid-argument", "a write must be a row");
    if (row.poolId !== poolId) fail("invalid-argument", "write for another pool: " + row.poolId + "/" + row.objectId);
    if (typeof row.objectId !== "string" || row.objectId.length === 0) fail("invalid-argument", "objectId must be a non-empty string");
    if (typeof row.payloadJson !== "string") fail("invalid-argument", "payloadJson must be a string (" + row.objectId + ")");
    if (row.isDeleted) fail("invalid-argument", "a delete is sent in 'deletes', not as a tombstone row (" + row.objectId + ")");
    SERVER_OWNED_COLUMNS.forEach((name) => {
        if (isSet(row[name])) fail("invalid-argument", "server-owned column '" + name + "' sent for " + row.objectId);
    });
    if (isSet(row.modifiedVersion) && row.modifiedVersion !== 0) fail("invalid-argument", "server-owned column 'modifiedVersion' sent for " + row.objectId);
    if (isSet(row.parentId) !== isSet(row.orderKey)) fail("invalid-argument", "parentId and orderKey are set together or not at all (" + row.objectId + ")");
}

function validateDelete (key, poolId) {
    if (!key || key.poolId !== poolId) fail("invalid-argument", "delete for another pool: " + (key && key.poolId) + "/" + (key && key.objectId));
    if (key.objectId === localPoolId(poolId)) fail("invalid-argument", "the root record is not deleted by a commit; delete the pool");
}

/** One pool's part of a commit, checked: { poolId, baseVersion, create, writes, deletes, rootWrite }. */
function commitPart (spec) {
    const { poolId, baseVersion, create } = spec || {};
    const writes = (spec && spec.writes) || [];
    const deletes = (spec && spec.deletes) || [];
    if (typeof poolId !== "string" || poolId.length === 0) fail("invalid-argument", "poolId is required");
    if (!Number.isInteger(baseVersion) || baseVersion < 0) fail("invalid-argument", "baseVersion must be a non-negative integer");
    if (!Array.isArray(writes) || !Array.isArray(deletes)) fail("invalid-argument", "writes and deletes must be arrays");
    writes.forEach(row => validateWrite(row, poolId));
    deletes.forEach(key => validateDelete(key, poolId));
    return { poolId, baseVersion, create, writes, deletes, rootWrite: writes.find(isRootRow) || null };
}

/** The commit's pools, the first and its paired projection when sent, checked against the limits. */
function commitParts (commit, limits) {
    const first = commitPart(commit);
    const parts = commit.projection ? [first, commitPart(commit.projection)] : [first];
    if (parts.length === 2 && parts[1].poolId === first.poolId) fail("invalid-argument", "a projection is a different pool");
    const ops = parts.reduce((n, part) => n + part.writes.length + part.deletes.length, 0);
    if (ops > limits.maxOpsPerCommit) fail("failed-precondition", "commit of " + ops + " operations exceeds " + limits.maxOpsPerCommit);
    const bytes = parts.reduce((n, part) => n + part.writes.reduce((m, row) => m + row.payloadJson.length, 0), 0);
    if (bytes > limits.maxBytesPerCommit) fail("failed-precondition", "commit of " + bytes + " payload bytes exceeds " + limits.maxBytesPerCommit);
    return parts;
}

/** A new pool's scope: the one its id names, else the one asked for, else the caller's home. */
function newPoolScope (part, homeScope) {
    const idScope = scopeOfPoolId(part.poolId);
    const askedScope = part.create && part.create.scopeId;
    if (idScope && askedScope && askedScope !== idScope) fail("invalid-argument", "pool " + part.poolId + " belongs to scope " + idScope + ", not " + askedScope);
    return idScope || askedScope || homeScope;
}

// --- payloads ---

/** The class a record payload ({ type, entries }) names, or null. */
function recordTypeOf (payloadJson) {
    try {
        const record = JSON.parse(payloadJson);
        return (record && typeof record.type === "string") ? record.type : null;
    } catch {
        return null;
    }
}

/** A root record cut down to its row entries ({ type, entries }): what a list shows. */
function rowPayloadJson (payloadJson) {
    let record = null;
    try {
        record = JSON.parse(payloadJson);
    } catch {
        return "{}";
    }
    const entries = Array.isArray(record && record.entries) ? record.entries.filter(entry => Array.isArray(entry) && ROW_ENTRY_NAMES.has(entry[0])) : [];
    return JSON.stringify({ type: record ? record.type : null, entries: entries });
}

module.exports = {
    fail, localPoolId, scopeOfPoolId, isRootRow,
    validateWrite, validateDelete, commitParts, newPoolScope,
    recordTypeOf, rowPayloadJson
};
