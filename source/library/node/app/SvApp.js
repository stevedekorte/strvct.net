"use strict";

/**
 * @module library.node
 */

/**
 * @class SvApp
 * @extends SvTitledNode
 * @classdesc A shared instance that represents the application.
 *
 * Handles:
 * - starting up persistence system
 * - setting up user interface, if any
 *
 * For your application, create a subclass if needed.
 *
 * NOTES
 *
 * Originally planned to have a shared instance of SvApp that would be the root of the object graph,
 * so we'd load the store and then call run on the SvApp instance loaded from it.
 *
 * But that felt difficult so instead we create an instance now, and ask it to load the object pool the store.
 */

(class SvApp extends SvTitledNode {

    /**
     * @static
     * @description Initializes the class
     * @category Initialization
     */
    static initClass () {
        this.setIsSingleton(true);
    }

    /**
     * @static
     * @description Returns the shared context
     * @returns {SvApp} The shared context
     * @category Instance Management
     */
    static sharedContext () {
        // We override sharedContext so all subclasses use the same shared value
        // and anyone can call SvApp.shared() to access it
        return SvApp;
    }

    /**
     * @description Initializes the prototype slots
     * @category Initialization
     */
    initPrototypeSlots () {

        {
            const slot = this.newSlot("isRunning", false);
            slot.setSlotType("Boolean");
        }

        /**
         * @member {SvPersistentObjectPool} store
         * @category Data Management
         */
        {
            const slot = this.newSlot("store", null);
            slot.setSlotType("SvPersistentObjectPool");
        }

        /**
         * @member {SvModel} model
         * @category Model
         */
        {
            const slot = this.newSlot("model", null);
            slot.setSlotType("SvModel");
        }

        /**
         * @member {String} userInterfaceClassName - the UI to run: by default
         * SvWebUserInterface in a browser (the model shown in a column
         * browser) and SvUserInterface elsewhere. An app names its own in
         * initPrototype.
         * @category UI
         */
        {
            const slot = this.newSlot("userInterfaceClassName", "SvUserInterface");
            slot.setSlotType("String");
        }

        /**
         * @member {SvUserInterface} userInterface
         * @category UI
         */
        {
            const slot = this.newSlot("notices", null); // the notices showing now (SvNotices): model code shows them, the UI renders them
            slot.setSlotType("SvNotices");
            slot.setFinalInitProto(SvNotices);
            slot.setShouldStoreSlot(false);
        }
        {
            const slot = this.newSlot("userInterface", null);
            slot.setSlotType("SvUserInterface");
            //slot.setFinalInitProto(SvUserInterface);
            // note: we want to be able to support 1) web ui 2) cli ui 3) no ui i.e. headless mode
        }

        /**
         * @member {String} name
         * @category Metadata
         */
        {
            const slot = this.newSlot("name", "App");
            slot.setSlotType("String");
        }

        /**
         * @member {Array} version
         * @category Metadata
         */
        {
            const slot = this.newSlot("version", [0, 0]);
            slot.setSlotType("Array");
        }

        /**
         * @member {Boolean} hasDoneAppInit
         * @category State Management
         */
        {
            const slot = this.newSlot("hasDoneAppInit", false);
            slot.setSlotType("Boolean");
        }

        /**
         * @member {Promise} didInitPromise
         * @category Initialization
         */
        {
            const slot = this.newSlot("didInitPromise", null);
            //slot.setSlotType("Promise");
            slot.setFinalInitProto(Promise);
        }

        /**
         * @member {Promise} userInterfaceReadyPromise - resolves with the
         * userInterface once it is ready to navigate (or, headless, once the
         * environment reports no navigable UI). Created up front so awaiting
         * after readiness resolves immediately.
         * @category Initialization
         */
        {
            const slot = this.newSlot("userInterfaceReadyPromise", null);
            slot.setFinalInitProto(Promise);
        }

        /**
         * @member {Boolean} developerMode - Whether the developer mode is enabled
         * @category State Management
         */
        {
            const slot = this.newSlot("developerMode", false);
            slot.setInspectorPath("");
            slot.setLabel("developer mode");
            slot.setShouldStoreSlot(false);
            slot.setSyncsToView(true);
            slot.setDuplicateOp("duplicate");
            slot.setSlotType("Boolean");
            slot.setIsSubnodeField(false);
        }
    }

    /**
     * @description Initializes the prototype
     * @category Initialization
     */
    initPrototype () {
        this.setIsDebugging(true);
        if (SvPlatform.isBrowserPlatform()) {
            this.setUserInterfaceClassName("SvWebUserInterface");
        }
    }

    /**
     * @description The app class a page runs: the one subclass of SvApp
     * with no subclasses of its own, or null if there is none or more than
     * one (then the page starts its app itself).
     * @returns {Function|null}
     * @category Lifecycle
     */
    static loadedAppClass () {
        const leaves = SvApp.descendantClasses().filter(aClass => aClass.childClasses().size === 0);
        return leaves.length === 1 ? leaves[0] : null;
    }

    /**
     * @description Runs the loaded app, if there is exactly one: called by
     * the boot loader in a browser once every resource is loaded, so a web
     * app needs no start script. Running is idempotent, so an app that also
     * starts itself is not run twice.
     * @returns {Promise<SvApp|null>}
     * @category Lifecycle
     */
    static async asyncRunLoadedApp () {
        const appClass = this.loadedAppClass();
        if (!appClass) {
            return null;
        }
        const app = appClass.shared();
        await app.run();
        return app;
    }

    /**
     * @description Initializes the instance
     * @category Initialization
     */
    init () {
        super.init();
        this.initUserInterface();
        //this.setDidInitPromise(Promise.clone());
    }

    initUserInterface () {
        const uiClass = SvGlobals.get(this.userInterfaceClassName());
        assert(uiClass, "User interface class " + this.userInterfaceClassName() + " not found");
        assert(uiClass.isKindOf(SvUserInterface), "User interface class " + this.userInterfaceClassName() + " is not a subclass of SvUserInterface");
        this.setUserInterface(uiClass.clone());
    }

    finalInit () {
        super.finalInit();
        this.showVersionJson();
    }

    /**
     * @description Returns the default chat model from services.
     * Acts as the terminal fallback for ancestor-walk model resolution.
     * @returns {SvAiChatModel} The default chat model
     * @category AI
     */
    defaultChatModel () {
        // SvServices.shared() returns the app's concrete subclass (the app's own services class)
        return SvServices.shared().defaultChatModel();
    }

    /**
     * @description Returns the title of the app
     * @returns {string} The title
     * @category Metadata
     */
    title () {
        return this.name();
    }

    logPrefix () {
        return "[" + this.thisClass().svType() + "] ";
    }

    async showVersionJson () {
        const json = await this.asyncVersionJson();
        console.log(this.logPrefix(), "version: ", json);

        //console.log(this.logPrefix(), "App git head hash: '" + json.gitHash + "'");
        //console.log(this.logPrefix(), "App git tag: '" + json.gitTag + "' short hash: '" + json.gitHashShort + "' timestamp: '" + json.buildTimestamp + "'");
    }

    async asyncVersionJson () {
        if (this._versionJson) {
            return this._versionJson;
        }
        /*
        sample json file:
          {
            "gitTag": "",
            "gitHash": "eb30038f...",
            "gitHashShort": "eb30038",
            "buildTimestamp": "2025-11-16T12:34:56Z"
        }
        */
        const fileName = "app-version.json";
        const file = SvFileResources.shared().rootFolder().fileWithName(fileName);
        if (!file) {
            console.error("versionJson: no file found in " + fileName);
            return null;
        }
        const data = await file.promiseData();
        const json = JSON.parse(data.asString()); // { "version": "1.0.0", "buildId": "1234567890" }
        this._versionJson = json;
        return json;
    }

    /**
     * @description Runs the app
     * @category Lifecycle
     */
    async run () {
        if (this.isRunning()) {
            return;
        }
        this.setIsRunning(true);

        this.userInterface().setApp(this);
        await this.userInterface().assertCanRun(); // e.g. check for other tabs
        this.bootPerfMark("canRunChecked");

        await this.initAndOpenStore(); // will create model
        await this.setup();
    }

    // --- open store ---

    modelClass () {
        const className = this.thisPrototype().slotNamed("model").slotType();
        return SvGlobals.get(className);
    }

    /**
     * @description The localStorage key for the clear-on-boot request flag.
     * @returns {string}
     * @category Data Management
     */
    static clearStoreOnBootKey () {
        return "SvApp_clearStoreOnBoot";
    }

    /**
     * @description Request that the NEXT boot deletes the app's persistent
     * stores (object pool + blob pool) before opening them. Used by logout
     * flows on shared browsers: deleting at boot — before any connection is
     * open — avoids IndexedDB's blocked-deletion race entirely. The caller
     * reloads the page after setting this. Content caches (CAM/hash cache,
     * localStorage) are NOT touched — only account/game data stores.
     * @category Data Management
     */
    static requestClearStoreOnBoot () {
        this.sharedUserInterface().setDeviceValue(this.clearStoreOnBootKey(), true);
    }

    /**
     * @description The running app's user interface: device values and reload go through it.
     * @returns {SvUserInterface}
     * @category Data Management
     */
    static sharedUserInterface () {
        return this.shared().userInterface();
    }

    /**
     * @description Clears the app's account/game data stores (object pool
     * contents + blob pool) on the LIVE connections — used by logout so
     * nothing readable remains in IndexedDB before the user walks away from
     * a shared machine. Logout is rare and exceptional, so thoroughness
     * beats speed here. Content caches (CAM/hash cache, localStorage) are
     * untouched. Callers should also requestClearStoreOnBoot() as a backstop
     * for any records a stray in-flight write re-persists before navigation.
     * @category Data Management
     */
    async asyncClearGameDataStores () {
        await this.store().promiseDeleteAll();
        await this.store().asyncClearBlobPool();
    }

    // --- account reset epoch (app plan: Account Reset Epoch) ---
    // The device's last-ACCEPTED reset epoch per user, kept as a device
    // value (localStorage in a browser) — deliberately OUTSIDE the object
    // pool, because accepting an epoch bump is what DROPS the pool; the
    // stamp must survive the drop or the next boot would loop.

    static acceptedResetEpochKeyForUser (uid) {
        return "SvApp_acceptedResetEpoch_" + uid;
    }

    static acceptedResetEpochForUser (uid) {
        if (!uid) {
            return 0;
        }
        return Number(this.sharedUserInterface().deviceValue(this.acceptedResetEpochKeyForUser(uid))) || 0;
    }

    static setAcceptedResetEpochForUser (uid, epoch) {
        if (uid) {
            this.sharedUserInterface().setDeviceValue(this.acceptedResetEpochKeyForUser(uid), Number(epoch));
        }
    }

    /**
     * @description Reload the page to complete a data reset (pairs with
     * requestClearStoreOnBoot — the boot path deletes the stores before
     * any connection opens). Headless there is nothing to reload.
     * @category Data Management
     */
    static hardReloadForDataReset () {
        this.shared().userInterface().reloadApp();
    }

    /**
     * @description Consumes the clear-on-boot flag (returns whether it was set).
     * @returns {boolean}
     * @category Data Management
     */
    static consumeClearStoreOnBootFlag () {
        const ui = this.sharedUserInterface();
        const isSet = Boolean(ui.deviceValue(this.clearStoreOnBootKey())); // true, or 1 from the old "1"
        if (isSet) {
            ui.setDeviceValue(this.clearStoreOnBootKey(), null);
        }
        return isSet;
    }

    async initAndOpenStore () {
        SvBootLoadingView.shared().setSubtitle("opening data store");

        this.setStore(this.defaultStore());
        this.store().setName(this.svType()); // name of the database

        const clearFirst = this.thisClass().consumeClearStoreOnBootFlag();

        if (clearFirst) {
            SvBootLoadingView.shared().setSubtitle("clearing local data");
            console.log(this.logPrefix(), "clear-on-boot requested (logout wipe): clearing object pool and blob pool");
            await this.clearStoreThenClose();
            await this.store().asyncClearBlobPool();
        }
        await this.openStore();
    }

    /**
     * @description Clears the store
     * @category Data Management
     */
    async clearStoreThenClose () {
        this.logDivider("begin clearStoreThenClose");
        await this.store().promiseDeleteAll();
        await this.store().promiseClose();
        this.logDivider("end clearStoreThenClose");
    }

    /**
     * @description Opens the store and runs the app
     * @category Initialization
     */
    /**
     * @description Records a boot timing mark if the SvBootPerf recorder is present.
     * @param {string} name - The mark name.
     * @category Performance Tracking
     */
    bootPerfMark (name) {
        if (SvGlobals.has("SvBootPerf")) {
            SvGlobals.get("SvBootPerf").mark(name);
        }
    }

    /**
     * @description The localStorage key holding a one-line summary of the
     * previous boot's store size. localStorage and IndexedDB are evicted on
     * different schedules, so this survives an IndexedDB wipe and lets a
     * SINGLE load answer "was the store populated last time?" — otherwise it
     * takes two consecutive reloads to tell a cold first visit apart from an
     * eviction, and a user can't easily be asked to do that reliably.
     * @returns {string}
     * @category Performance Tracking
     */
    static bootStoreStatsKey () {
        return "SvApp_lastBootStoreStats";
    }

    /**
     * @description Describes the previous boot's store size for the boot log.
     * @returns {string} e.g. "; previous boot 3.2h ago had 412 records" (empty if unknown)
     * @category Performance Tracking
     */
    previousBootStoreDescription () {
        try {
            const previous = this.userInterface().deviceValue(SvApp.bootStoreStatsKey());
            if (!previous) {
                return "; no previous boot recorded (first visit, or the device values were cleared too)";
            }
            const hoursAgo = (Date.now() - previous.at) / (1000 * 60 * 60);
            const age = hoursAgo < 1 ? Math.round(hoursAgo * 60) + "m" : hoursAgo.toFixed(1) + "h";
            return "; previous boot " + age + " ago had " + previous.records + " records";
        } catch {
            return "";
        }
    }

    /**
     * @description Records this boot's store size for the next boot to compare against.
     * @param {Number} recordCount - Number of records present after the store opened.
     * @category Performance Tracking
     */
    recordBootStoreStats (recordCount) {
        try {
            this.userInterface().setDeviceValue(SvApp.bootStoreStatsKey(), { at: Date.now(), records: recordCount });
        } catch {
            // diagnostic only — never break boot
        }
    }

    async openStore () {
        await this.store().promiseOpen();
        this.bootPerfMark("storeRecordsRead");
        try {
            const recordsMap = new Map();
            this.store().forEachRecordJson((pid, jsonString) => recordsMap.set(pid, jsonString));
            let bytes = 0;
            const typeCounts = new Map();
            const typeRegex = /"type":\s*"([^"]+)"/;
            recordsMap.forEach(v => {
                if (typeof(v) === "string") {
                    bytes += v.length;
                    const match = v.match(typeRegex);
                    const typeName = match ? match[1] : "(untyped)";
                    typeCounts.set(typeName, (typeCounts.get(typeName) || 0) + 1);
                } else {
                    bytes += (v && v.byteLength) || 0;
                }
            });
            console.log("[SvBootPerf] store records: " + recordsMap.size + " (~" + Math.round(bytes / 1024) + "KB)" +
                this.previousBootStoreDescription());
            this.recordBootStoreStats(recordsMap.size);
            const topTypes = Array.from(typeCounts.entries()).sort((a, b) => b[1] - a[1]).slice(0, 20);
            topTypes.forEach(([typeName, count]) => {
                console.log("[SvBootPerf]   " + String(count).padStart(6) + "  " + typeName);
            });
        } catch (e) {
            // diagnostic only — never break boot
        }
        this.store().rootOrIfAbsentFromClosure(() => {
            return this.modelClass().clone();
        });

        const currentRootObject = this.store().rootObject();

        const isCorrectModel = !Type.isNullOrUndefined(currentRootObject) && this.store().rootObject().isKindOf(this.modelClass());
        if (!isCorrectModel) {
            console.error("Model is not correct type: " + this.store().rootObject().thisClass().svType());
            if (this._attemptToResetStore === true) {
                throw new Error("Failed to open store with correct model after reset");
            }
            this._attemptToResetStore = true;
            await this.clearStoreThenClose();
            await this.openStore();
        }
        this.setModel(this.store().rootObject());
        this.bootPerfMark("storeOpened");
        try {
            // instantiated vs stored: the direct measure of lazy-slot adoption.
            // (records − instantiated) ≈ how many objects stayed cold at boot.
            const active = this.store().activeObjects().count();
            const records = this.store().count();
            console.log("[SvBootPerf] instantiated at open: " + active + " of " + records + " records (" + (records - active) + " cold)");

            // what's still eager — names the next lazy boundary
            const typeCounts = new Map();
            this.store().activeObjects().forEachKV((pid, obj) => {
                const typeName = (obj && obj.svType) ? obj.svType() : "(unknown)";
                typeCounts.set(typeName, (typeCounts.get(typeName) || 0) + 1);
            });
            Array.from(typeCounts.entries()).sort((a, b) => b[1] - a[1]).slice(0, 15).forEach(([typeName, count]) => {
                console.log("[SvBootPerf]   eager: " + String(count).padStart(6) + "  " + typeName);
            });
        } catch (e) {
            // diagnostic only — never break boot
        }
        SvBootLoadingView.shared().setSubtitle("data store opened");
    }

    pauseReactiveSystem () {
        SvSyncScheduler.shared().pause();
        SvNotificationCenter.shared().pause();
    }

    resumeReactiveSystem () {
        SvSyncScheduler.shared().resume();
        SvNotificationCenter.shared().resume();
    }

    /**
     * @description Sets up the app
     * @category Initialization
     */
    async setup () {
        SvBootLoadingView.shared().setSubtitle("setup app");

        this.pauseReactiveSystem();

        await this.setupModel();
        this.bootPerfMark("modelSetup");
        await this.setupUserInterfaceIfNeeded();
        this.bootPerfMark("uiSetup");
        await this.appDidInit();
        this.bootPerfMark("appDidInit");

        this.resumeReactiveSystem();
        SvBootLoadingView.shared().setSubtitle("app initialized");
    }

    async setupModel () {
        SvBootLoadingView.shared().setSubtitle("setup model");
        await this.model().setup();
    }

    async setupUserInterfaceIfNeeded () {
        SvBootLoadingView.shared().setSubtitle("setup ui");
        await this.userInterface().setup();
    }

    /**
     * @description Called when the app has finished initializing
     * @category Lifecycle
     */
    async appDidInit () {
        this.setHasDoneAppInit(true);

        this.model().appDidInit();
        this.userInterface().appDidInit();

        //this.postNoteNamed("appDidInit");
        //await this.afterAppDidInit();
        this.postAppDidInit();
    }

    postAppDidInit () {
        this.postNoteNamed("appDidInit");
        this.addWeakTimeout(() => {
            this.scheduleMethodForNextCycle("afterAppDidInit");
        }, 0);
    }

    /**
     * @description Called after the app UI has initialized
     * @category Lifecycle
     */
    async afterAppDidInit () {
        // Time from the appDidInit mark to here is dominated by the resumed
        // reactive system performing the initial view sync (first real render).
        this.bootPerfMark("initialUiSync");
        this.model().afterAppDidInit();
        this.bootPerfMark("modelAfterInit");
        this.userInterface().afterAppDidInit();
        this.bootPerfMark("afterAppDidInit");
        this.didInitPromise().callResolveFunc(this);
        this.scheduleMethodForNextCycle("appInitCompleted");
    }

    appInitCompleted () {
        if (SvGlobals.has("SvBootPerf")) {
            SvGlobals.get("SvBootPerf").report();
        }
        // Start after init so boot work (tracked by SvBootPerf) doesn't file reports
        if (SvGlobals.has("SvLongTaskMonitor")) {
            SvLongTaskMonitor.shared().startIfSupported();
        }
        this.warnIfStorageIsMemoryOnly();
    }

    /**
     * @description Warns the user, once, in the notice bar, when this
     * device keeps nothing: the browser offers no local storage (Safari in
     * Lockdown Mode has no IndexedDB), so the stores fell back to memory
     * (SvStorageFolder). The app works, but nothing stays on this device
     * between visits, which went unnoticed with only a console line.
     * @category Storage
     */
    warnIfStorageIsMemoryOnly () {
        if (!this.shouldWarnStorageIsMemoryOnly()) {
            return this;
        }
        const notice = SvNotice.idMessage("storageUnavailable", this.storageUnavailableMessage());
        notice.setDismissAction(SvNoticeAction.labelTargetMethod("", this, "didDismissStorageWarning"));
        this.notices().show(notice);
        return this;
    }

    /**
     * @description Whether to warn: storage is memory-only, it was not
     * asked for (memoryOnly=1, for trying things out), and the warning was
     * not closed before. Closing it is remembered as a device value
     * (localStorage, which Lockdown Mode may still allow; if not, the
     * warning shows once per visit).
     * @returns {Boolean}
     * @category Storage
     */
    shouldWarnStorageIsMemoryOnly () {
        return SvStorageFolder.usesMemory() &&
            !SvStorageFolder.isMemoryOnlyRequested() &&
            this.userInterface().deviceValue("storageWarningDismissed") !== true;
    }

    /**
     * @description The warning's text. About this device only: an app that
     * also saves elsewhere (to an account) overrides this to say so.
     * @returns {String}
     * @category Storage
     */
    storageUnavailableMessage () {
        return "Local storage is turned off in this browser (Safari’s Lockdown Mode does this), so nothing is kept on this device between visits.";
    }

    /**
     * @description The warning was closed: don't show it again here.
     * @category Storage
     */
    didDismissStorageWarning () {
        this.userInterface().setDeviceValue("storageWarningDismissed", true);
    }

    // --- user interface readiness ---

    /**
     * @description A promise that resolves with the userInterface once it is
     * ready to navigate — or, in a headless run, once the environment reports
     * there is no navigable UI (resolves with the headless UI, whose
     * providesNavigation() is false). Awaiting after readiness resolves
     * immediately. Use this instead of polling or retrying:
     *     const ui = await SvApp.shared().promiseUserInterfaceReady();
     *     if (ui.providesNavigation()) { ... }
     * @returns {Promise<SvUserInterface>}
     * @category Lifecycle
     */
    promiseUserInterfaceReady () {
        return this.userInterfaceReadyPromise();
    }

    /**
     * @description Called by the environment layer when the UI is ready to
     * navigate (browser: SvBrowserView after its root column is materialized;
     * headless: SvHeadlessUserInterface once init is done). Idempotent —
     * resolves the promise once.
     * @returns {SvApp}
     * @category Lifecycle
     */
    markUserInterfaceReady () {
        if (this._userInterfaceReadyMarked) {
            return this;
        }
        this._userInterfaceReadyMarked = true;
        this.userInterfaceReadyPromise().callResolveFunc(this.userInterface());
        return this;
    }

    // --- app lifecycle (routed from the environment layer) ---
    //
    // The environment (SvWebUserInterface for browsers, SvHeadlessUserInterface
    // for headless) translates its concrete signals — DOM events, process
    // signals — into these calls. SvApp fans them out to the model (and is the
    // natural place to notify other participants later). Keeping the routing
    // here means the model stays environment-agnostic.

    /**
     * @description Connectivity restored.
     * @category Lifecycle
     */
    onAppDidGoOnline () {
        this.model().onAppDidGoOnline();
        return this;
    }

    /**
     * @description Connectivity lost.
     * @category Lifecycle
     */
    onAppDidGoOffline () {
        this.model().onAppDidGoOffline();
        return this;
    }

    /**
     * @description The app is being backgrounded.
     * @category Lifecycle
     */
    onAppWillSuspend () {
        this.model().onAppWillSuspend();
        return this;
    }

    /**
     * @description The app is about to terminate.
     * @returns {Boolean} true to request that termination be blocked.
     * @category Lifecycle
     */
    onAppWillTerminate () {
        return this.model().onAppWillTerminate() === true;
    }

    /**
     * @description Sets the name of the app
     * @param {string} aString - The new name
     * @returns {SvApp} The app instance
     * @category Metadata
     */
    setName (aString) {
        this._name = aString;
        this.setTitle(aString);
        return this;
    }

    /**
     * @description Returns the version string
     * @returns {string} The version string
     * @category Metadata
     */
    versionsString () {
        return this.version().join(".");
    }

    /**
     * @description Returns the full version string
     * @returns {string} The full version string
     * @category Metadata
     */
    fullVersionString () {
        return "Application '" + this.name() + "' version " + this.versionsString();
    }

    // developer mode

    toggleDeveloperMode () {
        const devMode = this.developerMode();
        this.setDeveloperMode(!devMode);
        return this;
    }

    didUpdateSlotDeveloperMode (/*oldValue, newValue*/) {
        this.postNoteNamed("onAppDeveloperModeChangedNote");
    }

    /**
     * @description Shows the classes
     * @category Debugging
     */
    showClasses () {
        const s = ProtoClass.subclassesDescription();
        console.log(this.logPrefix(), s);
    }

    /**
     * @description Navigate to the purchase-credits UI, then return to
     * optionalNode (or the current nav leaf). Framework apps have no
     * wallet — the Uo subclass implements this. Call on the shared
     * instance: SvApp.shared().navToPurchaseCreditsThenReturn(node).
     * @param {SvNode} [optionalNode] - node to return to after purchase
     * @returns {SvApp}
     * @category Credits
     */
    navToPurchaseCreditsThenReturn (/*optionalNode*/) {
        throw new Error(this.svType() + ".shared().navToPurchaseCreditsThenReturn is not implemented");
    }

    // General Cloud APIs
    // These are here so services which need them don't have to be tied directly to
    // the service that provide them. The app can override these to route them appropriately.
    // e.g. if an AI service requests takes a url to a public file, we can use this to upload
    // the file to the cloud and return the url, without tying it to specific cloud services.

    /*
     couldBlobStore
     - asyncStoreBlob(blob)
     - asyncGetBlob(hash)
     - asyncHasHash(hash)
     - asyncRemoveHash(hash)
     - asyncPublicUrlForHash(hash)

     cloudDocStore
     - asyncAtPathPut(path, json)
     - asyncAtPath(path)
     - asyncHasPath(path)
     - asyncRemoveAtPath(path)
     - asyncPublicUrlAtPath(path)

     folderAtPath(path) // asyncSet(name, value), asyncGet(name), asyncRemove(name), asyncHas(name)
    */

    cloudStorageService () {
        return SvFirebaseService.shared().firebaseStorageService();
    }

    cloudDocStore () {
        return SvFirebaseService.shared().firestoreDatabaseService();
    }

    async asyncPublicUrlForBlob (blob) {
        return await this.cloudStorageService().asyncPublicUrlForBlob(blob);
    }

    /**
     * @description Fetches the blob for a content hash from cloud storage.
     * @param {String} hash - The hex sha256 content hash.
     * @param {Object} [options] - Passed through to the cloud storage service
     * (e.g. `{ force: true }` to bypass its negative cache for a hash the
     * caller knows should now be fetchable).
     * @returns {Promise<Blob|null>} The blob, or null when known-missing.
     * @category Cloud Storage
     */
    async asyncBlobForHash (hash, options) {
        return await this.cloudStorageService().asyncBlobForHash(hash, options);
    }

}.initThisClass());
