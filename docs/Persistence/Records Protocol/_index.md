---
subtitle: The routes a records server answers, so SvCloudRecordStore can sync object pools with it.
---
# Records Protocol

`SvCloudRecordStore` syncs object pools as records through a small server protocol. This page is that protocol as it stands: the routes, the shapes they take and answer, the errors, the limits and how the protocol is versioned. A server that answers it the way this page says can back a strvct app's cloud records. Its executable form is the conformance suite, `server/records/conformance` (see `server/records/README.md`): any server can be run against it.

**Version 1.** Two servers answer it, both on the core in strvct's `server/records`: undreamedof.ai's (Firebase Functions, on that core's Spanner storage), and strvct's reference server (SQLite, plain HTTP; see its README). The client side is `SvCloudRecordStore`, reaching either through a backend: `SvRecordsHttpBackend` posts to strvct's server.

## Transport

The client calls `backend.callFunction(name, args)`: a route name and a JSON object, answered by a JSON object or a thrown error. The protocol says nothing about how a backend reaches its server. undreamedof.ai posts to `/api/nodes/<name>`; strvct's server takes `POST /records/<name>`, and answers a refusal as `{ error, code }` with the HTTP status below.

Every route needs a signed-in caller. The server decides who the caller is (a Firebase ID token, a JWT, one local user) and what they may read and write. The client never restates those rules; it reads them from the answers (`callerCanWrite`).

## Pools, rows and scopes

- **A pool** is one document: a graph of records reachable from its root record. Its id is `poolId`. A pool id may be scoped, `"<scopeId>:<localId>"`, so that pools are unique globally while each keeps its local id. The **root record**'s `objectId` is the pool's local id (the whole id when it is not scoped).
- **A pool has a version**, an integer the server owns. A new pool is at 0 until its first commit makes it 1, and every commit adds 1.
- **A scope** is the sharing boundary. Every pool belongs to exactly one, and who may read or write it is decided per scope. A scope's members, and their roles, are the server's business, not the protocol's.
- **Placement**: a row may be placed under a parent by `parentId` and `orderKey`, which are set together or not at all. A pool's root row placed under a folder is how a folder holds documents. A folder is itself a pool with one row, and its root's `objectId` is the `parentId` its children name. A non-root row is placed only as an element of a windowed collection.

### A row

What the server answers for each record:

| Field | Root row | Other rows | Owned by |
|---|---|---|---|
| `poolId`, `objectId` | the pool; its local id | the pool; the object's id | client |
| `parentId`, `orderKey` | where the document is placed, or null | a windowed element's place, or null | client |
| `payloadJson` | the record: `{ type, entries }` as a string | the same | client |
| `scopeId` | the pool's scope | the same | server |
| `version` | the pool's version | null | server |
| `modifiedVersion` | the version that last wrote the row | the same | server |
| `isDeleted` | false in every answer but a tombstone | the same | server |
| `ownerUid` | who created the pool | null | server |
| `state` | `"ready"` | null | server |
| `minDeltaVersion` | the oldest version `records-changes` can answer from | null | server |
| `generationId`, `snapshotJson` | `"1"`, null (reserved) | the same | server |

A client sends only the columns it owns. A write naming a server-owned column is refused, not ignored, so a stale client cannot think it set a version.

## Routes

### `records-info`

`{}` → `{ protocolVersion, features, limits }`

- `protocolVersion`: the major version, `1`.
- `features`: the optional parts the server offers, by name:
    - `"watch"`: [`records-watch`](#records-watch).
    - `"blobs"`: the [blob routes](#blobs).

  undreamedof.ai's server names neither. Its clients learn of commits on the app's own bus, and it answers the blob routes without naming them (its reads go through Firebase Storage).
- `limits`: `{ backing, maxOpsPerCommit, maxBytesPerCommit, maxBlobBytes? }`. These are the largest commit the server takes and, with blobs, the largest blob. `backing` names the storage, for diagnostics only.

The client asks once, before its first commit, and waits for the answer at most 1.5 seconds; until it arrives, it uses 6,000 operations and 4 MB. A server older than `records-info` is asked `records-limits` instead (`{}` → the `limits` object above), and is read as version 1 with no features. A server should keep answering `records-limits` until its clients have all moved to `records-info`.

### `records-open`

`{ poolId }` → `{ pool: { root, records, version, state, callerCanWrite } | null }`

The whole pool: its root row, and every live record except the root. `pool` is null when there is no such pool, or it was deleted. `callerCanWrite` says whether a commit by the caller would pass the write check. A caller who may not read the scope is refused (`permission-denied`).

### `records-changes`

`{ poolId, sinceVersion }` → `{ changes: { rows, tombstones, version, reloadRequired, callerCanWrite } | null }`

Everything written after `sinceVersion`. `rows` are the live rows; `tombstones` are `{ poolId, objectId }` for the rows deleted since then. `version` is the pool's version now. When `reloadRequired` is true, the server can no longer say what changed since `sinceVersion` (its tombstones are gone), and the client opens the pool whole instead. `changes` is null when there is no pool.

A client that finds its copy at the pool's version needs zero rows from this route. This is how a returning user opens a document without downloading it again.

### `records-children`

`{ parentId, after?, afterObjectId?, limit? }` → `{ rows }`

The live rows placed under `parentId`, ordered by `(orderKey, objectId)`, starting after the cursor `(after, afterObjectId)`. Only rows in scopes the caller may read are answered, and the others are left out without an error. Pages hold at most 500 rows (the default and the cap).

### `records-roots`

`{ poolIds }` → `{ rows }`

The root rows of up to 100 pools, without opening them: each document's row for a list. Pools that do not exist, are deleted, or are in scopes the caller may not read are left out.

### `records-scope-roots`

`{ scopeId, afterParentId?, afterOrderKey?, afterObjectId?, limit? }` → `{ rows, callerCanWrite }`

Every ready pool's root row in a scope, ordered by `(parentId, orderKey, objectId)` with nulls first, after the cursor. Pages hold at most 500 rows. Each row's `payloadJson` is cut down to its row entries (`title`, `subtitle`, `thumbnailHash`, `rowDetailsJson`), which is what a folder shows. A folder lists from one read of its scope: its children are the rows placed under it. The scope is checked once; a caller who may not read it is refused.

### `records-commit`

`{ poolId, baseVersion, requestId, writes, deletes, create?, projection? }` → `{ status, version, projectionVersion? }`

The one way to write. In one transaction, the server:

1. **Looks up the receipt** for `(poolId, requestId)`. If there is one, a retry of this commit has already landed, and the server answers what it answered the first time and writes nothing. Receipts are kept at least a week. A client that never heard an answer can ask for it later: an empty commit with the old `requestId` and `baseVersion`, once the pool is known to be past that version, answers `committed` if the old one landed and `conflict` if not, and writes nothing.
2. **Compares versions.** If the pool's version is not `baseVersion`, it answers `{ status: "conflict", version }` with the current version (once it has checked the caller may write). Then the client reads the changes and tries again.
3. **Checks the write**: the caller must be allowed to write the pool's scope. A new pool's scope is the one its id names, else `create.scopeId`, else the caller's own. A scoped id and a different `create.scopeId` are refused.
4. **Writes**: each row in `writes` is written in full (a write replaces the row), and each `{ poolId, objectId }` in `deletes` becomes a tombstone. Every written row and tombstone is stamped with the new version, `baseVersion + 1`. The blob hashes each written payload names are recorded, so blob GC knows which blobs are still in use.
5. **Bumps the version**, records the receipt, and answers `{ status: "committed", version }`.

Creating a pool: `baseVersion` 0 and the root record among the writes. A root row written without `parentId` keeps the placement it had; any other row is unplaced unless it names one. The root record cannot be deleted by a commit (delete the pool).

`projection` is a second pool, `{ poolId, baseVersion, writes, deletes, create? }`, committed in the same transaction: each pool has its own version compare and write check, and both commit or neither does. One receipt, keyed by the first pool, answers a retry of the pair. The answer adds `projectionVersion`. A server-hosted session uses it for its full state and the projection its players read, so a player never sees a state the full one did not reach.

### `records-delete-pool`

`{ poolId }` → `{ ok: true, deletedRecords }`

Removes a pool, with every record, blob reference and receipt, and every pool placed beneath it (a folder's contents). An editor of the scope may delete; a pool that does not exist is already deleted. A server may refuse pools that something else depends on: undreamedof.ai refuses a pool that a multiplayer scope names. This route is called by the file-system backend (`SvFsBackend.deletePool`), not `SvCloudRecordStore`.

### `records-watch`

Feature `"watch"`. `{ poolIds }` (at most 1,000) → a stream of [Server-Sent Events](https://html.spec.whatwg.org/multipage/server-sent-events.html), not one JSON answer:

```
event: ready
data: {"versions":{"<poolId>":3,"<other>":0},"refused":["<poolId>"]}

event: version
data: {"poolId":"<poolId>","version":4}

: ping
```

- **`ready`** comes first. It gives the current version of each watched pool the caller may read, and lists those in a scope it may not read; those are not watched. A pool that does not exist yet has version 0, and is told of once it is created in a scope the caller may read.
- **`version`** follows each commit that moves a watched pool, once the commit has landed.
- **`: ping`** is a comment line, sent every 25 seconds so that proxies keep the stream open.

A notice carries a version, never rows. A client holding an older version pulls `records-changes` since its own, so the read is where authorization is checked, and a lost or repeated notice does no harm. The server remembers nothing between streams. A client that reconnects gets a new `ready`, which heals any gap. Readability is decided once per scope for each stream, so a role taken away shows at the next stream; its reads are refused at once. Deleting a pool sends no notice.

The route is a POST like the others, so a browser reads it with `fetch` and a stream reader. `EventSource` can only GET and cannot send an `Authorization` header. Refusals before the stream starts are the usual JSON errors.

On the client, a **pool-version source** tells its delegate when a watched pool is newer than the version held (`SvPoolVersionSource`; `onPoolVersionSourceNewerVersion`). There are three kinds:

- `SvWatchPoolVersionSource` holds this stream open. It reconnects with backoff from 1 to 30 seconds, and reopens the stream when the watched set changes.
- `SvPollingPoolVersionSource` asks `records-roots` every 5 seconds. A failed poll doubles the wait, up to 60 seconds. It is the fallback for a server without `"watch"`.
- The base class itself can be fed by an app from its own channel, through `hearVersion(poolId, version)`.

`SvPoolVersionSource.asyncForCloudStore(cloud)` picks the watch source when the server offers it, and polling otherwise. The delegate pulls the changes, then calls `noteHeldVersion`; until it does, the source may tell it again, so a pull that failed is retried.

## Blobs

Feature `"blobs"`. A record names a blob by the SHA-256 of its bytes, and the blob hashes a commit's payloads name are recorded so that GC knows which blobs are in use. A hash is written `sha256:<64 hex>`, though a payload may hold the bare hex, as `SvBlobPool` writes it. These routes are the ones undreamedof.ai's server already answers and `SvFsBackend` sends, with the same answers:

| Route | Takes → answers |
|---|---|
| `has-blobs` | `{ hashes }` (at most 500) → `{ ok, existing, missing }` |
| `upload-blob` | `{ hash, fileData (base64, or a data URL), scopeRootId, mimeType? }` → `{ ok, hash, bytes, created }` |
| `blob-upload-url` | `{ hash, scopeRootId, mimeType? }` → `{ ok, hash, exists, uploadUrl?, contentType? }` |
| `finalize-blob` | `{ hash, scopeRootId, mimeType? }` → `{ ok, hash, bytes, created }`, after the PUT |

- **Uploading** needs an editor of `scopeRootId` (a scope id), and bytes that hash to the claimed hash. Otherwise it is refused with `permission-denied`.
- **The direct path:** `blob-upload-url` gives a short-lived URL to PUT the raw bytes to, then `finalize-blob` records the blob. `SvFsClient.asyncUploadLocalBlob` tries this first, and falls back to `upload-blob` (base64 in JSON).
- **Reading needs only the hash.** A 256-bit hash cannot be guessed, so having it is the permission, so an `<img>`, or a service with no token, can fetch a blob. On strvct's server, `GET <base>/blobs/<hash>` serves the bytes. undreamedof.ai's server reads blobs through Firebase Storage, whose rules allow the same thing.

On strvct's server, the upload URL is `<base>/blobs/<hash>?expires=…&signature=…`, signed by the server and valid for 15 minutes. It comes back relative to the base URL, and `SvRecordsServerFsBackend` makes it whole.

**GC** is two-phase over the recorded references, as on undreamedof.ai's server. A sweep marks each blob that no record names. A blob still marked and still unnamed after the grace period (24 hours) is deleted. The mark comes off when a record names the blob again, or when `has-blobs`, `blob-upload-url`, `upload-blob` or `finalize-blob` asks for it. Deleting a pool removes its references, so its blobs then go the same way.

## Errors

A refusal is an error with a `code`, given to the client as `error.code`:

| Code | Means | HTTP (undreamedof.ai) |
|---|---|---|
| `invalid-argument` | the request is malformed: a missing id, a server-owned column, a write for another pool | 400 |
| `unauthenticated` | no signed-in caller | 401 |
| `permission-denied` | the caller may not read or write that scope | 403 |
| `failed-precondition` | the request cannot apply as things stand: a commit over the limits, a missing pool at a `baseVersion` above 0, a deleted pool | 409 |
| `not-found` | no such route | 404 |
| anything else | the server failed; the client may retry | 500 |

`asyncCommit` returns the four refusals as `{ status: "refused", code, reason }`; they call for different things. `permission-denied` cannot be saved, `unauthenticated` can once the user signs in, and the other two are a client bug. Any other error is thrown, and the commit is tried again later. A conflict is an answer, not an error.

## Limits

- **Per commit:** `maxOpsPerCommit` writes plus deletes, across both pools of a paired commit, and `maxBytesPerCommit` of payload. undreamedof.ai's server takes 6,000 operations and 16 MB, in one transaction. A larger commit is refused with `failed-precondition`. The client sizes its commits from `records-info` and does not send one it knows will be refused.
- **Pages:** 500 rows for `records-children` and `records-scope-roots`; 100 pool ids for `records-roots`; 500 hashes for `has-blobs`.
- **Blobs:** `maxBlobBytes` per blob (64 MB on strvct's server). A larger one is refused with `payload-too-large`.

## Versioning

- `protocolVersion` is a **major** number. Adding a field or a route does not change it. Removing one, or changing what one means, does.
- A client refuses a server whose major version it does not know. Once `records-info` names an unknown version, every later call from that store throws, with `code: "unsupported-protocol-version"` and a message that names both versions. Reads sent before the answer arrives are not held back.
- Optional parts are named in `features`, so a client knows what it may use without trying it.

## Planned

From Plans/Records Server:

- **A token identity for JWTs** (Firebase ID tokens, a JWKS url) on strvct's server.
