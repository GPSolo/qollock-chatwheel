// In-game persistence test, part A (see tools/selftest/run_ingame.sh): saves the found wheel under "selftest_found",
// stores a test quad in slot 1, then leaves the game with slot 1 reset to phrase 1 in the settings file.
(() => {
    "use strict";
    const TAG = "[CW-PERSIST] ";
    const log = message => $.Msg(TAG + message);
    const safe = (fn, fallback) => { try { return fn(); } catch (error) { log("FAIL step threw " + error); return fallback; } };
    const dispatch = command => $.DispatchEvent("CitadelConCommand", command);
    const check = (name, ok, detail) => log((ok ? "PASS " : "FAIL ") + name + (detail ? " " + detail : ""));
    const at = (seconds, fn) => $.Schedule(seconds, () => safe(fn));
    const startedWaiting = Date.now();   // real time: Panorama timers run fast while the game loads
    const waitedOver = seconds => Date.now() - startedWaiting >= seconds * 1000;

    function start(api) {
        check("store ready", api.storeState() === "ready", api.storeState());
        check("the wheel was read", !!api.managed(), "managed=" + JSON.stringify(api.managed()));
        const found = globalThis.CW_CORE.serializeConfig(globalThis.CW_DATA, api.managed() || []);
        globalThis.CW_STORE.set("selftest_found", found).then(
            () => { log("found wheel stored"); afterStored(api); },
            error => { check("found wheel stored", false, String(error)); afterStored(api); });
    }

    function afterStored(api) {
        api.setQuad(0, { children: [0, 1, 2, 5], featured: 1 });
        at(3, () => {
            api.setHealEnabled(false);
            dispatch("ping_wheel_phrase_0 1");
            dispatch("host_writeconfig");
            at(3, () => { log("quitting"); dispatch("quit"); });
        });
    }

    function tick() {
        const api = globalThis.CW_API;
        const ready = api && api.storeState() === "ready" && api.managed();
        if (ready || waitedOver(150)) { if (api) at(0, () => start(api)); else { check("the mod loaded", false); log("quitting"); dispatch("quit"); } return; }
        $.Schedule(0.5, tick);
    }
    at(4, tick);
})();
