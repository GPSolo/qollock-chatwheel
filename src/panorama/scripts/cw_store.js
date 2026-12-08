// Key/value storage for the chatwheel config, kept outside the game so a reset of the game's settings cannot lose it.
//
// A hidden CitadelHTMLPanel loads the storage page (docs/store.html, served by GitHub Pages) and talks to it through
// the URL fragment (script -> page) and the page title (page -> script). The page keeps the values in its browser
// local storage.
//
// Storage through a hidden browser panel and a page's local storage follows the technique of QOLLOCK by Predi_i,
// Hanturaya and BubbleGumXD (Apache-2.0); this implementation is written separately.
//
// API (globalThis.CW_STORE): start(), state() -> "loading" | "ready" | "unavailable", onReady(fn) (runs at every
// change to "ready"), onState(fn), get(key) / set(key, value) -> Promise (value: string or null).
(() => {
    "use strict";
    const TAG = "[Chatwheel] store ";
    const URL = globalThis.CW_DATA.storeUrl;
    const PANEL_ID = "CWStoreBridge";
    const READY_TIMEOUT = 15;
    const REQUEST_TIMEOUT = 5;
    const RETRY_DELAY = 60;
    const MAX_ATTEMPTS = 5;

    const log = message => $.Msg(TAG + message);
    const safe = (fn, fallback) => { try { return fn(); } catch (_) { return fallback; } };
    const rootPanel = () => {
        let node = $.GetContextPanel();
        for (let up = safe(() => node.GetParent(), null); up; up = safe(() => node.GetParent(), null)) node = up;
        return node;
    };

    // Panorama timers run fast while the game is loading, so every wait is measured in real time too.
    function after(seconds, fn) {
        const due = Date.now() + seconds * 1000;
        const check = () => { if (Date.now() >= due) fn(); else $.Schedule(Math.min(1, (due - Date.now()) / 1000), check); };
        $.Schedule(seconds, check);
    }

    let state = "loading";
    let panel = null;
    let attempts = 0;
    let generation = 0;          // bumps at every start(): stale timers do nothing
    let nextId = 0;
    let active = null;
    let queue = [];
    const readyListeners = [];
    const stateListeners = [];

    function setState(next) {
        if (state === next) return;
        state = next;
        log(next);
        for (const fn of stateListeners.slice()) safe(fn);
        if (next === "ready") for (const fn of readyListeners.slice()) safe(fn);
        else failAll(new Error("store unavailable"));
    }

    function failAll(error) {
        const pending = active ? [active, ...queue] : queue;
        active = null;
        queue = [];
        for (const request of pending) { request.done = true; request.reject(error); }
    }

    function finish(request, error, value) {
        if (request.done) return;
        request.done = true;
        if (active === request) active = null;
        if (error) request.reject(error); else request.resolve(value);
        pump();
    }

    function pump() {
        if (state !== "ready" || active || queue.length === 0 || !panel) return;
        const request = queue.shift();
        active = request;
        after(REQUEST_TIMEOUT, () => finish(request, new Error("store request timed out"), null));
        const message = { id: request.id, op: request.op, key: request.key, value: request.value };
        try { panel.SetURL(URL + "#" + encodeURIComponent(JSON.stringify(message))); } catch (error) { finish(request, error, null); }
    }

    function retryLater(myGeneration) {
        if (attempts >= MAX_ATTEMPTS) return;
        after(RETRY_DELAY, () => { if (myGeneration === generation && state !== "ready") start(); });
    }

    function onTitle(...args) {
        const title = args.find(arg => typeof arg === "string" && arg.indexOf("CW_") === 0);
        if (!title) return;
        if (title === "CW_READY") {
            setState("ready");
            pump();
        } else if (title.indexOf("CW_ERR:") === 0) {
            log("page error: " + title.slice(7));
            setState("unavailable");
            retryLater(generation);
        } else if (title.indexOf("CW_RES:") === 0) {
            const reply = safe(() => JSON.parse(title.slice(7)), null);
            if (!reply || !active || reply.id !== active.id) return;   // the page may deliver a title twice
            if (reply.ok) finish(active, null, reply.value === undefined ? null : reply.value);
            else finish(active, new Error(String(reply.value)), null);
        }
    }

    function start() {
        const mine = ++generation;
        attempts++;
        const root = rootPanel();
        const old = safe(() => root.FindChild(PANEL_ID), null);
        if (old) safe(() => old.DeleteAsync(0));
        if (state === "ready") setState("loading");
        panel = $.CreatePanel("CitadelHTMLPanel", root, PANEL_ID);
        for (const [key, value] of Object.entries({ width: "2px", height: "2px", opacity: "0.01", visibility: "visible" })) safe(() => { panel.style[key] = value; });
        safe(() => { panel.hittest = false; });
        $.RegisterEventHandler("HTMLTitle", panel, onTitle);
        log("loading " + URL + " (attempt " + attempts + ")");
        panel.SetURL(URL);
        after(READY_TIMEOUT, () => {
            if (mine !== generation || state === "ready") return;
            log("not ready after " + READY_TIMEOUT + " s");
            setState("unavailable");
            retryLater(mine);
        });
    }

    function request(op, key, value) {
        if (state !== "ready") return Promise.reject(new Error("store unavailable"));
        return new Promise((resolve, reject) => {
            queue.push({ id: "r" + (++nextId), op, key, value, resolve, reject, done: false });
            pump();
        });
    }

    globalThis.CW_STORE = {
        start,
        state: () => state,
        onReady: fn => { readyListeners.push(fn); if (state === "ready") safe(fn); },
        onState: fn => { stateListeners.push(fn); },
        get: key => request("get", key),
        set: (key, value) => request("set", key, value),
    };
})();
