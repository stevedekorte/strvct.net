#!/usr/bin/env node
"use strict";

/**
 * Runs a records server for development: one local user (DevIdentity), on
 * this machine only, with its records in a SQLite file.
 *
 *   node server/records/run.js [--database records.sqlite] [--port 8787] [--origin http://localhost:8000]
 *
 * --origin, repeatable, names a browser origin allowed to call it.
 */

const { createRecordsServer } = require("./index");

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
    console.log("records server: http://127.0.0.1:" + port + "/records/<route>, database " + options.database + ", user \"local\"");
    const stop = async () => {
        await server.http.close();
        await server.storage.close();
        process.exit(0);
    };
    process.on("SIGINT", stop);
    process.on("SIGTERM", stop);
}

main().catch((error) => {
    console.error(error.message);
    process.exit(1);
});
