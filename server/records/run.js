#!/usr/bin/env node
"use strict";

/**
 * Runs a records server for development: one local user (DevIdentity), on
 * this machine only, with its records in a SQLite file.
 *
 *   node server/records/run.js [--database records.sqlite] [--port 8787] [--origin http://localhost:8000]
 *
 * --origin, repeatable, names a browser origin allowed to call it. Blobs are
 * files in "<database>.blobs"; blob GC sweeps once an hour.
 */

const { createRecordsServer } = require("./index");

const SWEEP_MS = 60 * 60 * 1000;

function optionsFrom (args) {
    const options = { database: "records.sqlite", port: 8787, allowedOrigins: [] };
    for (let i = 0; i < args.length; i += 2) {
        const [flag, value] = [args[i], args[i + 1]];
        if (flag === "--database") options.database = value;
        else if (flag === "--port") options.port = Number(value);
        else if (flag === "--origin") options.allowedOrigins.push(value);
        else throw new Error("unknown option " + flag + " (--database, --port, --origin)");
    }
    return options;
}

async function main () {
    const options = optionsFrom(process.argv.slice(2));
    const server = createRecordsServer(options);
    const port = await server.http.listen(options.port, "127.0.0.1");
    console.log("records server: http://127.0.0.1:" + port + "/records/<route>, database " + options.database + ", blobs in " + options.database + ".blobs, user \"local\"");
    const sweeping = setInterval(() => sweep(server), SWEEP_MS);
    const stop = async () => {
        clearInterval(sweeping);
        await server.close();
        process.exit(0);
    };
    process.on("SIGINT", stop);
    process.on("SIGTERM", stop);
}

async function sweep (server) {
    try {
        const { marked, deleted, revived } = await server.blobs.sweep();
        if (marked.length + deleted.length + revived.length > 0) {
            console.log("blob GC: " + marked.length + " marked unreferenced, " + deleted.length + " deleted, " + revived.length + " referenced again");
        }
    } catch (error) {
        console.error("blob GC failed:", error);
    }
}

main().catch((error) => {
    console.error(error.message);
    process.exit(1);
});
