"use strict";

/**
 * @module library.node.storage.records
 * @class SvRecordsHttpBackend
 * @extends ProtoClass
 * @classdesc The backend SvCloudRecordStore needs, over plain HTTP: it answers
 * `callFunction(name, args)` by posting the args as JSON to
 * `<baseUrl>/<name>` (docs/Persistence/Records Protocol), the way strvct's
 * records server takes them (server/records). A refusal comes back as an
 * Error with the server's `code`; a request that never got an answer is
 * "unavailable".
 *
 *     const backend = SvRecordsHttpBackend.clone().setBaseUrl("http://127.0.0.1:8787/records");
 *     const cloud = SvCloudRecordStore.clone().setBackend(backend);
 *
 * A server that wants a token gets it from `authorizationHeaderFunction`, an
 * async function answering the header's value ("Bearer …") or null.
 */
(class SvRecordsHttpBackend extends ProtoClass {

    initPrototypeSlots () {
        {
            const slot = this.newSlot("baseUrl", null);
            slot.setSlotType("String");
            slot.setAllowsNullValue(true);
            slot.setDescription("where the routes are, without the trailing slash: http://127.0.0.1:8787/records");
        }
        {
            const slot = this.newSlot("authorizationHeaderFunction", null);
            slot.setSlotType("Function");
            slot.setAllowsNullValue(true);
            slot.setDescription("async () → the Authorization header's value, or null to send none");
        }
    }

    /**
     * @description Calls a route and answers its JSON.
     * @param {String} name - "records-open", …
     * @param {Object} args
     * @returns {Promise<Object>}
     * @category Calls
     */
    async callFunction (name, args) {
        assert(this.baseUrl(), "SvRecordsHttpBackend has no baseUrl");
        const response = await this.asyncPost(this.baseUrl() + "/" + encodeURIComponent(name), args || {});
        const answer = await this.asyncJsonOf(response);
        if (!response.ok) {
            throw this.errorFor(name, response.status, answer);
        }
        return answer;
    }

    /**
     * @description The request's headers: JSON, and the authorization when there is one.
     * @returns {Promise<Object>}
     * @category Calls
     */
    async asyncHeaders () {
        const headers = { "Content-Type": "application/json" };
        const fn = this.authorizationHeaderFunction();
        const authorization = fn ? await fn() : null;
        if (authorization) {
            headers.Authorization = authorization;
        }
        return headers;
    }

    async asyncPost (url, args) {
        try {
            return await fetch(url, { method: "POST", headers: await this.asyncHeaders(), body: JSON.stringify(args) });
        } catch (error) {
            const failure = new Error("records server unreachable at " + url + ": " + error.message);
            failure.code = "unavailable";
            throw failure;
        }
    }

    async asyncJsonOf (response) {
        try {
            return await response.json();
        } catch {
            return null;
        }
    }

    /**
     * @description The Error for a refusal: the server's message and code.
     * @param {String} name
     * @param {Number} status
     * @param {Object|null} answer - { error, code }
     * @returns {Error}
     * @category Calls
     */
    errorFor (name, status, answer) {
        const { error: message, code } = answer || {};
        const error = new Error(message || (name + " failed with HTTP " + status));
        error.code = code || "internal";
        error.httpStatus = status;
        return error;
    }

}.initThisClass());
