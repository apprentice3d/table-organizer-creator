// The desk planning (seams and bridges) and the print layout: plain arithmetic, no kernel. Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canPlace, seams, planBridges, joinedGroups } from '../src/geometry/layout.js';
import { printLayout, bedScenes } from '../src/geometry/orient.js';

const m = (id, x, y, w, d) => ({ id, x, y, w, d });

test('modules overlap when they share a cell, not when they touch', () => {
    const a = m(1, 0, 0, 2, 3);
    assert.equal(canPlace(m(2, 2, 0, 1, 3), [a]), true);
    assert.equal(canPlace(m(2, 1, 2, 2, 2), [a]), false);
});

test('two modules side by side: one seam, two bridges at the ends of the shared edge', () => {
    const { bridges, seams: list, extraHoles } = planBridges([m(1, 0, 0, 2, 3), m(2, 2, 0, 2, 3)]);
    assert.equal(list.length, 1);
    assert.equal(bridges.length, 2);
    assert.deepEqual(bridges.map((b) => [b.kind, b.g]), [[2, [2, 0]], [2, [2, 3]]]);
    assert.equal(extraHoles.get(1).length + extraHoles.get(2).length, 0); // the corners are enough
});

test('a small module against a bigger one: the bigger one gets the holes at the junction', () => {
    // A 1-deep module behind the middle of a 3-wide one
    const { bridges, extraHoles } = planBridges([m(1, 0, 0, 3, 2), m(2, 1, 2, 1, 1)]);
    assert.equal(bridges.length, 2);
    assert.ok(bridges.every((b) => b.kind === 2));
    assert.deepEqual(extraHoles.get(1).map((h) => h.key).sort(), ['1,2,1,-1', '2,2,-1,-1']);
    assert.equal(extraHoles.get(2).length, 0);
});

test('four modules meeting at a point: one 4-hole bridge, in their corner holes', () => {
    const modules = [m(1, 0, 0, 2, 2), m(2, 2, 0, 2, 2), m(3, 0, 2, 2, 2), m(4, 2, 2, 2, 2)];
    const { bridges, extraHoles } = planBridges(modules);
    const centre = bridges.find((b) => b.g[0] === 2 && b.g[1] === 2);
    assert.equal(centre.kind, 4);
    assert.equal([...extraHoles.values()].flat().length, 0);
    const holes = bridges.flatMap((b) => b.holes.map((h) => `${h.id}:${h.key}`));
    assert.equal(new Set(holes).size, holes.length); // a hole takes one bridge
    assert.equal(joinedGroups(modules, bridges), 1);
});

test('three modules meeting at a point: one L, with 3 holes', () => {
    // Two side by side, and one in front... behind the left one
    const modules = [m(1, 0, 0, 2, 2), m(2, 2, 0, 2, 2), m(3, 0, 2, 2, 2)];
    const { bridges, seams: list } = planBridges(modules);
    const l = bridges.find((b) => b.g[0] === 2 && b.g[1] === 2);
    assert.equal(l.kind, 3);
    assert.deepEqual(l.holes.map((h) => h.id).sort(), [1, 2, 3]);
    assert.ok(list.every((s) => s.bridges > 0), 'every seam joined');
});

test('with 2-hole bridges only, four modules at a point get two straight bridges there', () => {
    const modules = [m(1, 0, 0, 2, 2), m(2, 2, 0, 2, 2), m(3, 0, 2, 2, 2), m(4, 2, 2, 2, 2)];
    const { bridges } = planBridges(modules, { maxHoles: 2 });
    const there = bridges.filter((b) => b.g[0] === 2 && b.g[1] === 2);
    assert.equal(there.length, 2);
    assert.ok(there.every((b) => b.kind === 2));
});

test('a hole a bridge can’t reach is skipped, and the next candidate is used', () => {
    const blockEnds = (module, hole) => !(module.id === 2 && hole.j === 0); // module 2's front holes are blocked
    const { bridges } = planBridges([m(1, 0, 0, 2, 3), m(2, 2, 0, 2, 3)], { reach: blockEnds });
    assert.ok(bridges.length >= 1);
    assert.ok(bridges.every((b) => b.holes.every((h) => h.id !== 2 || h.hole.j !== 0)));
});

test('seams list every touching pair, along x and along y', () => {
    const list = seams([m(1, 0, 0, 1, 1), m(2, 1, 0, 1, 1), m(3, 0, 1, 2, 1)]);
    assert.deepEqual(list.map((s) => `${s.a.id}-${s.b.id}:${s.along}`).sort(), ['1-2:x', '1-3:y', '2-3:y']);
});

test('as printed, parts lie on beds: inside them, none overlapping, a part too big gets its own bed', () => {
    const part = (key, w, d, n, print = [0, 0, 0]) => ({
        key, name: key, print, instances: Array.from({ length: n }, () => [0, 0, 0]),
        mesh: { positions: new Float32Array([0, 0, 0, w, 0, 0, 0, d, 10, w, d, 10]), indices: new Uint32Array([0, 1, 2, 1, 3, 2]), bounds: { min: [0, 0, 0], max: [w, d, 10] } },
    });
    const { parts, beds } = printLayout([part('big', 300, 100, 1), part('module', 125, 125, 5), part('keeper', 12, 12, 8)], { bedWidth: 256, bedDepth: 256 });
    assert.ok(beds.some((b) => b.oversize));
    const boxes = parts.flatMap((p) => p.instances.map(([x, y], i) => ({ bed: p.beds[i], x0: x + p.mesh.bounds.min[0], y0: y + p.mesh.bounds.min[1], x1: x + p.mesh.bounds.max[0], y1: y + p.mesh.bounds.max[1], big: p.name === 'big' })));
    for (const b of boxes) {
        if (b.big) continue;
        const bed = beds[b.bed];
        assert.ok(b.x0 >= bed.x - 1e-6 && b.x1 <= bed.x + bed.width + 1e-6 && b.y0 >= bed.y - 1e-6 && b.y1 <= bed.y + bed.depth + 1e-6);
    }
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
        const [a, b] = [boxes[i], boxes[j]];
        assert.ok(a.x1 <= b.x0 + 1e-6 || b.x1 <= a.x0 + 1e-6 || a.y1 <= b.y0 + 1e-6 || b.y1 <= a.y0 + 1e-6, `${i} and ${j} overlap`);
    }
    assert.equal(bedScenes({ parts, beds }).reduce((n, b) => n + b.parts.reduce((k, p) => k + p.instances.length, 0), 0), 14);
});
