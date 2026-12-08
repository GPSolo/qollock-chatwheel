// Pure logic for the chatwheel settings. No Panorama calls: the same file runs in the game and in the Node tests.
//
// Vocabulary
//   data      CW_DATA: { base, capacity, storeUrl, pool: [{id, label, name, msg, icon}], phrases: [{id, label, name}] }
//   quad      { children: [a, b, c, d], featured }: four different pool positions in pool order, which are the four
//             sub-options of a sector (left to right), and the index (0..3) of the one whose label the sector shows.
//             Every sub-option is a real phrase with the game's own id, so it is sent to other players. The sector
//             itself is a generated entry that only the local game knows: it is a title, not something to send.
//             The generated entry carries the first child's label; the script draws any other title over it, so the
//             game only ever holds `featured: 0` and the chosen title is kept in the saved config.
//   parent id base + a + C(b, 2) + C(c, 3) + C(d, 4), the id written to ping_wheel_phrase_<slot>. It does not
//             depend on the pool size, so a pool that only grows at the end keeps every saved id meaning the same.
//   config    the 8 sectors as the player wants them, kept outside the game: see serializeConfig.
(function (global) {
    "use strict";

    const SLOT_COUNT = 8;
    const CONTEXTUAL_SLOT = 4;
    const OPTIONS = 4;
    // The game lists the sub-options of the lower sectors (slots 4, 5 and 6, counting from 1) right to left, so the
    // wheel reports their labels in the reverse of the order the child list gives (measured in the game).
    const REVERSED_SLOTS = [3, 4, 5];

    const choose = (n, k) => {
        let result = 1;
        for (let i = 0; i < k; i++) result = result * (n - i) / (i + 1);
        return Math.round(result);
    };
    const rank = ([a, b, c, d]) => a + choose(b, 2) + choose(c, 3) + choose(d, 4);

    function isValidQuad(data, quad) {
        const n = data.pool.length;
        if (!quad || !Array.isArray(quad.children) || quad.children.length !== OPTIONS) return false;
        if (!Number.isInteger(quad.featured) || quad.featured < 0 || quad.featured >= OPTIONS) return false;
        for (let i = 0; i < OPTIONS; i++) {
            const p = quad.children[i];
            if (!Number.isInteger(p) || p < 0 || p >= n || (i > 0 && p <= quad.children[i - 1])) return false;
        }
        return true;
    }

    // The id of the generated parent for the four children; `featured` only selects the title the script draws.
    function encodeQuad(data, quad) {
        if (!isValidQuad(data, quad)) return null;
        return data.base + rank(quad.children);
    }

    // The quad a generated parent id stands for, as the game holds it (title: the first child).
    function decodeQuad(data, id) {
        let offset = id - data.base;
        if (!Number.isInteger(offset) || offset < 0 || offset >= choose(data.capacity, OPTIONS)) return null;
        const children = [0, 0, 0, 0];
        for (let k = OPTIONS; k >= 2; k--) {
            let top = data.capacity - 1;
            while (choose(top, k) > offset) top--;
            children[k - 1] = top;
            offset -= choose(top, k);
        }
        children[0] = offset;
        const quad = { children, featured: 0 };
        return isValidQuad(data, quad) ? quad : null;
    }

    const featuredPosition = quad => quad.children[quad.featured];

    // Choose `value` (a pool position) as sub-option `index` and return the new quad, or null when it is not in the
    // pool. The sub-options stay in pool order. A phrase that is already a sub-option changes nothing. The sector
    // keeps showing the same phrase, unless that is the one being replaced, in which case it shows the new one.
    function setOption(data, quad, index, value) {
        if (!Number.isInteger(value) || value < 0 || value >= data.pool.length) return null;
        if (quad.children.includes(value)) return { children: quad.children.slice(), featured: quad.featured };
        const shown = index === quad.featured ? value : featuredPosition(quad);
        const children = quad.children.slice();
        children[index] = value;
        children.sort((x, y) => x - y);
        return { children, featured: children.indexOf(shown) };
    }

    // Show the label of sub-option `index` on the sector.
    function setFeatured(quad, index) {
        return { children: quad.children.slice(), featured: index };
    }

    // A valid quad to start from: `seed` (a pool position) is one of the sub-options and the one the sector shows;
    // the rest are the first other phrases in pool order.
    function startingQuad(data, seed) {
        const children = Number.isInteger(seed) && seed >= 0 && seed < data.pool.length ? [seed] : [];
        for (let p = 0; children.length < OPTIONS && p < data.pool.length; p++) if (!children.includes(p)) children.push(p);
        const shown = children[0] === seed ? seed : children[0];
        children.sort((x, y) => x - y);
        return { children, featured: children.indexOf(shown) };
    }

    // Centre of a wheel sector for the preview. Slot 0 is north, slots run clockwise, 45 degrees apart.
    function sectorCenter(slot, radius) {
        const angle = slot * Math.PI / 4;
        const round = value => Math.round(value * 100) / 100 + 0; // + 0 turns -0 into 0
        return { x: round(Math.sin(angle) * radius), y: round(-Math.cos(angle) * radius) };
    }

    // Split the wheel's content container (DOM order) into the 8 sectors. Each entry is { depth: 0|1, label }.
    // A depth 0 segment opens a sector; the depth 1 segments that follow are that sector's sub-options.
    function groupWheelEntries(entries) {
        const groups = [];
        for (const entry of entries) {
            if (entry.depth === 0) groups.push({ label: entry.label, children: [] });
            else if (groups.length > 0) groups[groups.length - 1].children.push(entry.label);
        }
        return groups.length === SLOT_COUNT ? groups : null;
    }

    function addTo(map, key, value) {
        if (!map.has(key)) map.set(key, []);
        map.get(key).push(value);
    }

    // label text -> pool positions / phrase ids. `localize` maps a token to the text the wheel shows.
    function buildIndex(data, localize) {
        const poolByLabel = new Map();
        const phraseByLabel = new Map();
        data.pool.forEach((phrase, position) => addTo(poolByLabel, localize(phrase.label), position));
        for (const phrase of data.phrases) addTo(phraseByLabel, localize(phrase.label), phrase.id);
        return { poolByLabel, phraseByLabel };
    }

    // What one sector currently holds, from the labels the wheel shows for it.
    //   quad        four pool phrases in pool order, as this mod builds them: { quad, id }. The sector label is not
    //               used: the game shows the first child's label and the script may draw another over it.
    //   single      one phrase: { id, ids (every phrase with that label), ambiguous }
    //   nativeGroup a parent this mod did not make (the game's own lane groups): { children }
    //   empty       no label (the contextual slot while it is on)
    //   unknown     a label that matches no known phrase
    function classifySlot(data, index, group, slot) {
        const label = group.label;
        if (group.children.length > 0) {
            const listed = REVERSED_SLOTS.includes(slot) ? group.children.slice().reverse() : group.children;
            const positions = listed.map(text => {
                const found = index.poolByLabel.get(text);
                return found && found.length === 1 ? found[0] : -1;
            });
            const quad = { children: positions, featured: 0 };
            const id = listed.length === OPTIONS ? encodeQuad(data, quad) : null;
            if (id !== null) return { kind: "quad", label, quad, id };
            return { kind: "nativeGroup", label, children: group.children.slice() };
        }
        if (label === "") return { kind: "empty", label };
        const ids = index.phraseByLabel.get(label) || [];
        if (ids.length === 0) return { kind: "unknown", label };
        return { kind: "single", label, id: ids[0], ids, ambiguous: ids.length > 1 };
    }

    // The saved wheel. `model` is 8 items: { kind: "quad", quad } | { kind: "single", id } | { kind: "keep" }.
    // Quads are stored by phrase id, so a saved wheel stays valid if the pool order ever changes.
    function serializeConfig(data, model) {
        const slots = model.map(item => {
            if (item && item.kind === "quad" && isValidQuad(data, item.quad)) {
                return { kind: "quad", children: item.quad.children.map(p => data.pool[p].id),
                    shown: data.pool[item.quad.children[item.quad.featured]].id };
            }
            if (item && item.kind === "single") return { kind: "single", id: item.id };
            return { kind: "keep" };
        });
        return JSON.stringify({ v: 2, slots });
    }

    // The model saved by serializeConfig, or null when the text is not a version 2 wheel with 8 slots. A slot that
    // no longer makes sense (an unknown phrase, a title that is not one of the children) becomes { kind: "keep" }.
    function parseConfig(data, text) {
        let parsed;
        try { parsed = JSON.parse(text); } catch (error) { return null; }
        if (!parsed || parsed.v !== 2 || !Array.isArray(parsed.slots) || parsed.slots.length !== SLOT_COUNT) return null;
        const keep = { kind: "keep" };
        return parsed.slots.map(item => {
            if (!item) return keep;
            if (item.kind === "quad" && Array.isArray(item.children) && item.children.length === OPTIONS) {
                const positions = item.children.map(id => data.pool.findIndex(phrase => phrase.id === id));
                if (positions.some(p => p < 0) || new Set(positions).size !== OPTIONS) return keep;
                const shown = data.pool.findIndex(phrase => phrase.id === item.shown);
                const children = positions.slice().sort((x, y) => x - y);
                const featured = children.indexOf(shown);
                return featured < 0 ? keep : { kind: "quad", quad: { children, featured } };
            }
            if (item.kind === "single" && data.phrases.some(phrase => phrase.id === item.id)) return { kind: "single", id: item.id };
            return keep;
        });
    }

    // The value the game writes into a four-option slot when it resets the wheel (observed: the first entry of the
    // native dropdown, "Going In").
    const RESET_PHRASE_ID = 1;

    const sameChildren = (x, y) => x.length === y.length && x.every((value, i) => value === y[i]);

    // What to do about one slot. `wanted` is the saved model of the slot, `read` its classification from the wheel,
    // `fromStore` true when `wanted` was just loaded from the storage page (so the wheel is the stale side).
    //   ok       the wheel already shows it     restore  write the saved value to the game
    //   adopt    the player changed it: save what the wheel shows     skip  leave it alone
    function reconcileSlot(wanted, read, slot, fromStore) {
        if (read.kind === "empty" && slot === CONTEXTUAL_SLOT) return "skip";
        if (wanted.kind === "quad") {
            if (read.kind === "quad" && sameChildren(read.quad.children, wanted.quad.children)) return "ok";
            if (fromStore || (read.kind === "single" && read.id === RESET_PHRASE_ID) || read.kind === "unknown" || read.kind === "empty") return "restore";
            return "adopt";
        }
        if (wanted.kind === "single") {
            if (read.kind === "single" && (read.id === wanted.id || (read.ids && read.ids.includes(wanted.id)))) return "ok";
            return fromStore ? "restore" : "adopt";
        }
        return read.kind === "quad" || read.kind === "single" ? "adopt" : "skip";
    }

    const api = { SLOT_COUNT, CONTEXTUAL_SLOT, OPTIONS, REVERSED_SLOTS, isValidQuad, encodeQuad, decodeQuad, featuredPosition, setOption,
        setFeatured, startingQuad, sectorCenter, groupWheelEntries, buildIndex, classifySlot, serializeConfig, parseConfig,
        RESET_PHRASE_ID, reconcileSlot };
    if (typeof module !== "undefined" && module.exports) module.exports = api;
    else global.CW_CORE = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
