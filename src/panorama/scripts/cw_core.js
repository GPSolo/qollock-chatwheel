// Pure logic for the chatwheel settings. No Panorama calls: the same file runs in the game and in the Node tests.
//
// Vocabulary
//   data      CW_DATA: { base, capacity, pool: [{id, label, name}], phrases: [{id, label, name}] }
//   quad      { children: [a, b, c, d], featured }: four different pool positions in pool order, which are the four
//             sub-options of a sector (clockwise), and the index (0..3) of the one whose label the sector shows.
//             Every sub-option is a real phrase with the game's own id, so it is sent to other players. The sector
//             itself is a generated entry that only the local game knows: it is a title, not something to send.
//   parent id base + featured * C(capacity, 4) + a + C(b, 2) + C(c, 3) + C(d, 4), the id written to
//             ping_wheel_phrase_<slot>. It does not depend on the pool size, so a pool that only grows at the end
//             keeps every saved id meaning the same.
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

    function encodeQuad(data, quad) {
        if (!isValidQuad(data, quad)) return null;
        return data.base + quad.featured * choose(data.capacity, OPTIONS) + rank(quad.children);
    }

    function decodeQuad(data, id) {
        const span = choose(data.capacity, OPTIONS);
        let offset = id - data.base;
        if (!Number.isInteger(offset) || offset < 0 || offset >= OPTIONS * span) return null;
        const featured = Math.floor(offset / span);
        offset -= featured * span;
        const children = [0, 0, 0, 0];
        for (let k = OPTIONS; k >= 2; k--) {
            let top = data.capacity - 1;
            while (choose(top, k) > offset) top--;
            children[k - 1] = top;
            offset -= choose(top, k);
        }
        children[0] = offset;
        const quad = { children, featured };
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
    //   quad        four pool phrases in pool order and the one the sector shows, as this mod builds them: { quad, id }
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
            const featured = listed.indexOf(label);
            const quad = { children: positions, featured };
            const id = listed.length === OPTIONS ? encodeQuad(data, quad) : null;
            if (id !== null) return { kind: "quad", label, quad, id };
            return { kind: "nativeGroup", label, children: group.children.slice() };
        }
        if (label === "") return { kind: "empty", label };
        const ids = index.phraseByLabel.get(label) || [];
        if (ids.length === 0) return { kind: "unknown", label };
        return { kind: "single", label, id: ids[0], ids, ambiguous: ids.length > 1 };
    }

    const api = { SLOT_COUNT, CONTEXTUAL_SLOT, OPTIONS, REVERSED_SLOTS, isValidQuad, encodeQuad, decodeQuad, featuredPosition, setOption,
        setFeatured, startingQuad, sectorCenter, groupWheelEntries, buildIndex, classifySlot };
    if (typeof module !== "undefined" && module.exports) module.exports = api;
    else global.CW_CORE = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
