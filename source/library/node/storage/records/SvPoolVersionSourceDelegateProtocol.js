"use strict";

/**
 * @module library.node.storage.records
 */

/**
 * @interface SvPoolVersionSourceDelegateProtocol
 * @extends SvDelegateProtocol
 * @classdesc What a pool-version source tells its delegate (sendDelegateMessage
 * in SvPoolVersionSource). Every message is optional.
 */
(class SvPoolVersionSourceDelegateProtocol extends SvDelegateProtocol {

    /**
     * @description A watched pool is at a version newer than the one held.
     * The delegate pulls the changes since its version (records-changes) and
     * then tells the source with `noteHeldVersion`. Until it does, the source
     * may say so again (on the next poll, or when a watch reconnects), so a
     * pull that failed is retried; a delegate already pulling that pool
     * shares that pull.
     * @param {SvPoolVersionSource} source
     * @param {String} poolId - the cloud pool id
     * @param {Number} version - the pool's version on the server
     * @category Delegation
     */
    onPoolVersionSourceNewerVersion (source, poolId, version) {
    }

}.initThisClass());
