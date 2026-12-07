// Developer script (build_mod.sh --script tools/selftest/cw_wheelgeom.js): opens the wheel, reveals every sector's
// sub-options as hovering would, and logs where the icons and labels are, how big they are, whether labels of one
// sector overlap each other and whether any leaves the screen. Changes no setting. Quits when done. [CW-GEOM]
(() => {
    "use strict";
    const log = message => $.Msg("[CW-GEOM] " + message);
    const safe = (fn, fallback) => { try { return fn(); } catch (_) { return fallback; } };
    const dispatch = command => $.DispatchEvent("CitadelConCommand", command);
    const has = (panel, cls) => safe(() => panel.BHasClass(cls), false) === true;
    const find = id => safe(() => $.GetContextPanel().FindChildTraverse(id), null);
    const SCREEN = { w: 1920, h: 1080 };

    function sectors(container) {
        const out = [];
        const count = safe(() => container.GetChildCount(), 0);
        for (let i = 0; i < count; i++) {
            const child = container.GetChild(i);
            if (has(child, "radialDepth0")) out.push({ head: child, subs: [] });
            else if (has(child, "radialDepth1") && out.length) out[out.length - 1].subs.push(child);
        }
        return out;
    }

    function rect(panel) {
        const pos = safe(() => panel.GetPositionWithinWindow(), null);
        if (!pos) return null;
        return { x: pos.x, y: pos.y, w: safe(() => panel.actuallayoutwidth, 0), h: safe(() => panel.actuallayoutheight, 0) };
    }
    const overlap = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
    const round = value => Math.round(value);

    // Reveal one sector's sub-options (the game reveals only the hovered branch), measure, hide them again.
    function measureSector(index, done) {
        const content = find("RadialContentContainer");
        const backs = find("RadialBackgroundsContainer");
        const sector = sectors(content)[index];
        const backSector = sectors(backs)[index];
        const panel = rect(find("RadialPanel"));
        const centre = { x: panel.x + panel.w / 2, y: panel.y + panel.h / 2 };
        const label = safe(() => sector.head.FindChildTraverse("PingDescription").text, "");
        const parentIcon = rect(safe(() => sector.head.FindChildTraverse("PingIcon"), null));
        const parentLabel = rect(safe(() => sector.head.FindChildTraverse("PingDescription"), null));
        if (sector.subs.length === 0) { log("sector " + (index + 1) + " " + JSON.stringify(label) + ": no sub-options"); done(); return; }
        for (const panel2 of [...sector.subs, ...backSector.subs]) safe(() => panel2.AddClass("bIsRevealedSegment"));
        $.Schedule(1.2, () => {
            log("debug sector " + (index + 1) + " first sub segment " + safe(() => sector.subs[0].actuallayoutwidth, "?") + "x" + safe(() => sector.subs[0].actuallayoutheight, "?") + " visible=" + safe(() => sector.subs[0].visible, "?") + " revealed=" + has(sector.subs[0], "bIsRevealedSegment") + " wheelOpen=" + has(find("RadialPanel").GetParent(), "radial_open") + " classes:" + ["radialLeft", "radialRight", "radialCenter", "bHasChildSegments", "SegmentHover"].filter(c => has(sector.head, c)).join("."));
            const icons = sector.subs.map(s => rect(safe(() => s.FindChildTraverse("PingIcon"), null)));
            const labels = sector.subs.map(s => rect(safe(() => s.FindChildTraverse("PingDescription"), null)));
            const radius = r => r ? Math.hypot(r.x + r.w / 2 - centre.x, r.y + r.h / 2 - centre.y) : 0;
            const angle = r => r ? (Math.atan2(r.x + r.w / 2 - centre.x, -(r.y + r.h / 2 - centre.y)) * 180 / Math.PI + 360) % 360 : 0;
            let overlaps = 0, area = 0, off = 0;
            for (let i = 0; i < labels.length; i++) {
                if (!labels[i]) continue;
                if (labels[i].x < 0 || labels[i].y < 0 || labels[i].x + labels[i].w > SCREEN.w || labels[i].y + labels[i].h > SCREEN.h) off++;
                for (let j = i + 1; j < labels.length; j++) if (labels[j]) { const a = overlap(labels[i], labels[j]); if (a > 0) { overlaps++; area += a; } }
            }
            log("sector " + (index + 1) + " " + JSON.stringify(label) + " subs=" + sector.subs.length + " | parent icon " + (parentIcon ? round(parentIcon.w) + "x" + round(parentIcon.h) + " at r=" + round(radius(parentIcon)) : "?") +
                " label h=" + (parentLabel ? round(parentLabel.h) : "?") +
                " | sub icons " + icons.map(r => r ? round(r.w) + "x" + round(r.h) : "?").join(",") + " at r=" + icons.map(r => round(radius(r))).join(",") + " angles " + icons.map(r => round(angle(r))).join(",") +
                " | label heights " + labels.map(r => r ? round(r.h) : "?").join(",") + " radii " + labels.map(r => round(radius(r))).join(",") +
                " | overlapping label pairs=" + overlaps + " (" + round(area) + " px2) offscreen labels=" + off);
            for (const panel2 of [...sector.subs, ...backSector.subs]) safe(() => panel2.RemoveClass("bIsRevealedSegment"));
            $.Schedule(0.3, done);
        });
    }

    // The wheel fills in steps after +chatwheel: wait until its content has stopped changing.
    function signature() {
        const container = find("RadialContentContainer");
        const list = container ? sectors(container) : [];
        return list.length + ":" + list.map(s => s.subs.length + "/" + safe(() => s.head.FindChildTraverse("PingDescription").text, "")).join("|");
    }
    function openWheel(attempt, done) {
        dispatch("+chatwheel");
        let tries = 0, last = "", stable = 0;
        const poll = () => {
            tries++;
            const now = signature();
            stable = now === last ? stable + 1 : 0;
            last = now;
            if (stable >= 4 && now.startsWith("8:") && !/^8:(0\/\|?)*$/.test(now)) { log("wheel content " + now); done(); return; }
            if (tries < 40) { $.Schedule(0.3, poll); return; }
            dispatch("-chatwheel");
            if (attempt >= 12) { log("the wheel never settled: " + now); done(); return; }
            $.Schedule(3.0, () => openWheel(attempt + 1, done));
        };
        $.Schedule(0.3, poll);
    }

    const summary = () => globalThis.CW_API.slots.map((s, i) => i + "=" + s.kind + (s.id !== undefined ? ":" + s.id : "")).join(" ");
    log("loaded");
    // the mod's own start-up scan opens and closes the wheel too: let it finish first so it cannot close ours
    const ready = start => {
        const api = globalThis.CW_API;
        if (api && !api.isScanning() && api.slots.some(s => s.kind !== "unknown")) start(); else $.Schedule(0.5, () => ready(start));
    };
    $.Schedule(8, () => ready(() => $.Schedule(1.0, () => openWheel(0, () => {
        log("slots as read before measuring: " + summary());
        const next = index => {
            if (index >= 8) {
                dispatch("-chatwheel");
                $.Schedule(2.0, () => globalThis.CW_API.scanWheel(ok => { log("slots read again after closing the wheel (ok=" + ok + "): " + summary()); $.Schedule(1.0, () => { log("quitting"); dispatch("quit"); }); }));
                return;
            }
            measureSector(index, () => next(index + 1));
        };
        $.Schedule(0.5, () => { log("wheel centre " + (() => { const p = rect(find("RadialPanel")); return round(p.x + p.w / 2) + "," + round(p.y + p.h / 2); })()); next(0); });
    }))));
})();
