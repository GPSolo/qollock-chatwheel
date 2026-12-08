// In-game persistence test, part B: after a restart with slot 1 reset, the mod must have restored it from the store.
(() => {
    "use strict";
    const TAG = "[CW-PERSIST] ";
    const log = message => $.Msg(TAG + message);
    const safe = (fn, fallback) => { try { return fn(); } catch (error) { log("FAIL step threw " + error); return fallback; } };
    const dispatch = command => $.DispatchEvent("CitadelConCommand", command);
    const check = (name, ok, detail) => log((ok ? "PASS " : "FAIL ") + name + (detail ? " " + detail : ""));
    const at = (seconds, fn) => $.Schedule(seconds, () => safe(fn));
    const QUAD = { children: [0, 1, 2, 5], featured: 1 };
    const startedWaiting = Date.now();   // real time: Panorama timers run fast while the game loads
    const waitedOver = seconds => Date.now() - startedWaiting >= seconds * 1000;

    const finish = () => { log("quitting"); dispatch("quit"); };

    function verify(api) {
        const CORE = globalThis.CW_CORE, DATA = globalThis.CW_DATA;
        check("store ready", api.storeState() === "ready", api.storeState());
        const s = api.slots[0];
        check("restored from the store after a reset at the last exit", !!s && s.kind === "quad" && s.id === CORE.encodeQuad(DATA, QUAD) && s.quad.featured === 1, JSON.stringify(s));
        globalThis.CW_STORE.get("selftest_found").then(text => {
            const model = CORE.parseConfig(DATA, text);
            if (!model) { check("the found wheel was stored", false, String(text)); finish(); return; }
            model.forEach((item, slot) => {
                if (item.kind === "quad") api.setQuad(slot, item.quad);
                else if (item.kind === "single") api.setSingle(slot, item.id);
            });
            at(2, () => { dispatch("host_writeconfig"); at(2, finish); });
        }, error => { check("the found wheel was stored", false, String(error)); finish(); });
    }

    function tick() {
        const api = globalThis.CW_API;
        if (!api) { if (!waitedOver(150)) { $.Schedule(0.5, tick); } else { check("the mod loaded", false); finish(); } return; }
        const ready = api.storeState() === "ready" && !api.isScanning() && api.slots.some(s => s.kind !== "unknown");
        if (ready || waitedOver(150)) { at(5, () => verify(api)); return; }
        $.Schedule(0.5, tick);
    }
    at(4, tick);
})();
