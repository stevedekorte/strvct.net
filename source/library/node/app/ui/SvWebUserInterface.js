"use strict";

/**
    @class SvWebUserInterface
    @extends SvUserInterface
    @classdesc The SvWebUserInterface class is the user interface class for the web.

*/

(class SvWebUserInterface extends SvUserInterface {

    initPrototypeSlots () {
        {
            const slot = this.newSlot("lifecycleWindowListener", null);
            slot.setSlotType("SvWindowListener");
        }
        {
            const slot = this.newSlot("lifecycleDocumentListener", null);
            slot.setSlotType("SvDocumentListener");
        }
        {
            const slot = this.newSlot("deferredInstallPrompt", null); // the browser's beforeinstallprompt event, held until the user asks to install
            slot.setSlotType("Object");
            slot.setAllowsNullValue(true);
        }
        {
            const slot = this.newSlot("noticeBarView", null); // renders the app's notices
            slot.setSlotType("SvNoticeBarView");
            slot.setAllowsNullValue(true);
        }
        {
            const slot = this.newSlot("browser", null); // the column browser showing the model (setupBrowser)
            slot.setSlotType("SvBrowserView");
            slot.setAllowsNullValue(true);
            slot.setShouldStoreSlot(false);
        }
    }

    init () {
        super.init();
        //SvWebDocument.shared().setTitle(this.app().name());
        return this;
    }

    async afterAppDidInit () {
        this.setupDocTheme();
        this.setupNoticeBar();
        this.watchForNote("onServiceWorkerMessage");
        // Seed initial connectivity: the `offline` event only fires on a
        // transition, so a cold start while already offline would otherwise
        // look online. Done here (not setup) so consumers created during the
        // setup phase are already listening.
        if (typeof SvWebBrowserWindow !== "undefined" && !SvWebBrowserWindow.shared().isOnline()) {
            this.app().onAppDidGoOffline();
        }
        this.closeLoadingViewWhenReady();
        return this;
    }

    async setup () {
        this.setupLifecycleListeners();
        await SvIconResources.shared().setupSubnodes(); // the framework's own views draw with these (checkboxes, close buttons)
        this.setupBrowser();
        return this;
    }

    /**
     * @description Shows the model in a column browser filling the page. An
     * app with more to show (overlays, its own first navigation) overrides
     * this.
     * @returns {SvWebUserInterface}
     * @category Views
     */
    setupBrowser () {
        const browser = SvBrowserView.clone();
        this.setBrowser(browser);
        browser.setNode(this.app().model());
        browser.syncFromNode();
        this.documentBodyView().addSubview(browser);
        return this;
    }

    /**
     * @description Closes the boot loading view once the app has finished
     * initializing. An app that closes it later (after its first navigation
     * renders, say) overrides this.
     * @category Views
     */
    closeLoadingViewWhenReady () {
        this.asyncCloseLoadingView();
    }

    /**
     * @description Closes the boot loading view after the next render, so
     * the first view is painted before the view is closed.
     * @returns {Promise}
     * @category Views
     */
    async asyncCloseLoadingView () {
        await SvPlatform.asyncWaitForNextRender();
        SvResourceManager.shared().updateBar();
        await SvBootLoadingView.shared().asyncClose();
    }

    /**
     * @description A web UI navigates (it has a browser/stack view), so code
     * awaiting promiseUserInterfaceReady() should issue navigation.
     * @returns {Boolean}
     * @category Navigation
     */
    providesNavigation () {
        return true;
    }

    /**
     * @description Translates browser lifecycle/connectivity events into the
     * app's environment-agnostic lifecycle calls (SvApp.onApp*). This is the
     * browser environment layer — DOM events live here, never in the model.
     * Uses the strvct event system (SvWindowListener / SvDocumentListener) so
     * beforeunload is delivered SYNCHRONOUSLY to a delegate method, which can
     * return false to drive the framework's preventDefault().
     * @category Lifecycle
     */
    setupLifecycleListeners () {
        if (this.lifecycleWindowListener()) {
            return this;
        }
        // online / offline / beforeunload — window-targeted.
        this.setLifecycleWindowListener(SvWindowListener.clone().setDelegate(this).setIsListening(true));
        // visibilitychange — document-targeted.
        this.setLifecycleDocumentListener(SvDocumentListener.clone().setDelegate(this).setIsListening(true));
        return this;
    }

    /**
     * @description online event → app lifecycle.
     * @category Lifecycle
     */
    onBrowserOnline (/*event*/) {
        this.app().onAppDidGoOnline();
    }

    /**
     * @description offline event → app lifecycle.
     * @category Lifecycle
     */
    onBrowserOffline (/*event*/) {
        this.app().onAppDidGoOffline();
    }

    /**
     * @description The text selection changed: keep it inside the tile it
     * began in (SvSelectionBoundary), so it never spans tiles or columns.
     * @category Selection
     */
    onDocumentSelectionChange (/*event*/) {
        SvSelectionBoundary.contain(document.getSelection());
    }

    /**
     * @description visibilitychange → suspend when the tab is hidden; when it
     * becomes visible again, announce onAppDidBecomeActive (environment-
     * agnostic name — models may observe it, e.g. to clear attention state,
     * without knowing about tabs or documents).
     * @category Lifecycle
     */
    onDocumentVisibilityChange (/*event*/) {
        if (typeof document === "undefined") {
            return;
        }
        if (document.visibilityState === "hidden") {
            this.app().onAppWillSuspend();
            SvNotificationCenter.shared().newNote().setSender(this).setName("onAppDidBecomeHidden").post();
        } else if (document.visibilityState === "visible") {
            SvNotificationCenter.shared().newNote().setSender(this).setName("onAppDidBecomeActive").post();
        }
    }

    /**
     * @description The view of the document's body, which the UI's top-level
     * views (the browser, the notice bar) are added to.
     * @returns {SvDomView}
     * @category Views
     */
    documentBodyView () {
        return this.mainWindow().documentBody();
    }

    /**
     * @description The browser window the UI runs in. SvPanelView asks for
     * it to open a panel, so a web UI without it could not show alerts.
     * @returns {SvWebBrowserWindow}
     * @category Views
     */
    mainWindow () {
        return SvWebBrowserWindow.shared();
    }

    // --- notices ---

    /**
     * @description Renders the app's notices (SvApp.notices()) as a bar over the page.
     * @category Notices
     */
    setupNoticeBar () {
        if (this.noticeBarView() || !this.app().notices) {
            return this;
        }
        const bar = SvNoticeBarView.clone().showNotices(this.app().notices());
        this.setNoticeBarView(bar);
        this.documentBodyView().addSubview(bar);
        return this;
    }

    // --- installed app ---

    isInstalledApp () {
        const standalone = (q) => typeof window.matchMedia === "function" && window.matchMedia(q).matches;
        return standalone("(display-mode: standalone)") || standalone("(display-mode: window-controls-overlay)") || navigator.standalone === true;
    }

    canPromptInstall () {
        return this.deferredInstallPrompt() !== null;
    }

    async promptInstall () {
        const prompt = this.deferredInstallPrompt();
        if (!prompt) {
            return false;
        }
        this.setDeferredInstallPrompt(null); // a prompt can be shown once
        prompt.prompt();
        const choice = await prompt.userChoice;
        this.postNoteNamed("onInstallAvailabilityChanged");
        return !!(choice && choice.outcome === "accepted");
    }

    /**
     * @description beforeinstallprompt: the browser can install the app.
     * Held (not shown) until the user asks, from the install guide.
     * @param {Event} event
     * @category Installed App
     */
    onBeforeInstallPrompt (event) {
        event.preventDefault();
        this.setDeferredInstallPrompt(event);
        this.postNoteNamed("onInstallAvailabilityChanged");
        return true;
    }

    onAppInstalled (/*event*/) {
        this.setDeferredInstallPrompt(null);
        this.postNoteNamed("onInstallAvailabilityChanged");
        return true;
    }

    platformName () {
        const ua = navigator.userAgent || "";
        const isIos = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
        if (isIos) {
            return /CriOS|EdgiOS|FxiOS|OPiOS/.test(ua) ? "ios-other" : "ios-safari";
        }
        if (/Android/.test(ua)) {
            return "android";
        }
        if (/Firefox\//.test(ua)) {
            return "firefox";
        }
        if (/Chrome\/|Edg\//.test(ua)) {
            return /Macintosh/.test(ua) ? "mac-chromium" : "desktop-chromium";
        }
        if (/Macintosh/.test(ua) && /Safari\//.test(ua)) {
            return "mac-safari";
        }
        return "other";
    }

    // --- device values, reload, clipboard ---

    deviceValue (key) {
        try {
            const raw = window.localStorage.getItem("sv." + key);
            return raw === null ? this.adoptedLegacyDeviceValue(key) : JSON.parse(raw);
        } catch (e) {
            return super.deviceValue(key);
        }
    }

    /**
     * @description A value stored before device values existed — under the
     * bare key, as a plain string (SvApp's clear-on-boot flag, accepted reset
     * epochs and boot stats were). Moves it to the device-value key, so it
     * survives the change (an accepted reset epoch that was forgotten would
     * drop the local data again), and returns it.
     * @param {String} key
     * @returns {*} the value, or null
     * @category Device Values
     */
    adoptedLegacyDeviceValue (key) {
        const legacy = window.localStorage.getItem(key);
        if (legacy === null) {
            return null;
        }
        let value = legacy;
        try {
            value = JSON.parse(legacy);
        } catch (e) {
            // a plain string: keep it as one
        }
        this.setDeviceValue(key, value);
        window.localStorage.removeItem(key);
        return value;
    }

    setDeviceValue (key, value) {
        try {
            window.localStorage.setItem("sv." + key, JSON.stringify(value));
        } catch (e) {
            super.setDeviceValue(key, value);
        }
        return this;
    }

    reloadApp () {
        window.location.reload();
        return this;
    }

    openUrl (url) {
        window.open(url, "_blank");
        return this;
    }

    /**
     * @description Opens the browser's file chooser. Resolves null when the
     * user cancels (the input's cancel event) or picks nothing.
     * @param {Object} [options] - { accept: "image/*" }
     * @returns {Promise<File|null>}
     * @category Files
     */
    asyncPickFile (options = {}) {
        const input = document.createElement("input");
        input.type = "file";
        input.accept = options.accept || "";
        const promise = new Promise((resolve) => {
            input.onchange = () => resolve(input.files[0] || null);
            input.oncancel = () => resolve(null);
        });
        input.click();
        return promise;
    }

    async asyncCopyText (text) {
        try {
            await navigator.clipboard.writeText(text);
            return true;
        } catch (e) {
            return false;
        }
    }

    // --- push ---

    async asyncPushSubscriptionJson (vapidPublicKey) {
        const registration = await SvServiceWorker.shared().asyncRegistration();
        if (!registration || !registration.pushManager || this.userNotificationsPermission() !== "granted") {
            return null;
        }
        const key = SvWebUserInterface.bytesFromBase64Url(vapidPublicKey);
        let subscription = await registration.pushManager.getSubscription();
        if (subscription && !SvWebUserInterface.sameBytes(subscription.options && subscription.options.applicationServerKey, key)) {
            await subscription.unsubscribe(); // made for another key: replace it
            subscription = null;
        }
        if (!subscription) {
            subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
        }
        return subscription.toJSON();
    }

    static bytesFromBase64Url (text) {
        const base64 = (text + "===".slice((text.length + 3) % 4)).replace(/-/g, "+").replace(/_/g, "/");
        return Uint8Array.from(atob(base64), c => c.charCodeAt(0));
    }

    static sameBytes (buffer, bytes) {
        if (!buffer) {
            return false;
        }
        const a = new Uint8Array(buffer);
        return a.length === bytes.length && a.every((v, i) => v === bytes[i]);
    }

    /**
     * @description A message from the service worker. A tapped notification
     * becomes onUserNotificationClicked (info: { tag, data }) for the app to act on.
     * @param {SvNotification} aNote - info: the message data
     * @category Push
     */
    onServiceWorkerMessage (aNote) {
        const message = aNote.info() || {};
        if (message.type === "svNotificationClick") {
            SvNotificationCenter.shared().newNote().setSender(this).setName("onUserNotificationClicked").setInfo({ tag: message.tag, data: message.data || {} }).post();
        }
    }

    // --- user attention / notifications ---

    /**
     * @description Renders the attention count on the OS badge, favicon, and
     * tab title (see SvAppBadge).
     * @param {number} n - 0 clears.
     * @category User Attention
     */
    setAttentionCount (n) {
        SvAppBadge.shared().setCount(n);
        return this;
    }

    /**
     * @description Shows a desktop notification. Suppressed while the
     * document is visible unless info.onlyWhenHidden === false — visibility
     * is UI state, so the decision lives here, never in the model.
     *
     * With permission granted and the framework service worker registered,
     * it is shown through the worker (registration.showNotification): the
     * only way on Android, where the page's Notification constructor throws;
     * and a notification shown there can be closed later by its tag
     * (closeUserNotifications), from this page or another of the app's.
     * Otherwise it goes through the Notification API (SvWebBrowserNotifications,
     * which queues until permission is granted).
     * @param {Object} info - { title, body, tag, data, onlyWhenHidden }
     * @category User Attention
     */
    postUserNotification (info) {
        const onlyWhenHidden = info.onlyWhenHidden !== false;
        if (onlyWhenHidden && typeof document !== "undefined" && document.visibilityState === "visible") {
            return this;
        }
        const registration = this.notificationRegistration();
        if (registration) {
            registration.showNotification(info.title || this.app().name(), this.workerNotificationOptions(info))
                .catch(error => console.warn(this.logPrefix(), "showNotification failed:", error.message));
            return this;
        }
        return this.postPageNotification(info);
    }

    /**
     * @description The service worker registration to show notifications
     * through, when there is one and permission is granted; else null.
     * @returns {ServiceWorkerRegistration|null}
     * @category User Attention
     */
    notificationRegistration () {
        if (this.userNotificationsPermission() !== "granted" || typeof SvServiceWorker === "undefined") {
            return null;
        }
        const registration = SvServiceWorker.shared().registration();
        return (registration && registration.showNotification) ? registration : null;
    }

    workerNotificationOptions (info) {
        const options = { body: info.body || "", icon: "/apple-touch-icon.png", data: info.data || {} };
        if (info.tag) {
            options.tag = info.tag; // a newer one with the same tag replaces it
            options.renotify = true; // ...and still alerts
        }
        return options;
    }

    postPageNotification (info) {
        const note = SvWebBrowserNotifications.shared().newNote();
        note.setTitle(info.title || this.app().name());
        if (info.body) {
            note.setBody(info.body);
        }
        note.setIcon("/apple-touch-icon.png");
        note.onClick = () => {
            try {
                window.focus();
            } catch (e) {
                // focus is best-effort (browsers may deny it outside a gesture)
            }
        };
        note.tryToPost();
        return this;
    }

    /**
     * @description Closes the notifications showing under a tag (shown
     * through the service worker) — a "your turn" once the turn has moved on,
     * or once the player is back.
     * @param {String} tag
     * @returns {SvWebUserInterface}
     * @category User Attention
     */
    closeUserNotifications (tag) {
        const registration = this.notificationRegistration();
        if (registration && registration.getNotifications) {
            registration.getNotifications({ tag: tag })
                .then(notes => notes.forEach(n => n.close()))
                .catch(() => {});
        }
        return this;
    }

    /**
     * @description Current Notification API permission state.
     * @returns {string} "granted" | "denied" | "default" | "unsupported"
     * @category User Attention
     */
    userNotificationsPermission () {
        return (typeof Notification !== "undefined") ? Notification.permission : "unsupported";
    }

    /**
     * @description Handles the onRequestUserNotificationsPermission note —
     * posted (synchronously) from a model action so the user-gesture context
     * reaches the browser permission prompt.
     * @category User Attention
     */
    onRequestUserNotificationsPermission (/*aNote*/) {
        SvWebBrowserNotifications.shared().requestPermission().then(() => {
            SvNotificationCenter.shared().newNote().setSender(this).setName("onUserNotificationsPermissionChanged").setInfo({ permission: this.userNotificationsPermission() }).post();
        });
        return this;
    }

    /**
     * @description beforeunload → terminate. Returning false makes the event
     * system call preventDefault(), which triggers the browser's
     * unsaved-changes prompt. Synchronous, so the app's cleanup runs in time.
     * @param {Event} event
     * @returns {Boolean} false to block unload (warn), true to allow.
     * @category Lifecycle
     */
    onDocumentBeforeUnload (event) {
        const block = this.app().onAppWillTerminate() === true;
        if (block && event) {
            event.returnValue = ""; // some browsers key the prompt off returnValue
        }
        return !block; // false → framework preventDefault()
    }

    /**
     * @description Presents a user-facing alert in a panel. Overrides the
     * base (which only logs). The presenting view reference (SvPanelView)
     * lives here in the UI layer, never in the model that posted the alert.
     * @param {Object} info - { name, title, message, level }. `name` is a
     * machine id (not shown); `level` is "info" | "warning" | "error".
     * @category User Alerts
     */
    presentUserAlert (info) {
        super.presentUserAlert(info); // log for the console record too
        const title = info.title || (info.level === "error" ? "Error" : "Notice");
        const message = info.message || "";
        const panel = SvPanelView.clone().setTitle(title);
        if (message.length > 0) {
            panel.setSubtitle(message);
        }
        panel.addOption("OK").asyncOpen().catch((e) => {
            console.warn("SvWebUserInterface.presentUserAlert: panel error:", e && e.message);
        });
        return this;
    }


    /**
     * @description The CSS that wears a token set: one :root block, so the
     * custom properties inherit to every element — views and model-authored
     * chat markup alike — and a closer element can still override one.
     * @param {Object} tokenDict - { "--sv-text": "#111", … }
     * @param {String} colorScheme - "light" or "dark"
     * @returns {String}
     * @category Theme
     */
    static cssTextForThemeTokens (tokenDict, colorScheme) {
        const lines = Object.keys(tokenDict).map(name => "    " + name + ": " + tokenDict[name] + ";");
        lines.unshift("    color-scheme: " + (colorScheme === "dark" ? "dark" : "light") + ";");
        return ":root {\n" + lines.join("\n") + "\n}\n";
    }

    /**
     * @description Publishes a theme's tokens at the document root, replacing
     * whatever theme was worn before. A write only — no measurement — so it is
     * safe on the navigation path.
     * @param {Object} tokenDict
     * @param {String} colorScheme
     * @returns {SvWebUserInterface}
     * @category Theme
     */
    publishThemeTokens (tokenDict, colorScheme) {
        const css = this.thisClass().cssTextForThemeTokens(tokenDict, colorScheme);
        SvWebDocument.shared().setStyleSheetStringForId("sv-theme-tokens", css);
        // a theme may name a deferred family (not loaded at boot): load it
        // now; text re-renders in it when it arrives
        SvFontResources.shared().asyncLoadFamiliesNamedIn(tokenDict).catch(error => {
            console.warn(this.logPrefix() + " theme font load failed: " + (error.message || error));
        });
        return this;
    }

    /**
     * @description Sets up the document theme
     * @category UI
     */
    setupDocTheme () {
        const doc = SvDocumentBody.shared();
        // Token-indirected: these write INLINE styles on <body>, which beat
        // every stylesheet rule — expressing them as var() lets a theme
        // restyle the document while the fallbacks preserve the default look.
        // (The old literal #f4f4ec inline color leaked into themed borders as
        // currentColor; the literal #191919 background made theme backgrounds
        // impossible to apply.)
        doc.setColor("var(--sv-text)");
        this.setupNormalDocTheme();
    }

    /**
     * @description Sets up the normal document theme
     * @category UI
     */
    setupNormalDocTheme () {
        const doc = SvDocumentBody.shared();
        doc.setBackgroundColor("var(--sv-surface)");
        doc.setFontFamily("var(--sv-font)");

        //doc.setFontFamily("EB Garamond");
        //doc.setFontFamily("IMFellEnglish");
        //doc.setFontFamily("Lusitana");
        //doc.setFontFamily("BarlowCondensed");
        //doc.setFontWeight("medium");

        doc.setFontSize("20px"); // app's authoritative base font size (sets inline style on <body>)
        //doc.setLineHeight(1.3);
    }

}.initThisClass());
