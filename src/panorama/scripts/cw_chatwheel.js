// Chatwheel customization for QOLLOCK's settings window.
//
// Runs in the context of the native comms wheel layout (this mod overrides citadel_ui_radial_commswheel.xml and adds
// nothing else to it). From there it
//   - reads what the wheel shows (the 8 sectors and their sub-options) from RadialContentContainer,
//   - adds a "Chatwheel" section to QOLLOCK's HUD tab, and
//   - opens a Customize overlay that writes ping_wheel_phrase_<slot> through the console.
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
        changed();
        return true;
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

    function write(slot, id) {
        const command = "ping_wheel_phrase_" + slot + " " + id;
        dispatch(command);
        log("sent: " + command);
        scheduleSave();
        return command;
    }

    function setSingle(slot, id) {
        const phrase = phraseById.get(id);
        if (!phrase) return null;
        const command = write(slot, id);
        slots[slot] = { kind: "single", label: localize(phrase.label), id, ids: [id], ambiguous: false };
        return command;
    }

    function setQuad(slot, quad) {
        const id = CORE.encodeQuad(DATA, quad);
        if (id === null) return null;
        const command = write(slot, id);
        slots[slot] = { kind: "quad", label: poolLabel(CORE.featuredPosition(quad)), quad: { children: quad.children.slice(), featured: quad.featured }, id };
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
        const host = settingsWindow();
        if (!host) { log("settings window not found; cannot open the overlay"); return null; }
        closeOverlay();
        const overlay = make("Panel", host, OVERLAY_ID, [], { width: "100%", height: "100%", backgroundColor: "#000000d0", position: "0px 0px 0px", zIndex: "100" });
        overlay.SetPanelEvent("onactivate", closeOverlay);
        const modal = make("Panel", overlay, "", [], { width: "100%", height: "100%", backgroundColor: "#141414", padding: "16px", flowChildren: "right" });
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
        const win = settingsWindow();
        const list = win ? safe(() => win.FindChildTraverse("SettingsList"), null) : null;
        const found = list ? findChatSection(list) : null;
        if (found) injectSection(found);
        $.Schedule(POLL, tick);
    }

    globalThis.CW_API = { ui, isScanning: () => scanning, rects, openOverlay, closeOverlay, selectSlot, scanWheel, readWheel, slots, setSingle, setQuad };
    log("loaded: pool of " + DATA.pool.length + ", base " + DATA.base);
    tick();
})();
