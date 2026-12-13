"use strict";

/**
 * A notifier tells watchers that a pool moved to a new version
 * (Plans/Records Server, Live updates). RecordsService publishes one notice
 * per pool after each commit lands: `{ poolId, scopeId, version }`.
 *
 * This one is in-process, for a single server (the SQLite example). Several
 * servers over one database need the database's own feed instead (Postgres
 * LISTEN/NOTIFY, Spanner change streams) behind the same two calls:
 *
 *   publish (notice)
 *   subscribe (fn)  → a function that unsubscribes
 */
class InProcessNotifier {

    constructor () {
        this._listeners = new Set();
    }

    publish (notice) {
        for (const listener of Array.from(this._listeners)) {
            try {
                listener(notice);
            } catch (error) {
                console.error("records notifier: a watcher failed:", error);
            }
        }
    }

    subscribe (listener) {
        this._listeners.add(listener);
        return () => this._listeners.delete(listener);
    }

    listenerCount () {
        return this._listeners.size;
    }
}

module.exports = { InProcessNotifier };
