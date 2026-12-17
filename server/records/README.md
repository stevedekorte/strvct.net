# Records server

A records server is what `SvCloudRecordStore` syncs object pools with. The protocol is in `docs/Persistence/Records Protocol`, and the plan for a reference server is in `docs/Plans/Records Server`.

This folder is Node only. It is not loaded through `_imports.json`, and none of it runs in the browser.

## What is here

```
server/records/
  index.js        createRecordsServer: the parts below, put together
  run.js          a dev server: node server/records/run.js [--database f] [--port 8787] [--origin url]
  core/           RecordsService: the routes, the checks on what a client may send, the commit protocol;
                  InProcessNotifier: tells watchers of each commit (records-watch);
                  BlobService: the blob routes, signed upload URLs, blob GC
  blobs/          FileBlobStore: blob bytes as files named by their SHA-256
  storage/        SqliteRecordsStorage, on Node's built-in node:sqlite (Node 22.5 or later);
                  SpannerRecordsStorage, on Cloud Spanner (the caller hands in the database)
  auth/           ScopeAuthorizer (roles in the server's own tables; a user owns their home scope),
                  DevIdentity (one local user, this machine only), TokenIdentity (bearer tokens)
  http/           RecordsHttpServer: POST /records/<route>, JSON, CORS for listed origins;
                  records-watch as Server-Sent Events; GET and PUT /records/blobs/<hash>
  conformance/    the protocol's test suite, run against any server
```

No dependencies beyond Node. On Node 22, `node:sqlite` prints an "experimental" warning once. The Spanner storage needs `@google-cloud/spanner`, which the caller requires and makes the database with, so this folder does not depend on it.

### Running one

```bash
node server/records/run.js --database records.sqlite --origin http://localhost:8000
```

That serves `http://127.0.0.1:8787/records/<route>` to one user, `local`, from this machine only. Blobs are files in `records.sqlite.blobs`, and blob GC sweeps hourly. Point a strvct app at it:

```javascript
const backend = SvRecordsHttpBackend.clone().setBaseUrl("http://127.0.0.1:8787/records");
const cloud = SvCloudRecordStore.clone().setBackend(backend);
```

In code, `createRecordsServer({ database, identity, allowedOrigins, limits, heartbeatMs, blobDirectory, maxBlobBytes })` answers `{ http, service, storage, authorizer, notifier, blobs, close }`; `await http.listen(port)` starts it. `authorizer.setRole(scopeId, uid, "editor")` and `authorizer.setVisibility(scopeId, "public")` share a scope.

To follow commits live, a client watches the pools it holds (`TestRecordsWatch`):

```javascript
const source = await SvPoolVersionSource.asyncForCloudStore(cloud); // watch here; polling for a server without it
source.setDelegate(follower).watchPool(poolId, heldVersion).start();
// follower.onPoolVersionSourceNewerVersion(source, poolId, version): pull records-changes, then source.noteHeldVersion(poolId, version)
```

Blobs go through `SvFsClient`, as they do against undreamedof.ai's server (`TestRecordsBlobs`):

```javascript
SvFsClient.shared().setBackend(SvRecordsServerFsBackend.clone().setRecordsBackend(backend));
await SvFsClient.shared().asyncUploadLocalBlob({ hash, scopeRootId: "local" }); // from SvBlobPool
const url = await SvFsClient.shared().asyncBlobUrl(hash);                       // no token needed to read it
```

### On Cloud Spanner

`SpannerRecordsStorage` is the storage undreamedof.ai's server runs on in production. It answers the same calls as the SQLite storage, so `RecordsService` runs on it unchanged. Apply `SPANNER_SCHEMA` to a database, then:

```javascript
const { Spanner } = require("@google-cloud/spanner");
const database = new Spanner({ projectId }).instance(instanceId).database(databaseId);
const service = new RecordsService({ storage: new SpannerRecordsStorage(database), authorizer });
```

Spanner keeps records only, not scopes, so the authorizer reads scope roles from wherever the app keeps them. undreamedof.ai reads them from Firestore (`Servers/Firebase/functions/src/nodes/recordsSpanner.js`). There is no Spanner notifier yet: a single server can use `InProcessNotifier`, and several servers need a shared feed, such as Spanner change streams. Blobs on Spanner are the app's business too: undreamedof.ai keeps them in Cloud Storage, and GC reads `poolsReferencingBlobs` and `isBlobReferenced` from this storage.

The storage also answers unchecked reads for a server's own tools (admin pages, GC, migrations), which must never be routes: `rootRow`, `scopeRootRowsAll`, `rootRowsOfClass`, `forEachRootRow`, `poolIdsInScopes`, `poolsReferencingBlobs`, `isBlobReferenced` and `recordPayload`.

### Plugging in other parts

`RecordsService` takes any storage adapter and authorizer, and optionally a notifier (several servers over one database need the database's own feed, behind `publish` and `subscribe`); the calls each must answer are listed at the top of `core/RecordsService.js`. An identity answers `callerOf(request)` with a uid, or null for a caller not signed in.

## The conformance suite

`conformance/recordsConformance.js` has no dependencies. It calls a server only the way a client does, with `callFunction(name, args)`. Who belongs to a scope is the server's business, so a **harness** sets that up and resets the server between cases:

```javascript
const harness = {
    name: "my server",
    reset: async () => { /* empty every pool, receipt and scope */ },
    callerAs: (uid) => ({ callFunction: (name, args) => /* that route's answer for uid (null: not signed in) */ }),
    grant: async (scopeId, uid, access) => { /* "write" (an editor) or "read" (a viewer) */ },
    makePublic: async (scopeId) => { /* readable by anyone signed in */ },
    homeScopeOf: (uid) => uid // the scope of a pool the caller creates with no scope named
};
```

Run it in plain Node:

```javascript
const { runConformance } = require("./conformance/recordsConformance");
const { failed } = await runConformance(harness); // prints each case
```

Or with a test framework, one test per case:

```javascript
const { conformanceCases } = require("./conformance/recordsConformance");
test.each(conformanceCases())("%s", (name, run) => run(harness));
```

undreamedof.ai runs it this way against its Firestore and Spanner backings (`Servers/Firebase/functions/src/nodes/__tests__/recordsConformance.test.js`); its Spanner backing is this folder's `RecordsService` on `SpannerRecordsStorage`. strvct runs it against this server over HTTP (`tests/headless/TestRecordsServerConformance.js`).
