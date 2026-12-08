// In-game probe: which step makes the game reset the four-option slots to phrase 1? Heal is off while probing,
// then switched on to check that the mod restores slot 1. Never uses hero_testing (it ended the game once).
(() => {
    "use strict";
    const TAG = "[CW-RESET] ";
    const log = message => $.Msg(TAG + message);
    const safe = (fn, fallback) => { try { return fn(); } catch (error) { log("FAIL step threw " + error); return fallback; } };
    const dispatch = command => $.DispatchEvent("CitadelConCommand", command);
    const check = (name, ok, detail) => log((ok ? "PASS " : "FAIL ") + name + (detail ? " " + detail : ""));
    const root = () => { let node = $.GetContextPanel(); for (let up = safe(() => node.GetParent(), null); up; up = safe(() => node.GetParent(), null)) node = up; return node; };
    const QUAD = { children: [0, 1, 2, 5], featured: 1 };
    let found = null;
    const startedWaiting = Date.now();   // real time: Panorama timers run fast while the game loads
    const waitedOver = seconds => Date.now() - startedWaiting >= seconds * 1000;

    function sequence(steps) {
        let i = 0;
        const next = () => {
            if (i >= steps.length) return;
            const wait = safe(() => steps[i++](), 1);
            $.Schedule(typeof wait === "number" ? wait : 1, next);
        };
        next();
    }

    const describe = api => { const s = api.slots[0]; return s ? s.kind + ":" + s.id : "none"; };
    const scan = (api, label) => api.scanWheel(ok => log(label + ": " + (ok ? describe(api) : "wheel read failed")));
    const restore = api => found.forEach((item, slot) => {
        if (item.kind === "quad") api.setQuad(slot, item.quad);
        else if (item.kind === "single") api.setSingle(slot, item.id);
    });

    function run(api) {
        check("store ready", api.storeState() === "ready", api.storeState());
        found = (api.managed() || api.slots.map(s => s.kind === "quad" ? { kind: "quad", quad: s.quad } : s.kind === "single" ? { kind: "single", id: s.id } : { kind: "keep" }))
            .map(m => JSON.parse(JSON.stringify(m)));
        log("found: " + JSON.stringify(found));
        sequence([
            () => { api.setHealEnabled(false); api.setQuad(0, QUAD); return 3; },
            () => { scan(api, "before"); return 2; },
            () => {
                $.DispatchEvent("CitadelToggleEscapeMenu");
                return 1.5;
            },
            () => {
                const menu = root().FindChildTraverse("EscapeMenu");
                const button = menu && menu.FindChildTraverse("settings");
                check("the native Settings button exists", !!button);
                if (button) $.DispatchEvent("Activated", button, "mouse");
                return 4;
            },
            () => { $.DispatchEvent("CitadelToggleEscapeMenu"); return 1.5; },
            () => { scan(api, "after native settings"); return 3; },
            () => { dispatch("map dl_midtown"); return 45; },
            () => { scan(api, "after entering dl_midtown"); return 3; },
            () => { dispatch("map dl_hideout"); return 45; },
            () => { scan(api, "after returning to the hideout"); return 3; },
            () => { api.setHealEnabled(true); log("heal wrote " + api.healNow() + " slot(s)"); return 2; },
            () => api.scanWheel(ok => { check("heal restores slot 1", ok && api.slots[0].kind === "quad" && api.slots[0].id === globalThis.CW_CORE.encodeQuad(globalThis.CW_DATA, QUAD), JSON.stringify(api.slots[0])); }) || 2,
            () => { restore(api); return 3; },
            () => { log("quitting"); dispatch("quit"); },
        ]);
    }

    function tick() {
        const api = globalThis.CW_API;
        if (!api) { if (!waitedOver(150)) { $.Schedule(0.5, tick); } else { check("the mod loaded", false); log("quitting"); dispatch("quit"); } return; }
        const ready = api.storeState() === "ready" && !api.isScanning() && api.slots.some(s => s.kind !== "unknown");
        if (ready || waitedOver(150)) { safe(() => run(api)); return; }
        $.Schedule(0.5, tick);
    }
    $.Schedule(4, tick);
})();
