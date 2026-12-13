# Records server

A records server is what `SvCloudRecordStore` syncs object pools with. The protocol is in `docs/Persistence/Records Protocol`, and the plan for a reference server is in `docs/Plans/Records Server`.

This folder is Node only. It is not loaded through `_imports.json`, and none of it runs in the browser.

## What is here so far

```
server/records/
  conformance/   the protocol's test suite, run against any server
```

These are planned (Plans/Records Server, step 3): `core/` (the routes and the commit protocol), `storage/` (the SQLite adapter first), `auth/` (a dev authorizer), and `http/` (a plain JSON server, `POST /records/<route>`).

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

undreamedof.ai runs it this way against its Firestore and Spanner backings (`Servers/Firebase/functions/src/nodes/__tests__/recordsConformance.test.js`).
