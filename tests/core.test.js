// Run: node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const core = require("../src/panorama/scripts/cw_core.js");

const names = ["Go Rat", "Split Push", "Go Farm", "Steal Farm", "Mid Boss is Here", "Take Mid Boss",
    "Retreat", "Yes", "No", "Thanks", "Good Job", "Sorry"];
const pool = names.map((name, i) => ({ id: 100 + i, label: "#" + name, name }));
const phrases = [...pool, { id: 1, label: "#Going In", name: "Going In" }, { id: 2, label: "#Dup", name: "Dup A" }, { id: 3, label: "#Dup", name: "Dup B" }];
const data = { base: 1000, capacity: 16, pool, phrases };
const localize = token => token.slice(1);
const index = core.buildIndex(data, localize);
const C4 = 16 * 15 * 14 * 13 / 24; // 1820
const quad = (children, featured = 0) => ({ children, featured });

test("ids follow base + shown*C(capacity,4) + a + C(b,2) + C(c,3) + C(d,4)", () => {
    assert.equal(core.encodeQuad(data, quad([0, 1, 2, 3])), 1000);               // the first set has rank 0
    assert.equal(core.encodeQuad(data, quad([0, 1, 2, 3], 3)), 1000 + 3 * C4);
    assert.equal(core.encodeQuad(data, quad([0, 1, 2, 4])), 1000 + 1);          // C(4,4) = 1
    assert.equal(core.encodeQuad(data, quad([2, 4, 7, 11], 1)), 1000 + C4 + 2 + 6 + 35 + 330);
});

test("the id does not depend on the pool size", () => {
    const small = { ...data, pool: pool.slice(0, 8) };
    assert.equal(core.encodeQuad(small, quad([1, 3, 5, 7], 2)), core.encodeQuad(data, quad([1, 3, 5, 7], 2)));
});

test("every valid quad round-trips and no two share an id", () => {
    const seen = new Set();
    let count = 0;
    for (let a = 0; a < 12; a++) for (let b = a + 1; b < 12; b++) for (let c = b + 1; c < 12; c++) for (let d = c + 1; d < 12; d++) {
        for (let featured = 0; featured < 4; featured++) {
            const q = quad([a, b, c, d], featured);
            const id = core.encodeQuad(data, q);
            assert.ok(!seen.has(id));
            seen.add(id);
            count++;
            assert.deepEqual(core.decodeQuad(data, id), q);
        }
    }
    assert.equal(count, 4 * 495); // 4 shown phrases x C(12,4) sets
    assert.equal(seen.size, count);
});

test("encode and decode reject anything that is not a valid quad", () => {
    assert.equal(core.encodeQuad(data, quad([0, 2, 1, 3])), null);      // not in pool order
    assert.equal(core.encodeQuad(data, quad([0, 1, 1, 3])), null);      // repeated
    assert.equal(core.encodeQuad(data, quad([0, 1, 2, 12])), null);     // outside the pool
    assert.equal(core.encodeQuad(data, quad([0, 1, 2])), null);
    assert.equal(core.encodeQuad(data, quad([0, 1, 2, 3], 4)), null);   // no such shown index
    assert.equal(core.encodeQuad(data, quad([0, 1, 2, 3], -1)), null);
    assert.equal(core.decodeQuad(data, 999), null);
    assert.equal(core.decodeQuad(data, 63), null);                      // a plain phrase id
    assert.equal(core.decodeQuad(data, 1.5), null);
    assert.equal(core.decodeQuad(data, 1000 + 4 * C4), null);
    assert.equal(core.decodeQuad(data, core.encodeQuad(data, quad([8, 9, 10, 11])) + 1), null); // children 0.. beyond the pool
});

test("setOption keeps the options in pool order and the sector on the same phrase", () => {
    const q = quad([1, 3, 5, 7], 2);                                    // the sector shows phrase 5
    assert.deepEqual(core.setOption(data, q, 0, 9), quad([3, 5, 7, 9], 1));   // replacing another option: still shows 5
    assert.deepEqual(core.setOption(data, q, 3, 0), quad([0, 1, 3, 5], 3));
    assert.deepEqual(core.setOption(data, q, 2, 4), quad([1, 3, 4, 7], 2));   // replacing the shown one: shows the new phrase
    assert.deepEqual(core.setOption(data, q, 1, 1), q);                       // already an option: nothing changes
    assert.equal(core.setOption(data, q, 1, 12), null);
    assert.equal(core.setOption(data, q, 1, -1), null);
    assert.notEqual(core.setOption(data, q, 1, 1), q);                        // a copy, not the same object
});

test("setOption never returns an invalid quad", () => {
    let q = core.startingQuad(data, 0);
    for (let step = 0; step < 500; step++) {
        const next = core.setOption(data, q, step % 4, (step * 7 + 3) % 12);
        if (next !== null) { assert.ok(core.isValidQuad(data, next), JSON.stringify([q, step, next])); q = next; }
    }
});

test("setFeatured only changes which option the sector shows", () => {
    assert.deepEqual(core.setFeatured(quad([1, 3, 5, 7], 0), 3), quad([1, 3, 5, 7], 3));
});

