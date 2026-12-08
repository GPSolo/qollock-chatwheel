// In-game self test, included only by `tools/build_mod.sh --selftest`. It drives the settings page by script, checks
// that what is written to the wheel is read back, dumps the layout rectangles of the overlay (the engine's `screenshot`
// command is not reachable from script) and logs PASS/FAIL lines with the prefix [CW-SELFTEST]. It changes slot 1 (index 0) and puts it back to phrase 1 ("Going In").
(() => {
    "use strict";
    const TAG = "[CW-SELFTEST] ";
    const log = message => $.Msg(TAG + message);
    const safe = (fn, fallback) => { try { return fn(); } catch (_) { return fallback; } };
    const dispatch = command => $.DispatchEvent("CitadelConCommand", command);
    const root = () => { let node = $.GetContextPanel(); for (let up = safe(() => node.GetParent(), null); up; up = safe(() => node.GetParent(), null)) node = up; return node; };
    const box = panel => panel ? ["actuallayoutx", "actuallayouty", "actuallayoutwidth", "actuallayoutheight"].map(k => safe(() => Math.round(panel[k]), "?")).join(",") : "missing";
    const check = (name, ok, detail) => log((ok ? "PASS " : "FAIL ") + name + (detail ? " " + detail : ""));
    const at = (seconds, fn) => $.Schedule(seconds, () => safe(fn));
    const loadedAt = Date.now();
    let tabTries = 0;
    let started = false;

    // Overlay geometry: nothing may spill out of its parent, and the sector chips may not overlap.
    function checkGeometry(name, api) {
        const r = api.rects();
        const laidOut = r.overlay && r.overlay[2] > 0 && r.modal && r.modal[2] > 0;
        check(name + ": overlay is laid out", !!laidOut, JSON.stringify(r.overlay));
        if (!laidOut) return;
        const inside = (rect, parent) => rect && rect[0] >= -1 && rect[1] >= -1 && rect[0] + rect[2] <= parent[2] + 1 && rect[1] + rect[3] <= parent[3] + 1;
        check(name + ": modal fits the overlay", r.modal[2] <= r.overlay[2] + 1 && r.modal[3] <= r.overlay[3] + 1, JSON.stringify([r.modal, r.overlay]));
        check(name + ": right panel fits the modal", r.right[0] + r.right[2] <= r.modal[2] + 1, JSON.stringify([r.right, r.modal]));
        check(name + ": every chip is inside the preview", r.chips.every(c => inside(c, r.preview)), JSON.stringify(r.chips));
        let overlap = false;
        for (let i = 0; i < r.chips.length; i++) for (let j = i + 1; j < r.chips.length; j++) {
            const a = r.chips[i], b = r.chips[j];
            if (a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3]) overlap = true;
        }
        check(name + ": chips do not overlap", !overlap);
        check(name + ": fields fit the right panel", r.fieldChildren.length >= 3 && r.fieldChildren.every(c => c && c[0] + c[2] <= r.right[2] + 1), JSON.stringify(r.fieldChildren));
        check(name + ": status is below the fields", r.status[1] >= r.fields[1] + r.fields[3] - 1, JSON.stringify([r.fields, r.status]));
    }

    function run() {
        const api = globalThis.CW_API;
        if (api.isScanning()) { at(0.5, run); return; }
        waitStore(api);
    }

    // Wait (real time: Panorama timers run fast while the game loads) up to 150 s for the wheel to be readable, which
    // it is only once the game is in the hideout, and for the storage page (20 s after that), then start the test.
    const startedWaiting = Date.now();
    let wheelSince = 0;
    function waitStore(api) {
        const known = api.slots.some(s => s.kind !== "unknown");
        if (known && !wheelSince) wheelSince = Date.now();
        const storeWait = wheelSince && Date.now() - wheelSince < 20000 && api.storeState() !== "ready";
        if ((!known && Date.now() - startedWaiting < 150000) || storeWait) { at(0.5, () => waitStore(api)); return; }
        check("store ready", api.storeState() === "ready", api.storeState());
        api.scanWheel(ok => { check("wheel read at start", ok); body(api); });
    }

    // Steps run one after another; a step may return a number of seconds to wait afterwards (default 1).
    function sequence(steps) {
        let i = 0;
        const next = () => {
            if (i >= steps.length) return;
            const wait = safe(() => steps[i++](), 1);
            $.Schedule(typeof wait === "number" ? wait : 1, next);
        };
        next();
    }
    let before = null;
    const TEST_QUAD = { children: [0, 1, 2, 5], featured: 1 };
    const copy = quad => ({ children: quad.children.slice(), featured: quad.featured });
    const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
    const phraseAt = position => globalThis.CW_DATA.pool[position].id;
    // choose `position` in dropdown `index` of the overlay (0..3 = options, 4 = which option the sector shows), as a click would
    const pick = (index, position) => { const dropdown = globalThis.CW_API.ui.dropdowns[index].dropdown; safe(() => dropdown.SetSelected(dropdown.id + "_v" + position)); };
    const quadId = quad => globalThis.CW_CORE.encodeQuad(globalThis.CW_DATA, quad);
    const activate = panel => $.DispatchEvent("Activated", panel, "mouse");

    function body(api) {
        const win = root().FindChildTraverse("SettingsWindow");
        const qollock = !!(win && root().FindChildTraverse("CWCustomizeButton"));
        const found = api.slots.map(s => ({ kind: s.kind, id: s.id, quad: s.quad }));
        // put a slot back as found: a single phrase or one of this mod's four-option sectors (anything else is left alone)
        const restore = slot => { const f = found[slot]; if (f.kind === "single") api.setSingle(slot, f.id); else if (f.kind === "quad") api.setQuad(slot, f.quad); };
        log("start: slots=" + found.map(s => s.kind + (s.id !== undefined ? ":" + s.id : "")).join(" "));
        check("the wheel was read at start", api.slots.every(s => s.kind !== "unknown"), JSON.stringify(found));
        const readBack = (label, test) => api.scanWheel(ok => check(label, ok && test(api.slots), JSON.stringify(api.slots.slice(0, 2))));
        const quadRead = (s, q) => s.kind === "quad" && s.id === quadId(q) && s.quad.featured === q.featured;
        let slot1 = null;
        sequence([
            () => {
                $.DispatchEvent("CitadelToggleEscapeMenu");
                if (qollock) win.AddClass("Visible");
                return 1.5;
            },
            () => {
                if (qollock) {
                    for (const id of ["CWChatwheelSection", "CWCustomizeButton", "CWContextualToggle"]) log("section " + id + " box=" + box(root().FindChildTraverse(id)));
                    activate(root().FindChildTraverse("CWCustomizeButton"));
                } else {
                    const button = root().FindChildTraverse("CWEscapeButton");
                    if (button) activate(button); else check("the Esc menu button exists", false);
                }
                check("the settings entry opens the overlay", !!root().FindChildTraverse("CWChatwheelOverlay"));
                return 1.5;
            },
            () => checkGeometry("slot 1 as read", api),
            // slot 1 (index 0): write a quad, read it back through the wheel
            () => { api.setQuad(0, TEST_QUAD); readBack("quad written then read back", s => quadRead(s[0], TEST_QUAD)); return 1.5; },
            // the sector shows the chosen title (drawn by script)
            () => { dispatch("+chatwheel"); return 1; },
            () => {
                const container = root().FindChildTraverse("RadialContentContainer");
                const heads = [];
                if (container) for (let i = 0; i < container.GetChildCount(); i++) { const c = container.GetChild(i); if (c && c.BHasClass("radialDepth0")) heads.push(c); }
                const label = heads[0] && heads[0].FindChildTraverse("PingDescription");
                const expected = $.Localize(globalThis.CW_DATA.pool[TEST_QUAD.children[TEST_QUAD.featured]].label);
                check("the sector shows the chosen title", !!label && label.text === expected, JSON.stringify({ text: label ? label.text : null, expected }));
                dispatch("-chatwheel");
                return 1;
            },
            () => {
                const store = globalThis.CW_STORE;
                store.get("config").then(text => {
                    const model = globalThis.CW_CORE.parseConfig(globalThis.CW_DATA, text);
                    const s = model && model[0];
                    check("store holds slot 1", !!s && s.kind === "quad" && same(s.quad, TEST_QUAD), JSON.stringify(s));
                }, error => check("store holds slot 1", false, String(error)));
                return 1;
            },
            // a reset written behind the mod's back is undone by the next read
            () => {
                dispatch("ping_wheel_phrase_0 1");
                api.scanWheel(ok => check("a reset is undone on the next read", ok && quadRead(api.slots[0], TEST_QUAD), JSON.stringify(api.slots[0])));
                return 2;
            },
            () => { api.scanWheel(ok => check("a second read finds the quad on the wheel", ok && quadRead(api.slots[0], TEST_QUAD), JSON.stringify(api.slots[0]))); return 1.5; },
            () => { api.selectSlot(0); return 1.0; },
            () => checkGeometry("slot 1 as a quad", api),
            () => { api.selectSlot(4); return 1.0; },
            () => checkGeometry("contextual slot", api),
            // clicks on the real controls: chip, mode buttons, dropdowns (slot 2, index 1, currently a single phrase)
            () => { api.setSingle(1, 2); api.selectSlot(0); return 0.7; },   // start from a single phrase ("Help"), whatever slot 2 held
            () => { activate(api.ui.chips[1].button); check("clicking a chip selects its slot", api.ui.slot === 1, "slot=" + api.ui.slot); return 0.5; },
            () => { activate(api.ui.modeButtons.quad); return 0.7; },
            () => {
                const model = api.slots[1];
                check("Four options turns slot 2 into a quad", model.kind === "quad", JSON.stringify(model));
                slot1 = copy(model.quad);
                readBack("slot 2 quad read back", s => s[1].kind === "quad" && quadRead(s[1], slot1));
                return 1.5;
            },
            () => { checkGeometry("slot 2 as a quad", api); before = copy(api.slots[1].quad); pick(3, 10); return 0.8; },
            () => {
                const expected = [...before.children.slice(0, 3), 10].sort((x, y) => x - y);
                check("choosing option 4 keeps the options in pool order and the shown phrase", same(api.slots[1].quad, { children: expected, featured: expected.indexOf(before.children[before.featured]) }), JSON.stringify({ before, now: api.slots[1].quad }));
                before = copy(api.slots[1].quad);
                pick(0, before.children[1]);   // option 1 := a phrase that is already option 2: nothing changes
                return 0.8;
            },
            () => {
                check("an option cannot repeat another option", same(api.slots[1].quad, before), JSON.stringify({ before, now: api.slots[1].quad }));
                pick(4, 3);                    // the sector shows option 4
                return 0.8;
            },
            () => {
                check("the sector can show another option", same(api.slots[1].quad, { children: before.children, featured: 3 }), JSON.stringify(api.slots[1].quad));
                before = copy(api.slots[1].quad);
                pick(0, 5);                    // option 1 := phrase 5 (the sector keeps showing option 4's phrase)
                return 0.8;
            },
            () => {
                const expected = [...before.children.slice(1), 5].sort((x, y) => x - y);
                check("replacing another option keeps the shown phrase", same(api.slots[1].quad, { children: expected, featured: expected.indexOf(before.children[3]) }), JSON.stringify({ before, now: api.slots[1].quad }));
                before = copy(api.slots[1].quad);
                pick(before.featured, 11);     // replace the option the sector shows: the sector shows the new phrase
                return 0.8;
            },
            () => {
                const expected = before.children.map((c, i) => i === before.featured ? 11 : c).sort((x, y) => x - y);
                check("replacing the shown option shows the new phrase", same(api.slots[1].quad, { children: expected, featured: expected.indexOf(11) }), JSON.stringify({ before, now: api.slots[1].quad }));
                slot1 = copy(api.slots[1].quad);
                readBack("slot 2 read back after the edits", s => quadRead(s[1], slot1));
                return 1.5;
            },
            () => { activate(api.ui.modeButtons.single); return 0.8; },
            () => {
                check("Single phrase turns slot 2 back into the phrase the sector showed", api.slots[1].kind === "single" && api.slots[1].id === phraseAt(11), JSON.stringify(api.slots[1]));
                return 0.5;
            },
            // put both slots back as they were found (this updates the store), then save the config and quit cleanly
            () => {
                restore(1); restore(0);
                readBack("slots restored", s => s[0].id === found[0].id && s[1].id === found[1].id);
                return 1.5;
            },
            () => {
                api.closeOverlay();
                if (qollock) win.RemoveClass("Visible");
                $.DispatchEvent("CitadelToggleEscapeMenu");
                log("done");
                return 1;
            },
            // saving: a change must reach the settings file without a clean exit (the page saves 1.5 s after a change)
            () => { api.setQuad(0, TEST_QUAD); log("SAVE-TEST changed slot 1 to " + quadId(TEST_QUAD)); return 5; },
            () => { log("SAVE-CHECK-A"); return 6; },
            () => { restore(0); log("SAVE-TEST put slot 1 back to " + found[0].id); return 5; },
            () => { log("SAVE-CHECK-B"); return 6; },
            () => { log("quitting"); dispatch("quit"); },
        ]);
    }

    function tick() {
        const api = globalThis.CW_API;
        const win = safe(() => root().FindChildTraverse("SettingsWindow"), null);
        if (!started && api) {
            if (root().FindChildTraverse("CWCustomizeButton") && win) { started = true; at(4.0, run); return; }
            if (!win && root().FindChildTraverse("CWEscapeButton")) { started = true; at(4.0, run); return; }
            if (win && tabTries < 8 && Date.now() - loadedAt > 4000 + tabTries * 2500) {
                tabTries++;
                const tab = safe(() => win.FindChildTraverse("TabButton_HUD"), null);
                log("selecting the HUD tab, try " + tabTries + (tab ? "" : " (tab missing)"));
                if (tab) $.DispatchEvent("Activated", tab, "mouse");
            }
        }
        $.Schedule(0.5, tick);
    }
    tick();
})();
