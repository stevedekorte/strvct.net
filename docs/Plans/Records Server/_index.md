---
subtitle: A reference server for SvCloudRecordStore's protocol, so a strvct app can sync records without writing its own.
---
# Records Server

**Status:** agreed 2026-12-01; steps 1 to 6 done 2026-12-13 (step 6, Spanner, on Steve's go that day). In undreamedof.ai's production by 2026-12-15, so production records go through the shared core. The singleton fix that kept `SvBlobPool`'s database from being emptied by a second `clone()` went with it. Agreed (Steve, 2026-12-01): the first example backing is cheap and local, with Spanner second; the server lives in its own top-level folder in strvct, apart from the client framework; the protocol gets a version before anyone else builds against it; the live-update design and the recommendations on the former open questions are accepted.

## Why

`SvCloudRecordStore` syncs an object pool as records through a small server protocol (`records-open`, `records-changes`, `records-children`, `records-roots`, `records-scope-roots`, `records-commit`, `records-limits`). strvct defines the protocol and the client, but no server. undreamedof.ai has one, as Firebase Cloud Functions over Cloud Spanner (Firestore locally), and it lives in that app. So today the records path cannot be used by anyone else without writing a server from scratch, and nothing outside the app checks that a server is correct.

## What exists (checked 2026-12-01, in undreamedof.ai)

- **The client:** `SvCloudRecordStore` reaches its server through a `backend` that answers `callFunction(name, args)`. The app supplies that backend.
- **The server:** `records.js` (70 lines) picks a backing; `recordsShared.js` (240) holds the checks on what a client may send and the authorization; `recordsSpanner.js` (514) and `recordsFirestore.js` (523) are the two backings; `_blobHashes.js` (44) finds the blob hashes in a payload for `BlobRefs`.
- **A contract test:** `recordsContract.test.js` (283) runs the same checks against both backings. It is the nearest thing to a definition of a correct server.
- **What is app-specific in the Spanner backing:** authorization reads scope memberships from Firestore; the caller's id comes from Firebase Auth; timestamps are Firestore `Timestamp`s; the project id comes from Firebase. The rest (pools with a version, rows interleaved under their pool, one transaction per commit, `BlobRefs` for blob GC) is general.

## Shape

A top-level `server/` folder in strvct, Node only, not loaded through `_imports.json`, with its own dependencies:

```
server/records/
  core/          the routes, the checks on what a client may send, the commit protocol
                 (version compare, writes, deletes, receipt), blob references
  storage/       one adapter per database: sqlite first, spanner second
  auth/          the authorization plug-in, with a dev authorizer (one local user)
  http/          a plain HTTP JSON server: POST /records/<route>
  conformance/   the protocol's test suite, run against any adapter
```

Two plug-ins keep the core general:

- **Storage adapter:** open a pool, read changes since a version, read children and root rows, and commit inside one transaction (read the version, compare, write rows and blob references, bump the version, write the receipt).
- **Authorizer:** who the caller is, whether they may read or write a scope, and which scope a new pool belongs to. undreamedof.ai's Firestore-scope authorizer stays in the app.

And one client piece in strvct's library: an HTTP backend that answers `callFunction(name, args)` by posting to the server, so `SvCloudRecordStore` works against it unchanged.

**First backing: SQLite.** Cheap and local, so anyone can run a strvct app with cloud records on a laptop. Node's built-in `node:sqlite` avoids a native dependency if its Node version is acceptable (open question). **Second: Spanner**, mostly extracted from undreamedof.ai's, after which the app's functions use the shared core with its own authorizer: one implementation, not an example that drifts from production. Postgres is a likely third, not planned.

## Protocol versioning

- A `records-info` route returns `{ protocolVersion, features, limits }`, absorbing `records-limits` (kept as an alias until the app's server and client have both moved).
- `protocolVersion` is a major number. Adding a field or a route does not bump it; removing or changing the meaning of one does. A client refuses a server whose major version it does not know, with an error that says so.
- `features` names optional parts (`"watch"`, below), so a client knows what it may use without trying it.
- The protocol is written up as a page in Persistence (routes, shapes, errors, limits, versioning), and the conformance suite is its executable form.

## Live updates

Today a guest learns of a commit from the host's `poolVersion` notice on undreamedof.ai's own bus, or by pulling `records-changes` after a gap (`SvObjectPool_replica`). A standalone server needs its own way to tell clients. Proposed:

- **Notices carry versions, not rows.** A notice says only "pool P is now at version V". A client holding an older version pulls `records-changes` since its version, which already handles gaps and `reloadRequired`. Authorization then stays in one place (the read), notices are small, and a lost or repeated notice does no harm.
- **The server offers `records-watch`** (feature `"watch"`): a client names the pools it holds, the server checks it may read each, and streams `{ poolId, version }` as commits land. Server-Sent Events as the reference transport: one-way is all it needs, it is plain HTTP through proxies, and it reconnects on its own. On every reconnect the client pulls since its version for each watched pool, so a gap heals without the server remembering anything.
- **Inside the server, a notifier plug-in** publishes each commit: in-process for one server (the SQLite example); a database's own feed for several (Postgres `LISTEN`/`NOTIFY`, Spanner change streams).
- **On the client, a pool-version source protocol** with three implementations: polling `records-changes` (the fallback, with backoff), the server's watch, and one the app supplies. undreamedof.ai keeps its bus as the source and changes nothing: its notices can also carry rows inline for speed, which the protocol does not need to require.

## Steps

1. **The protocol page and `records-info`.** Write the protocol down as it is; add `records-info` to the client and to undreamedof.ai's server. **Done 2026-12-13.** The page is Persistence/Records Protocol. `records-info` answers `{ protocolVersion: 1, features: [], limits }` on undreamedof.ai's server (`records.js recordsInfo`, with a contract test), which keeps `records-limits` for older clients. `SvCloudRecordStore` asks `records-info` before its first commit, falls back to `records-limits` (read as version 1, no features) for an older server, and once a server names a major version it does not know, refuses every later call with `unsupported-protocol-version` (`TestRecordsServerInfo`). Writing it down found two stale things, both fixed: Cloud Object Pools still described staged commits (removed when the backing moved to Spanner), and a server comment still named a `"busy"` commit status.
2. **The conformance suite.** Port `recordsContract.test.js` into `server/records/conformance`, runnable against any adapter, and prove it against undreamedof.ai's Firestore and Spanner backings before anything new is built on it. **Done 2026-12-13.** `server/records/conformance/recordsConformance.js` has 18 cases and no dependencies. It calls a server only through `callFunction(name, args)`, as the client does, and a harness supplies scope membership (`grant`, `makePublic`, `homeScopeOf`) and `reset`. It can run in plain Node (`runConformance`) or under a test framework (`conformanceCases`). undreamedof.ai runs it on both backings (`recordsConformance.test.js`), and both pass: Spanner on the emulator. To test the routes' real answers, the app's records routes now go through one table, `nodes/recordsApi.js`, which both the HTTP routes and the harness use; `recordsRoutes.test.js` covers the HTTP layer. The contract-test cases the suite now covers were removed from `recordsContract.test.js`, which keeps what the protocol does not cover: trusted reads, blob references, and deleting the pools of Nodes. A check with deliberately broken validation showed the suite catches it. Beyond the old contract test, it adds: every route refusing a caller who is not signed in, each server-owned column refused on its own, a commit exactly at the limit, `create.scopeId`, a public scope's listing, a paired commit naming one pool twice, and `records-delete-pool`.
3. **The core, the SQLite adapter, the dev authorizer, the HTTP server and the client's HTTP backend.** A headless strvct test opens, commits and reads a pool through them, and the conformance suite passes. **Done 2026-12-13.** In `server/records/` (README there):
    - `core/RecordsService` holds the routes, the checks and the commit protocol.
    - `storage/SqliteRecordsStorage` is on `node:sqlite`. node:sqlite is synchronous on one connection, so every call goes through one queue, and a transaction holds it from BEGIN to COMMIT.
    - `auth/ScopeAuthorizer` keeps scope roles in the server's own tables, and a user owns their home scope.
    - `auth/identities` has `DevIdentity` (one local user, loopback only) and `TokenIdentity` (bearer tokens).
    - `http/RecordsHttpServer` serves `POST /records/<route>`, with CORS for listed origins.
    - `run.js` is a dev server.

    The client side is `SvRecordsHttpBackend`.

    Two tests cover it. `TestRecordsServerConformance` runs the suite over HTTP through the backend: 18 of 18 pass. Breaking receipts and the conflict check made three cases fail. `TestRecordsServer` (16 checks):
    - syncs a real object pool to a second device and back;
    - reads just the change;
    - lists the scope;
    - checks that blob references are recorded;
    - restarts the server on the same file;
    - sends twelve concurrent creates of one pool: one commits, eleven conflict;
    - checks the HTTP layer's refusals and CORS.

    The planned split of the authorizer in two shows here. *Who the caller is* belongs to the HTTP layer (an identity). *What they may do* is the authorizer's business. So the JWT authorizer becomes a JWT identity over the same `ScopeAuthorizer`.
4. **Watch.** `records-watch` over SSE with the in-process notifier; the client's pool-version source, with polling and watch. **Done 2026-12-13.** The route is on the Records Protocol page.
    - On the server, `core/InProcessNotifier` is told of each pool a commit moves, after the transaction commits. `RecordsService.openWatch` answers the watched pools' versions and relays later notices for the scopes the caller may read. `RecordsHttpServer` streams it.
    - The stream is a POST read with `fetch`, not `EventSource`, because `EventSource` can only GET and cannot send a token. So the client reconnects itself.
    - The stream's first event gives every watched pool's version, so a client that reconnects learns what it missed from that event and pulls only the pools that moved.
    - On the client, there is `SvPoolVersionSource`, which an app can feed itself, with its delegate protocol, plus `SvPollingPoolVersionSource` and `SvWatchPoolVersionSource`. `SvRecordsHttpBackend.asyncWatch` reads the stream.
    - Polling reads `records-roots`, 100 pools a call, rather than `records-changes` once per pool. The plan had named `records-changes`.

    `TestRecordsWatch` (16 checks) covers:
    - a commit told and pulled;
    - a gap healed on connect;
    - a pool told when it is created;
    - refusals for another user's scope;
    - the stream reopening for a new pool, and after the server restarts;
    - a stopped watch leaving no listener behind;
    - polling, and its backoff;
    - a source fed by the app.

    Turning off the notifier failed 4 checks. Turning off the read check failed 2. The test also found a bug: closing the server hung while a client watched, because an ended stream's socket stayed open as a keep-alive connection. Watch sockets are now destroyed on close.
5. **Blobs.** The content-addressed routes on files on disk, the client's blob backend for them, and blob GC from `BlobRefs`. **Done 2026-12-13.** The routes are on the Records Protocol page (Blobs).
    - **Routes:** the plan's "has, get and put by hash" became the routes undreamedof.ai's server already answers, with the same answers: `has-blobs`, `upload-blob`, `blob-upload-url` and `finalize-blob`. `SvFsClient` then works against either server unchanged.
    - **Server:** `core/BlobService` holds the routes, the signed upload URLs and GC. `blobs/FileBlobStore` writes each file under its hash only after the bytes hash to it. A `blobs` table in the SQLite storage holds the size, type and GC mark.
    - **Client:** `SvRecordsServerFsBackend` is the `SvFsBackend` for this server.
    - **Reading needs only the hash,** as undreamedof.ai's storage rules already decide. So `GET <base>/blobs/<hash>` takes no token.
    - **GC** is the app's two-phase sweep. `run.js` sweeps hourly.

    `TestRecordsBlobs` (22 checks) covers:
    - an image a document names goes up by the signed PUT and comes back on another device with no token;
    - `has-blobs` and `upload-blob`;
    - eight refusals;
    - blobs surviving a restart;
    - GC: marking, deleting after the grace period, unmarking, and a deleted pool's blobs.

    Turning off the hash check failed 1 check, the signature check 2, and GC's reference check 4.

    Two things came out of it:
    - `TestRecordsWatch` still hung sometimes, now 3 runs in 10 under load. A watch that was still opening when the server began to close opened afterwards, and held the close open. It is now cut, and a 2-second backstop cuts whatever is left. Timed, the closes finish in under 400 ms without the backstop.
    - Opening the home pool after the shared `SvBlobPool` was already open under another name emptied it, in the test's order. **Found and fixed 2026-12-14**, and it was not only a test-order problem. `clone()` on a singleton whose shared instance existed answered that instance but ran `init()` on it again. `SvObjectPool`'s `init` cloned `SvBlobPool`, so every pool made while the home pool was open, including each child pool and so each cloud document opened, gave the open blob pool a new, unopened folder. Its blobs then read as missing, and later writes and collections went to that folder.
        - **The fix is in `ProtoClass.clone()`:** a singleton that exists is answered as it is, as `instanceFromRecordInStore()` already did. `SvObjectPool` asks for `SvBlobPool.shared()`. A home pool opening under a new name closes the shared blob pool and reopens it under that name, instead of renaming it while open.
        - **Tests:** a fresh shared instance is now asked for by name, `newShared()`; 18 tests that reopened a store through `SvPersistentObjectPool.clone()` use it. `TestSingletonCloneKeepsState` fails 6 of 8 checks without the fix. The full headless suite passes, 101 of 101.

    The conformance suite does not cover blobs: running it on undreamedof.ai's server would need the Storage emulator.
6. **Spanner.** Extract the adapter from undreamedof.ai's; the app's functions move onto the core with their Firestore-scope authorizer; the suite passes on both. This step changes production storage code and needs its own go. **Done 2026-12-13**, on Steve's go.
    - **strvct:** `storage/SpannerRecordsStorage` answers the core's storage calls on Spanner. Its tables, indexes and queries are the app's, unchanged, so production data needs no migration. It takes the database from its caller, so strvct gains no dependency. It also answers the unchecked reads the app's admin tools and blob GC use.
    - **The core** gained one thing: the pool `putPool` writes says `isNew` when the commit creates it, so Spanner sets `created_at` once.
    - **undreamedof.ai:** `recordsSpanner.js` is now the core over that storage. What stays in the app is what is the app's: the Firestore-scope authorizer, the database from its settings, deleting the pools of Nodes documents, and trusted rows in its stored shape, with Firestore `Timestamp`s. Every other module calls it as before. Deployed, the functions reach strvct's files through the copy their predeploy hook already makes (`vendor/`); `strvctRecordsServer.js` finds them. A deploy that skips the hook (`just fast-deploy`) uses the copy already there.
    - **Behavior** is the same, with three small differences. A commit's payloads are now capped at 16 MB in total, which the core checks and the app's backing did not; the request limit stopped larger ones before. An expired receipt is no longer answered while it waits for Spanner's deletion policy. A request that is not a conflict or a retry now commits a transaction with nothing written, rather than rolling one back.
    - **Tests**, on the Spanner emulator:
        - the conformance suite passes on all three backings: 18 of 18 each;
        - the app's contract tests pass on both of its backings: trusted reads, blob references, and deleting the pools of Nodes;
        - all 87 of the app's records tests pass.
    - **Checks:**
        - Breaking the receipt lookup failed 2 cases, and keeping old blob references failed 1.
        - Ordering children by id failed none. The suite's children case had each order key sort the same way as its id. It now uses keys that sort differently from the ids, and the break fails it.
        - Checked directly: `created_at` is set on create and kept on update.

    Left as they were: the app's Firestore backing, which is for the emulators only, and a Spanner notifier (change streams). The app tells clients of commits over its own bus.

## Decisions on the former open questions (Claude's recommendations, accepted by Steve 2026-12-01)

- **Node version: 22**, the version undreamedof.ai's functions already run (`"engines": { "node": "22" }`). `node:sqlite` works there (checked on 22.23: `DatabaseSync` loads, with an "experimental" warning). Use it and accept the warning; the SQLite adapter is small, so moving to `better-sqlite3` is cheap if the built-in API changes.
- **Authorizers: two ship.** A dev authorizer: one local user, and it refuses connections that are not from loopback, so it cannot be exposed by accident. A token authorizer: verifies a JWT on each request (a shared secret, or a JWKS url), takes the user id from `sub`, and reads scope memberships (scope, user, role) from a table in the server's own database. Firebase ID tokens are JWTs with a JWKS url, so the same authorizer can check them.
- **Scopes stay in the protocol.** `scopeId`, the owner and placement are how strvct organizes pools (`records-scope-roots`, folders by placement), so they are general. Who belongs to a scope, and with which role, is the authorizer's business, not the protocol's.
- **Repo only at first.** Publish as an npm package once the protocol is at version 1 and the conformance suite passes on two adapters (SQLite and Spanner).
- **Blobs need a reference server too,** or the example cannot run a real app: a record names blob hashes that the client must fetch. A minimal content-addressed route set (has, get and put by hash) on files on disk, under the same authorizer; blob GC uses the core's `BlobRefs`. It is step 5 below, after watch, so the records path is proven first.

## Design history


- **2026-12-01, proposed** (Steve, Claude): prompted by the question whether strvct uses Spanner. It does not; undreamedof.ai's server does, behind the protocol. Agreed: a local backing first, Spanner second, a separate top-level server folder, a versioned protocol. Proposed here: version notices and a pull, a watch route over SSE, and a client-side source protocol that lets an app keep its own bus.
- **2026-12-01, open questions settled** (Steve): use Claude's recommendations — Node 22 with `node:sqlite`, a dev and a token authorizer, scopes in the protocol and memberships in the authorizer, repo only until version 1, and a blob reference server as a step of its own.
- **2026-12-13, step 1 built** (Claude): the protocol page and `records-info`. Reads sent before the info arrives are not held back by an unknown version; holding every read for it would add a round trip to every startup.
- **2026-12-13, step 2 built** (Claude): the conformance suite, passing on both of undreamedof.ai's backings. Blob references stay out of it until step 5 makes blobs part of the protocol.
- **2026-12-13, step 3 built** (Claude): the reference server on SQLite and the client's HTTP backend. Identity and authorization are split: an identity says who the caller is, and the authorizer says what they may do. Tombstones are never pruned yet, so `minDeltaVersion` stays 0.
