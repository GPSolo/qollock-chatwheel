// Chatwheel customization, in QOLLOCK's settings window or (without QOLLOCK) from a button in the game's Esc menu.
//
// Runs in the context of the native comms wheel layout (this mod overrides citadel_ui_radial_commswheel.xml and adds
// nothing else to it). From there it
//   - reads what the wheel shows (the 8 sectors and their sub-options) from RadialContentContainer,
//   - adds a "Chatwheel" section to QOLLOCK's HUD tab, or a Chatwheel button to the Esc menu,
//   - opens a Customize overlay that writes ping_wheel_phrase_<slot> through the console,
//   - keeps the wanted wheel in the storage page (cw_store.js) and writes it back whenever the game resets the
//     slots (at start, after a map change, or when the native settings page rebuilds), and
//   - draws the sector titles over the generated parents (the game only knows the first child's title).
// Panorama cannot read convars, so the current assignment comes from the wheel itself (see docs/EVIDENCE.md).
(() => {
    "use strict";
    const TAG = "[Chatwheel] ";
    const DATA = globalThis.CW_DATA;
    const CORE = globalThis.CW_CORE;
    const SLOTS = CORE.SLOT_COUNT;
    const POLL = 0.5;
    const SECTION_ID = "CWChatwheelSection";
    const OVERLAY_ID = "CWChatwheelOverlay";
    const ACCENT = "#6fe0a0";

    const log = message => $.Msg(TAG + message);
    const safe = (fn, fallback) => { try { return fn(); } catch (_) { return fallback; } };
    const has = (panel, cls) => safe(() => panel.BHasClass(cls), false) === true;
    const localize = token => String(safe(() => $.Localize(token), token));
    const dispatch = command => $.DispatchEvent("CitadelConCommand", command);
    let warnedStyle = false;
    const style = (panel, props) => {
        for (const key of Object.keys(props)) {
            try { panel.style[key] = props[key]; } catch (_) {
                if (!warnedStyle) { warnedStyle = true; log("style property rejected: " + key); }
            }
        }
        return panel;
    };
    const make = (type, parent, id, classes, props) => {
        const panel = $.CreatePanel(type, parent, id || "");
        for (const cls of classes || []) panel.AddClass(cls);
        if (props) style(panel, props);
        return panel;
    };
    const rootPanel = () => {
        let node = $.GetContextPanel();
        for (let up = safe(() => node.GetParent(), null); up; up = safe(() => node.GetParent(), null)) node = up;
        return node;
    };
    const settingsWindow = () => safe(() => rootPanel().FindChildTraverse("SettingsWindow"), null);
    const escapeMenu = () => safe(() => rootPanel().FindChildTraverse("EscapeMenu"), null);
    const qollockPresent = () => !!settingsWindow();
    const wheelOpen = () => safe(() => $.GetContextPanel().hittest, false) === true;

    // ---- phrase labels ------------------------------------------------------------------------------------------
    let labelIndex = null;
    const index = () => labelIndex || (labelIndex = CORE.buildIndex(DATA, localize));
    const poolLabel = position => localize(DATA.pool[position].label);
    const phraseById = new Map(DATA.phrases.map(phrase => [phrase.id, phrase]));
    const phraseText = phrase => {
        const text = localize(phrase.label);
        const same = index().phraseByLabel.get(text);
        return same && same.length > 1 ? text + " (" + phrase.name + ")" : text;
    };

    // ---- what the wheel holds -----------------------------------------------------------------------------------
    // slots[i] is a classification from CORE.classifySlot, or the phrase this mod last wrote to the slot.
    const slots = Array.from({ length: SLOTS }, () => ({ kind: "unknown", label: "" }));
    let wheelRead = false;
    let lastWheelSignature = "";
    let scanning = false;
    const listeners = [];
    const changed = () => { for (const fn of listeners) safe(fn); };

    // ---- the wanted wheel ---------------------------------------------------------------------------------------
    // managed[i] is what the player wants in slot i: { kind: "quad", quad } | { kind: "single", id } | { kind: "keep" },
    // or null until it is known. It is kept in the storage page and written back to the game when the game resets it.
    let managed = null;
    let dirty = false;            // managed has changes the storage page does not have yet
    let healEnabled = true;
    let seedOnRead = false;       // take managed from the first wheel read (the store had nothing)
    let persistToken = 0;

    // An ambiguous single (several phrases share its text) is not managed: its real id is unknown.
    const modelOf = model => {
        if (model.kind === "quad") return { kind: "quad", quad: { children: model.quad.children.slice(), featured: model.quad.featured } };
        if (model.kind === "single" && !model.ambiguous) return { kind: "single", id: model.id };
        return { kind: "keep" };
    };
    const idOf = model => model.kind === "quad" ? CORE.encodeQuad(DATA, model.quad) : model.id;
    const sameModel = (a, b) => JSON.stringify(a) === JSON.stringify(b);

    function wheelEntries() {
        const container = safe(() => $.GetContextPanel().FindChildTraverse("RadialContentContainer"), null);
        if (!container) return null;
        const entries = [];
        const count = safe(() => container.GetChildCount(), 0);
        for (let i = 0; i < count && i < 80; i++) {
            const child = container.GetChild(i);
            const depth = has(child, "radialDepth1") ? 1 : has(child, "radialDepth0") ? 0 : -1;
            if (depth < 0) continue;
            const label = safe(() => child.FindChildTraverse("PingDescription"), null);
            entries.push({ depth, label: label ? String(safe(() => label.text, "")) : "" });
        }
        return entries;
    }

    // True when the wheel's content was read and differs from what was read before.
    function readWheel() {
        const entries = wheelEntries();
        if (!entries) return false;
        const groups = CORE.groupWheelEntries(entries);
        if (!groups || groups.every(group => group.label === "" && group.children.length === 0)) return false;
        const signature = JSON.stringify(groups);
        if (signature === lastWheelSignature) return true;
        lastWheelSignature = signature;
        groups.forEach((group, slot) => { slots[slot] = CORE.classifySlot(DATA, index(), group, slot); });
        wheelRead = true;
        log("wheel read: " + slots.map((s, i) => i + "=" + s.kind + (s.id !== undefined ? ":" + s.id : "")).join(" "));
        if (managed) heal(false);
        if (seedOnRead || (!managed && CW_STORE.state() === "unavailable")) {
            managed = slots.map(modelOf);
            if (seedOnRead) { seedOnRead = false; persist(); }
        }
        changed();
        return true;
    }

    // Compare the slots just read with the wanted wheel: undo a reset, or take over a change the player made.
    // fromStore: the wanted wheel was just loaded from the storage page, so the game's values are the stale side.
    function heal(fromStore) {
        if (!healEnabled || !managed) return;
        let restored = 0;
        let adopted = false;
        for (let slot = 0; slot < SLOTS; slot++) {
            const wanted = managed[slot];
            const action = CORE.reconcileSlot(wanted, slots[slot], slot, fromStore);
            if (action === "ok" && wanted.kind === "quad") {
                slots[slot].quad = { children: slots[slot].quad.children.slice(), featured: wanted.quad.featured };
                slots[slot].label = poolLabel(CORE.featuredPosition(wanted.quad));
            } else if (action === "restore") {
                writeConvar(slot, idOf(wanted));
                slots[slot] = slotFromModel(wanted);
                restored++;
                log("restored slot " + (slot + 1) + " after a reset");
            } else if (action === "adopt") {
                const next = modelOf(slots[slot]);
                if (!sameModel(next, wanted)) { managed[slot] = next; adopted = true; }
            }
        }
        if (restored > 0) scheduleSave();
        if (adopted) persist();
    }

    function slotFromModel(model) {
        if (model.kind === "quad") {
            const id = CORE.encodeQuad(DATA, model.quad);
            return { kind: "quad", label: poolLabel(CORE.featuredPosition(model.quad)), quad: { children: model.quad.children.slice(), featured: model.quad.featured }, id };
        }
        const phrase = phraseById.get(model.id);
        return { kind: "single", label: localize(phrase.label), id: model.id, ids: [model.id], ambiguous: false };
    }

    // Opens the wheel for a moment so its content can be read, then closes it. Closing sends the phrase of the
    // sector under the cursor, so this is only started by the user or once at load.
    function scanWheel(done) {
        if (scanning) return;
        scanning = true;
        dispatch("+chatwheel");
        let tries = 0;
        const poll = () => {
            tries++;
            const ok = readWheel();
            if (ok || tries >= 15) {
                dispatch("-chatwheel");
                scanning = false;
                log("scan " + (ok ? "ok" : "failed") + " after " + tries + " polls");
                if (done) safe(() => done(ok));
            } else $.Schedule(0.1, poll);
        };
        $.Schedule(0.1, poll);
    }

    // The game keeps ping_wheel_phrase_<slot> in its saved settings and restores them at the next start, but only
    // writes that file when it exits cleanly or is told to. Saving a moment after the last change keeps the wheel
    // across a crash or a killed game.
    let saveToken = 0;
    function scheduleSave() {
        const token = ++saveToken;
        $.Schedule(1.5, () => {
            if (token !== saveToken) return;
            dispatch("host_writeconfig");
            log("settings saved");
        });
    }

    function writeConvar(slot, id, quiet) {
        const command = "ping_wheel_phrase_" + slot + " " + id;
        dispatch(command);
        if (!quiet) log("sent: " + command);
        return command;
    }

    function write(slot, id) {
        const command = writeConvar(slot, id);
        scheduleSave();
        return command;
    }

    // Save the wanted wheel in the storage page; kept for later when the page is not ready.
    function persist() {
        if (!managed) return;
        if (CW_STORE.state() !== "ready") { dirty = true; return; }
        const token = ++persistToken;
        CW_STORE.set("config", CORE.serializeConfig(DATA, managed)).then(() => {
            if (token === persistToken) dirty = false;
            log("config saved to store");
        }, error => {
            dirty = true;
            log("config not saved: " + (error && error.message || error));
        });
    }

    function remember(slot) {
        if (!managed) managed = slots.map(modelOf);
        managed[slot] = modelOf(slots[slot]);
        persist();
    }

    function setSingle(slot, id) {
        const phrase = phraseById.get(id);
        if (!phrase) return null;
        const command = write(slot, id);
        slots[slot] = { kind: "single", label: localize(phrase.label), id, ids: [id], ambiguous: false };
        remember(slot);
        return command;
    }

    function setQuad(slot, quad) {
        const id = CORE.encodeQuad(DATA, quad);
        if (id === null) return null;
        // A different title on the same four options changes nothing in the game: only the saved wheel.
        const titleOnly = slots[slot].kind === "quad" && slots[slot].id === id;
        const command = titleOnly ? "title changed (saved)" : write(slot, id);
        slots[slot] = { kind: "quad", label: poolLabel(CORE.featuredPosition(quad)), quad: { children: quad.children.slice(), featured: quad.featured }, id };
        remember(slot);
        return command;
    }

    function describe(slot) {
        const model = slots[slot];
        if (model.kind === "quad") {
            return { title: poolLabel(CORE.featuredPosition(model.quad)), sub: model.quad.children.map(poolLabel).join(" · ") };
        }
        if (model.kind === "single") return { title: model.label, sub: "" };
        if (model.kind === "nativeGroup") return { title: model.label, sub: model.children.join(" · ") };
        if (model.kind === "empty") return { title: slot === CORE.CONTEXTUAL_SLOT ? "Contextual" : "Empty", sub: "" };
        return { title: model.label || (wheelRead ? "?" : "Not read yet"), sub: "" };
    }

    // ---- storage page --------------------------------------------------------------------------------------------
    function applyStored(parsed) {
        if (!parsed) {
            if (wheelRead) { managed = slots.map(modelOf); persist(); } else seedOnRead = true;
            return;
        }
        managed = parsed;
        log("config loaded from store");
        if (!healEnabled) return;
        if (!wheelRead) {
            managed.forEach((model, slot) => {
                if (model.kind === "keep") return;
                writeConvar(slot, idOf(model));
                slots[slot] = slotFromModel(model);
            });
            changed();
        } else {
            heal(true);
        }
        scheduleSave();
    }

    function onStoreReady() {
        if (dirty && managed) { persist(); return; }
        CW_STORE.get("config").then(text => applyStored(text === null ? null : CORE.parseConfig(DATA, text)), error => log("config not loaded: " + (error && error.message || error)));
    }

    // Write every wanted four-option slot back, without waiting for the wheel to be opened.
    function healQuads(save) {
        if (!managed) return 0;
        let written = 0;
        managed.forEach((model, slot) => {
            if (model.kind !== "quad") return;
            writeConvar(slot, idOf(model), true);
            written++;
        });
        if (save && written > 0) scheduleSave();
        return written;
    }

    const HEAL_INTERVAL = 30;
    const AREA_CLASSES = ["InHideout", "connectedToHideout", "GameStatePostGame", "inPostGame"];
    let lastHeal = Date.now();
    let lastArea = null;
    function areaKey() {
        const root = rootPanel();
        const hud = safe(() => root.FindChildTraverse("Hud"), null);
        return [root, hud].map(panel => AREA_CLASSES.map(cls => (panel && has(panel, cls)) ? "1" : "0").join("")).join("/");
    }

    function healTick() {
        const area = areaKey();
        if (lastArea !== null && area !== lastArea) {
            log("area changed (" + lastArea + " -> " + area + ")");
            // the game resets the slots a moment after a map change
            $.Schedule(3, () => healQuads(true));
            $.Schedule(15, () => healQuads(true));
        }
        lastArea = area;
        if (Date.now() - lastHeal >= HEAL_INTERVAL * 1000) {
            lastHeal = Date.now();
            if (!scanning && !wheelOpen() && healEnabled && managed) healQuads(false);
        }
    }

    // ---- sector titles -------------------------------------------------------------------------------------------
    // The generated parent of a four-option sector carries its first child's title, icon and hover text. While the
    // wheel is open, draw the chosen child's instead.
    let drawnCount = -1;
    function frame() {
        $.Schedule(0, frame);
        if (!wheelOpen()) { drawnCount = -1; return; }
        const container = safe(() => $.GetContextPanel().FindChildTraverse("RadialContentContainer"), null);
        if (!container) return;
        const count = safe(() => container.GetChildCount(), 0);
        const firstFrame = count !== drawnCount;
        drawnCount = count;
        const hoverLabel = safe(() => $.GetContextPanel().FindChildTraverse("HoverLabelText"), null);
        let slot = -1;
        for (let i = 0; i < count && i < 80; i++) {
            const head = container.GetChild(i);
            if (!has(head, "radialDepth0")) continue;
            slot++;
            const model = slots[slot];
            if (!model || model.kind !== "quad" || model.quad.featured === 0) continue;
            const phrase = DATA.pool[CORE.featuredPosition(model.quad)];
            const title = localize(phrase.label);
            const description = safe(() => head.FindChildTraverse("PingDescription"), null);
            if (description && description.text !== title) {
                safe(() => head.SetDialogVariable("ping_description", title));
                description.text = title;
            }
            if (firstFrame) {
                const icon = safe(() => head.FindChildTraverse("PingIcon"), null);
                if (icon) {
                    if (phrase.icon) { safe(() => icon.SetImage(phrase.icon)); style(icon, { visibility: "visible" }); }
                    else style(icon, { visibility: "collapse" });
                }
            }
            if (hoverLabel && has(head, "SegmentHover")) {
                const message = localize(phrase.msg);
                if (hoverLabel.text !== message) hoverLabel.text = message;
            }
        }
    }

    // ---- Customize overlay --------------------------------------------------------------------------------------
    const ui = { overlay: null, slot: 0, chips: [], fields: null, status: null, uid: 0 };
    let lastCommand = "";

    function makeButton(parent, text, onActivate, props) {
        const button = make("Button", parent, "", [], Object.assign({ padding: "6px 14px", backgroundColor: "#262626", border: "1px solid #3d3d3d",
            borderRadius: "4px", marginRight: "8px", flowChildren: "down" }, props || {}));
        const label = make("Label", button, "", [], { color: "white", fontSize: "14px", horizontalAlign: "center" });
        label.text = text;
        button.SetPanelEvent("onactivate", onActivate);
        return { button, label };
    }

    function makeDropdown(parent, items, selected, placeholder, onChange) {
        const id = "CWDD" + (++ui.uid);
        const dropdown = make("DropDown", parent, id, ["SettingsDropDown", "QOLSettingsDropDown", "SettingControlRoot"], { width: "340px", marginBottom: "10px" });
        const option = (suffix, text) => {
            const entry = make("Label", dropdown, id + suffix, ["QOLSettingsDropDownItem", "DropDownChild"]);
            entry.text = text;
            dropdown.AddOption(entry);
        };
        if (placeholder !== null) option("_none", placeholder);
        for (const item of items) option("_v" + item.value, item.text);
        const pick = value => safe(() => dropdown.SetSelected(value === null ? id + "_none" : id + "_v" + value));
        pick(selected);
        dropdown.SetPanelEvent("oninputsubmit", () => {
            const chosen = safe(() => dropdown.GetSelected(), null);
            const match = chosen ? String(chosen.id).match(/_v(\d+)$/) : null;
            if (match) onChange(Number(match[1]));
        });
        return { dropdown, pick };
    }

    function currentMode(slot) { return slots[slot].kind === "quad" ? "quad" : "single"; }

    const STORE_LINES = {
        ready: "Your wheel is saved in the storage page and restored after the game resets it.",
        loading: "Connecting to the storage page…",
        unavailable: "Storage page unreachable: changes are kept until the game closes; a reset at game start can still undo them.",
    };

    function renderStatus() {
        if (!ui.status) return;
        const model = slots[ui.slot];
        const parts = ["Slot " + (ui.slot + 1)];
        if (model.kind === "quad") parts.push("holds parent " + model.id);
        else if (model.kind === "single") parts.push(model.ambiguous ? "shows \"" + model.label + "\" (several phrases share this text)" : "holds phrase " + model.id);
        else if (model.kind === "nativeGroup") parts.push("holds a native sub-menu (" + model.children.join(", ") + ")");
        else if (model.kind === "empty") parts.push("is empty; the game fills it while the contextual slot is on");
        else parts.push(wheelRead ? "holds a phrase this mod does not know" : "has not been read yet. Use Read wheel");
        let text = parts.join(" ") + ".";
        if (lastCommand) text += "\nLast sent: " + lastCommand + " (shown the next time the wheel opens)";
        text += "\n" + STORE_LINES[CW_STORE.state()];
        ui.status.text = text;
    }

    function renderPreview() {
        for (let slot = 0; slot < SLOTS; slot++) {
            const chip = ui.chips[slot];
            if (!chip) continue;
            const text = describe(slot);
            chip.title.text = text.title;
            chip.sub.text = text.sub;
            style(chip.sub, { visibility: text.sub ? "visible" : "collapse" });
            style(chip.button, { border: slot === ui.slot ? "2px solid " + ACCENT : "1px solid #3d3d3d" });
        }
    }

    function renderFields() {
        const holder = ui.fields;
        if (!holder) return;
        for (const child of safe(() => holder.Children(), [])) child.DeleteAsync(0);
        const slot = ui.slot;
        const model = slots[slot];
        const mode = currentMode(slot);
        const modeRow = make("Panel", holder, "", [], { flowChildren: "right", marginBottom: "14px" });
        const single = makeButton(modeRow, "Single phrase", () => {
            if (currentMode(slot) === "single") return;
            lastCommand = setSingle(slot, DATA.pool[CORE.featuredPosition(slots[slot].quad)].id) || lastCommand;
            renderAll();
        }, mode === "single" ? { border: "1px solid " + ACCENT } : {});
        const quad = makeButton(modeRow, "Four options", () => {
            if (currentMode(slot) === "quad") return;
            const seed = model.kind === "single" ? DATA.pool.findIndex(phrase => phrase.id === model.id) : -1;
            lastCommand = setQuad(slot, CORE.startingQuad(DATA, seed)) || lastCommand;
            renderAll();
        }, mode === "quad" ? { border: "1px solid " + ACCENT } : {});
        ui.modeButtons = { single: single.button, quad: quad.button };
        ui.dropdowns = [];

        const caption = text => {
            const label = make("Label", holder, "", [], { color: "#b9b9b9", fontSize: "13px", marginBottom: "4px" });
            label.text = text;
        };
        if (mode === "single") {
            caption("Phrase");
            const items = DATA.phrases.map(phrase => ({ value: phrase.id, text: phraseText(phrase) }));
            const selected = model.kind === "single" ? model.id : null;
            const placeholder = selected === null ? "(current: " + describe(slot).title + ")" : null;
            ui.dropdowns.push(makeDropdown(holder, items, selected, placeholder, id => {
                if (slots[slot].kind === "single" && slots[slot].id === id) return;
                lastCommand = setSingle(slot, id) || lastCommand;
                renderPreview(); renderStatus();
            }));
        } else {
            const text = position => localize(DATA.pool[position].label);
            const optionItems = DATA.pool.map((phrase, position) => ({ value: position, text: text(position) }));
            const current = () => slots[slot].quad;
            // Changing a choice can reorder the options (they stay in pool order), so the controls are rebuilt.
            const changed = next => {
                lastCommand = setQuad(slot, next) || lastCommand;
                $.Schedule(0.05, () => { if (ui.overlay && ui.slot === slot) renderAll(); });
            };
            caption("Options: four phrases. They always appear in pool order, left to right, when you hover the sector.");
            const dropdowns = [];
            model.quad.children.forEach((position, order) => {
                caption("Option " + (order + 1));
                dropdowns.push(makeDropdown(holder, optionItems, position, null, chosen => {
                    if (current().children[order] === chosen) return;
                    const next = CORE.setOption(DATA, current(), order, chosen);
                    if (next === null) { dropdowns[order].pick(current().children[order]); return; }
                    if (JSON.stringify(next) !== JSON.stringify(current())) changed(next);
                    else dropdowns[order].pick(current().children[order]);   // already one of the options: put the old choice back
                }));
            });
            caption("The sector shows the name of");
            const shownItems = model.quad.children.map((child, i) => ({ value: i, text: text(child) }));
            dropdowns.push(makeDropdown(holder, shownItems, model.quad.featured, null, chosen => {
                if (current().featured !== chosen) changed(CORE.setFeatured(current(), chosen));
            }));
            const warning = make("Label", holder, "", [], { color: "#e6c36a", fontSize: "12px", marginTop: "2px", width: "100%", whiteSpace: "normal" });
            warning.text = "The sector is only a title. To send a phrase, hover the sector and pick that option; releasing on the sector itself sends nothing to other players.";
            ui.dropdowns = dropdowns;
        }
        if (slot === CORE.CONTEXTUAL_SLOT) {
            const note = make("Label", holder, "", [], { color: "#b9b9b9", fontSize: "12px", marginTop: "6px", width: "100%", whiteSpace: "normal" });
            note.text = "Slot 5 is the contextual slot. While \"Contextual slot\" is on in the settings, the game fills it itself; turn it off to use this phrase.";
        }
    }

    function renderAll() {
        if (ui.header) ui.header.text = "Slot " + (ui.slot + 1) + (ui.slot === CORE.CONTEXTUAL_SLOT ? " (contextual)" : "");
        renderPreview(); renderFields(); renderStatus();
    }

    function selectSlot(slot) {
        ui.slot = slot;
        renderAll();
    }

    function closeOverlay() {
        if (!ui.overlay) return;
        const at = listeners.indexOf(renderAll);
        if (at >= 0) listeners.splice(at, 1);
        safe(() => ui.overlay.DeleteAsync(0));
        ui.overlay = null; ui.modal = null; ui.preview = null; ui.right = null; ui.chips = []; ui.fields = null; ui.status = null;
    }

    function openOverlay() {
        const host = settingsWindow() || escapeMenu();
        if (!host) { log("settings window and escape menu not found; cannot open the overlay"); return null; }
        const inEscapeMenu = !settingsWindow();
        closeOverlay();
        const overlay = make("Panel", host, OVERLAY_ID, [], { width: "100%", height: "100%", backgroundColor: "#000000d0", position: "0px 0px 0px", zIndex: "100" });
        overlay.SetPanelEvent("onactivate", closeOverlay);
        const modalSize = inEscapeMenu ? { width: "832px", height: "714px", horizontalAlign: "center", verticalAlign: "center" } : { width: "100%", height: "100%" };
        const modal = make("Panel", overlay, "", [], Object.assign({ backgroundColor: "#141414", padding: "16px", flowChildren: "right" }, modalSize));
        modal.SetPanelEvent("onactivate", () => {});

        ui.modal = modal;
        const left = make("Panel", modal, "", [], { width: "420px", height: "100%", flowChildren: "down" });
        const heading = make("Label", left, "", [], { color: "white", fontSize: "22px", fontWeight: "bold", marginBottom: "8px" });
        heading.text = "Chatwheel";
        const preview = make("Panel", left, "", [], { width: "420px", height: "420px", flowChildren: "none" });
        make("Panel", preview, "", [], { width: "320px", height: "320px", x: "50px", y: "50px", borderRadius: "160px", backgroundColor: "#ffffff0c", border: "2px solid #ffffff22" });
        const hub = make("Label", preview, "", [], { x: "165px", y: "200px", color: "#8a8a8a", fontSize: "13px", textAlign: "center", width: "90px" });
        hub.text = "click a slot";
        ui.chips = [];
        for (let slot = 0; slot < SLOTS; slot++) {
            const center = CORE.sectorCenter(slot, 150);
            const button = make("Button", preview, "", [], { width: "104px", height: "44px", x: Math.round(210 + center.x - 52) + "px", y: Math.round(210 + center.y - 22) + "px",
                backgroundColor: "#202020", borderRadius: "6px", border: "1px solid #3d3d3d", flowChildren: "down", verticalAlign: "top", padding: "4px 6px" });
            const title = make("Label", button, "", [], { color: "white", fontSize: "13px", horizontalAlign: "center", textOverflow: "ellipsis", maxWidth: "92px" });
            const sub = make("Label", button, "", [], { color: "#9a9a9a", fontSize: "10px", horizontalAlign: "center", textOverflow: "ellipsis", maxWidth: "92px" });
            button.SetPanelEvent("onactivate", () => selectSlot(slot));
            ui.chips[slot] = { button, title, sub };
        }
        const hint = make("Label", left, "", [], { color: "#8a8a8a", fontSize: "12px", width: "420px", whiteSpace: "normal" });
        hint.text = "Slot 1 is at the top, slots run clockwise. Changes apply immediately and show the next time the wheel opens.";

        const right = make("Panel", modal, "", [], { width: "352px", height: "100%", marginLeft: "16px", flowChildren: "down" });
        ui.header = make("Label", right, "", [], { color: "white", fontSize: "20px", marginBottom: "12px" });
        ui.fields = make("Panel", right, "", [], { width: "100%", flowChildren: "down" });
        ui.status = make("Label", right, "", [], { color: "#b9b9b9", fontSize: "12px", marginTop: "10px", width: "100%", whiteSpace: "normal" });
        const contextual = make("Panel", right, "", [], { flowChildren: "right", marginTop: "12px", width: "100%" });
        make("Label", contextual, "", [], { color: "white", fontSize: "14px", width: "260px", verticalAlign: "center" }).text = "Contextual slot (slot 5)";
        safe(() => $.CreatePanelWithProperties("CitadelSettingsToggle", contextual, "CWOverlayContextualToggle", { convar: "citadel_use_contextual_ping_wheel_option" }), null);
        const footer = make("Panel", right, "", [], { flowChildren: "right", marginTop: "16px" });
        const read = makeButton(footer, "Read wheel", () => { read.label.text = "Reading..."; scanWheel(() => { read.label.text = "Read wheel"; }); });
        makeButton(footer, "Close", closeOverlay);

        ui.overlay = overlay; ui.preview = preview; ui.right = right;
        listeners.push(renderAll);
        selectSlot(ui.slot);
        log("overlay opened");
        if (!wheelRead) scanWheel();
        return overlay;
    }

    // Layout rectangles [x, y, width, height] of the overlay's parts (x, y relative to the parent), for the in-game
    // self test. NaN or 0 sizes mean the panel is not laid out (for example the escape menu is closed).
    function rects() {
        const rect = panel => panel ? ["actualxoffset", "actualyoffset", "actuallayoutwidth", "actuallayoutheight"].map(k => safe(() => Math.round(panel[k]), NaN)) : null;
        const out = { overlay: rect(ui.overlay), modal: rect(ui.modal), preview: rect(ui.preview), right: rect(ui.right), header: rect(ui.header),
            fields: rect(ui.fields), status: rect(ui.status), chips: ui.chips.map(chip => rect(chip.button)),
            // panels that were deleted a moment ago are still listed, with no layout: leave them out
            fieldChildren: safe(() => ui.fields.Children(), []).map(child => rect(child)).filter(r => r && r[0] < 1e9) };
        return out;
    }

    // ---- QOLLOCK settings section -------------------------------------------------------------------------------
    function firstLabelText(panel, depth) {
        if (depth < 0) return "";
        if (safe(() => panel.paneltype, "") === "Label") return String(safe(() => panel.text, ""));
        const count = safe(() => panel.GetChildCount(), 0);
        for (let i = 0; i < count && i < 12; i++) {
            const text = firstLabelText(panel.GetChild(i), depth - 1);
            if (text) return text;
        }
        return "";
    }

    function findChatSection(list) {
        const host = safe(() => list.FindChildTraverse("SettingsListCacheHost"), null);
        for (let h = 0; host && h < safe(() => host.GetChildCount(), 0) && h < 20; h++) {
            const sig = host.GetChild(h);
            if (String(sig.id || "").indexOf("SettingsListSig_HUD") !== 0) continue;
            const count = safe(() => sig.GetChildCount(), 0);
            for (let i = 0; i < count && i < 80; i++) {
                const child = sig.GetChild(i);
                if (child.id !== SECTION_ID && has(child, "SectionTitleRow") && firstLabelText(child, 5).toLowerCase() === "chat") return { sig, chat: child };
            }
        }
        return null;
    }

    function injectSection({ sig, chat }) {
        if (safe(() => sig.FindChild(SECTION_ID), null)) return;
        let anchor = null;
        let seen = false;
        const count = safe(() => sig.GetChildCount(), 0);
        for (let i = 0; i < count; i++) {
            const child = sig.GetChild(i);
            if (child === chat) { seen = true; continue; }
            if (seen && has(child, "RowSeparator")) { anchor = child; break; }
        }
        if (!anchor) { log("no separator after the Chat section; not injecting"); return; }

        const created = [];
        const titleRow = make("Panel", sig, SECTION_ID, ["SectionTitleRow", "SectionTitleStaticRow"]);
        const head = make("Panel", titleRow, "", ["SectionTitleInlineHead"]);
        make("Label", head, "", ["SectionTitle", "SectionTitleInlineLabel"]).text = "Chatwheel";
        created.push(titleRow);

        const row = (classes, labelText) => {
            const panel = make("Panel", sig, "", ["SettingRow", ...classes]);
            const labelContainer = make("Panel", panel, "", ["LabelContainer"]);
            make("Label", labelContainer, "", ["SettingLabel"]).text = labelText;
            created.push(panel);
            return panel;
        };
        const action = row(["RowTypeAction"], "Customize chatwheel");
        const group = make("Panel", action, "", ["SettingActionGroup", "SettingControlRoot"]);
        const button = make("Button", group, "CWCustomizeButton", ["SettingActionBtn"]);
        make("Label", make("Panel", button, "", ["SettingActionBtnInner"]), "", ["SettingActionBtnLabel"]).text = "Customize";
        button.SetPanelEvent("onactivate", openOverlay);

        const contextual = row(["RowTypeToggle"], "Contextual slot (slot 5)");
        const controlRoot = make("Panel", contextual, "", ["SettingControlRoot"]);
        const toggle = safe(() => $.CreatePanelWithProperties("CitadelSettingsToggle", controlRoot, "CWContextualToggle",
            { convar: "citadel_use_contextual_ping_wheel_option" }), null);
        if (!toggle) log("contextual toggle could not be created");

        created.push(make("Panel", sig, "", ["RowSeparator"]));
        let after = anchor;
        let moved = true;
        for (const panel of created) {
            moved = safe(() => { sig.MoveChildAfter(panel, after); return true; }, false) && moved;
            after = panel;
        }
        log("section injected into " + sig.id + " moved=" + moved);
    }

    // ---- Esc menu entry (without QOLLOCK) -------------------------------------------------------------------------
    function injectEscapeRow() {
        const menu = escapeMenu();
        const subOptions = menu ? safe(() => menu.FindChildTraverse("SubOptions"), null) : null;
        if (!subOptions || safe(() => subOptions.FindChild("CWEscapeRow"), null)) return;
        const host = $.CreatePanel("Panel", subOptions, "CWEscapeRow");
        host.BLoadLayout("file://{resources}/layout/cw_escape_row.xml", false, false);
        const button = safe(() => host.FindChildTraverse("CWEscapeButton"), null);
        if (!button) { log("esc menu layout has no CWEscapeButton"); return; }
        button.SetPanelEvent("onactivate", openOverlay);
        const settings = safe(() => subOptions.FindChildTraverse("settings"), null);
        if (settings) safe(() => subOptions.MoveChildBefore(host, settings.GetParent()));
        log("esc menu entry added");
    }

    // ---- main loop ----------------------------------------------------------------------------------------------
    const loadedAt = Date.now();
    let autoScanTries = 0;
    let nextAutoScan = loadedAt + 3000;
    function tick() {
        readWheel();
        // The wheel only answers once the game UI is up, so retry for a while at load.
        if (!wheelRead && !scanning && autoScanTries < 8 && Date.now() >= nextAutoScan) {
            autoScanTries++;
            nextAutoScan = Date.now() + 5000;
            scanWheel();
        }
        healTick();
        if (qollockPresent()) {
            const win = settingsWindow();
            const list = win ? safe(() => win.FindChildTraverse("SettingsList"), null) : null;
            const found = list ? findChatSection(list) : null;
            if (found) injectSection(found);
        } else {
            safe(injectEscapeRow);
        }
        $.Schedule(POLL, tick);
    }

    globalThis.CW_API = { ui, isScanning: () => scanning, rects, openOverlay, closeOverlay, selectSlot, scanWheel, readWheel, slots, setSingle, setQuad,
        storeState: () => CW_STORE.state(), managed: () => managed, setHealEnabled: on => { healEnabled = !!on; }, healNow: () => healQuads(true) };
    log("loaded: pool of " + DATA.pool.length + ", base " + DATA.base);
    CW_STORE.onState(changed);
    CW_STORE.onReady(onStoreReady);
    CW_STORE.start();
    frame();
    tick();
})();