test("startingQuad uses the seed as an option and as the shown phrase", () => {
    assert.deepEqual(core.startingQuad(data, 3), quad([0, 1, 2, 3], 3));
    assert.deepEqual(core.startingQuad(data, 9), quad([0, 1, 2, 9], 3));
    assert.deepEqual(core.startingQuad(data, 0), quad([0, 1, 2, 3], 0));
    assert.deepEqual(core.startingQuad(data, undefined), quad([0, 1, 2, 3], 0));
    assert.deepEqual(core.startingQuad(data, -1), quad([0, 1, 2, 3], 0));
    assert.equal(core.featuredPosition(core.startingQuad(data, 9)), 9);
});

test("sector centres run clockwise from north", () => {
    assert.deepEqual(core.sectorCenter(0, 100), { x: 0, y: -100 });
    assert.deepEqual(core.sectorCenter(2, 100), { x: 100, y: 0 });
    assert.deepEqual(core.sectorCenter(4, 100), { x: 0, y: 100 });
    assert.equal(core.sectorCenter(6, 100).x, -100);
});

const wheel = [
    { depth: 0, label: "Go Farm" }, { depth: 1, label: "Go Rat" }, { depth: 1, label: "Go Farm" }, { depth: 1, label: "Take Mid Boss" }, { depth: 1, label: "Retreat" },
    { depth: 0, label: "Yes" }, { depth: 0, label: "Dup" }, { depth: 0, label: "" }, { depth: 0, label: "Mystery" },
    { depth: 0, label: "Push" }, { depth: 1, label: "Push Yellow" }, { depth: 1, label: "Push Blue" }, { depth: 1, label: "Push Green" },
    { depth: 0, label: "Going In" }, { depth: 0, label: "Retreat" },
];

test("wheel entries group into 8 sectors and classify", () => {
    const groups = core.groupWheelEntries(wheel);
    assert.equal(groups.length, 8);
    const kinds = groups.map(g => core.classifySlot(data, index, g));
    const expected = quad([0, 2, 5, 6], 1);
    assert.deepEqual(kinds[0], { kind: "quad", label: "Go Farm", quad: expected, id: core.encodeQuad(data, expected) });
    assert.equal(kinds[1].kind, "single");
    assert.equal(kinds[1].id, 107);
    assert.equal(kinds[2].kind, "single");
    assert.equal(kinds[2].ambiguous, true);
    assert.deepEqual(kinds[2].ids, [2, 3]);
    assert.equal(kinds[3].kind, "empty");
    assert.equal(kinds[4].kind, "unknown");
    assert.equal(kinds[5].kind, "nativeGroup");
    assert.deepEqual(kinds[5].children, ["Push Yellow", "Push Blue", "Push Green"]);
    assert.equal(kinds[6].id, 1);
});

test("a group with the wrong number of sectors is rejected", () => {
    assert.equal(core.groupWheelEntries(wheel.slice(0, 5)), null);
    assert.equal(core.groupWheelEntries([{ depth: 1, label: "x" }]), null);
});

test("a sector that is not four pool phrases in pool order showing one of them is not claimed as ours", () => {
    const kind = (label, children) => core.classifySlot(data, index, { label, children }).kind;
    const four = ["Go Rat", "Split Push", "Steal Farm", "Retreat"];
    assert.equal(kind("Split Push", four), "quad");
    assert.equal(kind("Retreat", four), "quad");
    assert.equal(kind("Yes", four), "nativeGroup");                                              // shows none of them
    assert.equal(kind("Go Rat", ["Split Push", "Go Rat", "Steal Farm", "Retreat"]), "nativeGroup");   // not in pool order
    assert.equal(kind("Go Rat", ["Go Rat", "Go Rat", "Steal Farm", "Retreat"]), "nativeGroup");       // repeated
    assert.equal(kind("Go Rat", ["Go Rat", "Split Push", "Nope", "Retreat"]), "nativeGroup");
    assert.equal(kind("Go Rat", ["Go Rat", "Split Push", "Steal Farm"]), "nativeGroup");              // three: not ours
});

test("a pool label shared by two phrases cannot be decoded", () => {
    const shared = { ...data, pool: [...pool.slice(0, 3), { id: 999, label: "#Go Rat", name: "Rat twin" }, ...pool.slice(4, 8)], phrases: [] };
    const sharedIndex = core.buildIndex(shared, localize);
    assert.equal(core.classifySlot(shared, sharedIndex, { label: "Split Push", children: ["Go Rat", "Split Push", "Go Farm", "Steal Farm"] }).kind, "nativeGroup");
});

test("the lower sectors report their sub-options in reverse, and are decoded accordingly", () => {
    const four = ["Go Rat", "Split Push", "Steal Farm", "Retreat"];
    const upright = { label: "Split Push", children: four };
    const reversed = { label: "Split Push", children: four.slice().reverse() };
    const expected = core.encodeQuad(data, { children: [0, 1, 3, 6], featured: 1 });
    for (const slot of [0, 1, 2, 6, 7]) {
        assert.equal(core.classifySlot(data, index, upright, slot).id, expected, "slot " + slot);
        assert.equal(core.classifySlot(data, index, reversed, slot).kind, "nativeGroup", "slot " + slot);
    }
    for (const slot of [3, 4, 5]) {
        assert.equal(core.classifySlot(data, index, reversed, slot).id, expected, "slot " + slot);
        assert.equal(core.classifySlot(data, index, upright, slot).kind, "nativeGroup", "slot " + slot);
    }
    assert.deepEqual(core.REVERSED_SLOTS, [3, 4, 5]);
});
