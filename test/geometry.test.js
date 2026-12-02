// The parts are valid solids, the connector works (in, turn, locked), and a desk's parts don't collide. Run with:
// npm test
import './setup.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from '../src/geometry/kernel.js';
import { SPEC, HOLE_OFFSET, baseSize } from '../src/geometry/spec.js';
import { MODULES, buildModule, moduleContext } from '../src/geometry/modules.js';
import { dockLayout } from '../src/geometry/docks.js';
import { box } from '../src/geometry/shapes.js';
import { bridgeSolid, holeCutter, linkSolid, keeperSolid, keeperTurn } from '../src/geometry/connector.js';
import { deskScene, moduleScene, connectorScene } from '../src/geometry/scenes.js';

const H = SPEC.base.height;
const near = (a, b, tolerance = 0.02) => assert.ok(Math.abs(a - b) <= tolerance, `${a} is not ${b}`);

test('every module, with its defaults, is one valid solid of the right footprint', () => {
    build(() => {
        for (const type of Object.keys(MODULES).filter((t) => t !== 'custom')) { // the custom model needs a model (custom.test.js)
            const { solid, p } = buildModule(type, {});
            assert.equal(solid.status(), 'NoError', type);
            assert.equal(solid.decompose().length, 1, `${type}: one piece`);
            const { min, max } = solid.boundingBox();
            const [W, D] = baseSize(p.w, p.d);
            near(max[0] - min[0], W);
            near(max[1] - min[1], D);
            near(min[2], 0);
        }
    });
});

test('a module has a keyed hole at each corner, 11.5 mm in from both edges', () => {
    const { holes, info } = moduleScene({ type: 'tray', params: {} });
    assert.equal(info.holes, 4);
    const [W, D] = baseSize(2, 3);
    for (const h of holes) {
        near(W / 2 - Math.abs(h.x), SPEC.hole.inset);
        near(D / 2 - Math.abs(h.y), SPEC.hole.inset);
    }
});

test('the bridges (2, 3 and 4 holes) and the keeper are one solid each', () => {
    build(() => {
        for (const solid of [linkSolid(2), linkSolid(3), linkSolid(4), keeperSolid()]) {
            assert.equal(solid.status(), 'NoError');
            assert.equal(solid.decompose().length, 1);
        }
    });
});

test('a keeper drops in along its slot, turns a quarter turn freely, and then can’t be pulled out', () => {
    build(() => {
        const { solid: base, holes } = buildModule('gridfinity', { sockets: false, w: 1, d: 1 });
        const h = holes.find((x) => x.i === 0 && x.j === 0); // front-left: a bridge from the left neighbour
        const bridge = bridgeSolid().translate([h.x - HOLE_OFFSET, h.y, SPEC.base.height - SPEC.bridge.recess]); // sunk in its recess
        const fixed = base.add(bridge);
        const keeper = (angle, dz = 0) => keeperSolid().rotate([0, 0, angle]).translate([h.x, h.y, dz]);
        const overlap = (a, b) => a.intersect(b).volume();
        let worst = 0;
        for (let dz = 0; dz <= 25; dz += 0.5) worst = Math.max(worst, overlap(fixed, keeper(h.angle, dz)));
        assert.ok(worst < 0.01, `in: ${worst} mm³ of collision`);
        for (let a = 0; a <= 90; a += 5) worst = Math.max(worst, overlap(fixed, keeper(h.angle + a)));
        assert.ok(worst < 0.01, `turning: ${worst} mm³ of collision`);
        const locked = overlap(fixed, keeper(keeperTurn(h), 2));
        assert.ok(locked > 5, `locked, pulled up 2 mm: only ${locked} mm³ in the way`);
        // A keeper turned back along the slot comes out
        assert.ok(overlap(fixed, keeper(h.angle, 2)) < 0.01);
    });
});

for (const [label, joining] of [['2, 3 and 4-hole bridges', 'combined'], ['2-hole bridges only', 'pairs']]) test(`a desk joined side by side and front to back, with ${label}: nothing collides`, () => {
    const scene = deskScene({
        joining,
        modules: [
            { id: 1, type: 'tray', x: 0, y: 0, params: { w: 2, d: 3 } },
            { id: 2, type: 'gridfinity', x: 2, y: 0, params: { sockets: false, w: 1, d: 3 } },
            { id: 5, type: 'gridfinity', x: 3, y: 3, params: { sockets: false, w: 2, d: 2 } }, // behind the cup: four modules meet at (3, 3)
            { id: 3, type: 'cup', x: 3, y: 0, params: { w: 2, d: 3 } },
            { id: 4, type: 'tray', x: 0, y: 3, params: { w: 3, d: 2, height: 15 } }, // a T junction behind
        ],
    });
    assert.equal(scene.info.pieces, 1);
    if (joining === 'combined') {
        assert.equal(scene.info.unjoined, 0);
        assert.ok(scene.info.bridgeKinds[3] >= 1, 'an L where three modules meet');
        assert.equal(scene.info.bridgeKinds[4], 1, 'a square where four meet');
    } else {
        assert.equal(scene.info.bridgeKinds[3] + scene.info.bridgeKinds[4], 0);
    }
    build(({ Manifold, Mesh }) => {
        const placed = [];
        for (const part of scene.parts) {
            const mesh = new Mesh({ numProp: 3, vertProperties: part.mesh.positions, triVerts: part.mesh.indices });
            mesh.merge();
            const solid = new Manifold(mesh);
            for (const [x, y, z, turn = 0] of part.instances) placed.push({ name: part.name, solid: solid.rotate([0, 0, turn]).translate([x, y, z]) });
            solid.delete();
        }
        for (let i = 0; i < placed.length; i++) {
            for (let j = i + 1; j < placed.length; j++) {
                const v = placed[i].solid.intersect(placed[j].solid).volume();
                assert.ok(v < 0.075, `${placed[i].name} and ${placed[j].name} collide: ${v} mm³`);
            }
        }

    });
});

test('the connector page: coupons, a 2, 3 and 4-hole bridge, a corner cap and keepers', () => {
    const scene = connectorScene();
    assert.deepEqual(scene.parts.map((p) => [p.name, p.instances.length]), [
        ['Fit coupon, left', 3], ['Fit coupon, right', 4], ['Fit coupon, back left', 2], ['Fit coupon, back right', 1],
        ['Corner cap', 1], ['Bridge, 2 holes', 1], ['Bridge, 3 holes (L)', 1], ['Bridge, 4 holes', 1], ['Keeper', 10],
    ]);
    const ids = scene.parts.flatMap((p) => p.ids);
    assert.equal(new Set(ids).size, ids.length, 'every coupon has its own id');
    // A bridge of 3 or 4 holes sits at the point its coupons meet at: the keepers around it are on its holes
    for (const [key, holes] of [['bridge-3', 3], ['bridge-4', 4]]) {
        const bridge = scene.parts.find((p) => p.key === key).instances[0];
        const keepers = scene.parts.find((p) => p.key === 'keeper').instances.filter(([x, y]) => Math.hypot(x - bridge[0], y - bridge[1]) < 30);
        assert.equal(keepers.length, holes, key);
        for (const [x, y] of keepers) near(Math.hypot(x - bridge[0], y - bridge[1]), HOLE_OFFSET * Math.SQRT2, 0.05);
    }
});

test('the dock: the backrest sits in its slot, lifts out along its slope, and a device fits in front of it', () => {
    build(() => {
        for (const type of ['dock', 'tablet']) {
            const { solid: dock, extras, p } = buildModule(type, {});
            const backrest = extras[0].solid;
            const overlap = (a, b) => a.intersect(b).volume();
            assert.ok(overlap(dock, backrest) < 0.075, `${type}: the backrest collides with the dock`);
            // Lifting it out along its slope: never through the dock
            const lean = (p.lean * Math.PI) / 180;
            let worst = 0;
            for (let s = 0; s <= 20; s += 1) worst = Math.max(worst, overlap(dock, backrest.translate([0, s * Math.sin(lean), s * Math.cos(lean)])));
            assert.ok(worst < 0.075, `${type}: the backrest catches when lifted out (${worst} mm³)`);
            // ...but it can't slide down or forward: it rests in the slot
            assert.ok(overlap(dock, backrest.translate([0, 0, -1])) > 1, `${type}: the backrest isn't held`);
            // The device: a box leaning against the backrest's front face, its bottom on the pads, in front of the lips
            const { t, v0, place } = dockLayout(p, moduleContext(p));
            const [u0, u1] = [p.deviceOffset - p.deviceWidth / 2, p.deviceOffset + p.deviceWidth / 2];
            const device = place(box(u0, v0 + 0.05, t + 0.05, u1, v0 + p.deviceHeight, t + p.deviceThickness));
            assert.ok(overlap(device, dock) < 0.075, `${type}: the device collides with the dock`);
            assert.ok(overlap(device, backrest) < 0.075, `${type}: the device collides with the backrest`);
            // It rests on the pads: 1 mm lower, it would sink into them
            assert.ok(overlap(device.translate([0, 0, -1]), dock) > 1, `${type}: the device doesn't rest on the pads`);
        }
    });
});

test('the backrest prints flat with nothing hanging: its tongue lies on the bed, not above it', () => {
    // The tongue once sat 0.6 mm back from the plate's back face, so printed flat it hung 0.6 mm above the bed and needed support
    build(() => {
        for (const type of ['dock', 'tablet']) {
            const { extras } = buildModule(type, {});
            const flat = extras[0].solid.rotate(extras[0].print);
            const z0 = flat.boundingBox().min[2];
            const footprint = (from, to) => flat.intersect(box(-500, -500, z0 + from, 500, 500, z0 + to)).volume() / (to - from);
            // What touches the bed (the first 0.4 mm) is as wide as what stands just above it, the tongue included: the plate's bottom
            // edge is cut on a slope, so a little more stands above, nowhere near the tongue's area
            const tongue = (footprint(0.7, 1.1) - footprint(0, 0.4));
            assert.ok(tongue < 60, `${type}: ${tongue.toFixed(0)} mm² of the backrest hangs above the bed`);
        }
    });
});

test('decorations: every style on every decorated module stays one valid solid, and leaves the holes usable', () => {
    build(() => {
        const svg = { polygons: [[[0, 0], [10, 0], [5, 9]], [[3, 2], [7, 2], [5, 5]]], box: [0, 0, 10, 9] };
        for (const type of ['tray', 'cup', 'card', 'dock']) {
            for (const deco of ['knot', 'ogham', 'text', 'dots', 'chevrons', 'svg']) {
                const { solid, extras, holes } = buildModule(type, { deco, decoFrame: true, decoText: 'Ogham stones', decoSvg: svg });
                for (const s of [solid, ...extras.map((e) => e.solid)]) {
                    assert.equal(s.status(), 'NoError', `${type} ${deco}`);
                    assert.equal(s.decompose().length, 1, `${type} ${deco}: one piece`);
                }
                assert.ok(holes.every((h) => h.drilled), `${type} ${deco}: a corner hole is blocked`);
            }
        }
    });
});

test('Ogham: letters to strokes, NG as one letter, X as C S, spaces between words', async () => {
    const { oghamLetters } = await import('../src/geometry/decor.js');
    assert.deepEqual(oghamLetters('Bang x'), [['r', 1], ['v', 1], ['d', 3], 'space', ['l', 4], ['r', 4]]);
});

test('honeycomb pockets under any base: one valid solid, lighter, the same outside, clear of the holes and cuts', () => {
    build(() => {
        for (const type of Object.keys(MODULES).filter((t) => t !== 'custom')) { // the custom model needs a model (custom.test.js)
            const params = { w: Math.max(2, MODULES[type].defaults.w), d: Math.max(2, MODULES[type].defaults.d) };
            const plain = buildModule(type, params);
            const honey = buildModule(type, { ...params, baseHoneycomb: true });
            assert.equal(honey.solid.status(), 'NoError', type);
            assert.equal(honey.solid.decompose().length, 1, `${type}: one piece`);
            assert.ok(honey.solid.volume() < plain.solid.volume() - 3000, `${type}: lighter (${honey.solid.volume()} of ${plain.solid.volume()})`);
            const [a, b] = [plain.solid.boundingBox(), honey.solid.boundingBox()];
            for (const k of [0, 1, 2]) { near(a.min[k], b.min[k]); near(a.max[k], b.max[k]); }
            // What the pockets took out stays 1 mm clear of every hole drilled in the module
            const removed = plain.solid.subtract(honey.solid);
            for (const h of honey.holes.filter((hole) => hole.drilled)) {
                assert.ok(removed.intersect(holeCutter(h.x, h.y, h.angle, 1)).volume() < 0.01, `${type}: pockets beside a hole`);
            }
        }
    });
});

test('honeycomb walls on a tray and a cup: valid, lighter, a decorated front, the rim and the base left whole', () => {
    build(() => {
        for (const type of ['tray', 'cup']) {
            const plain = buildModule(type, {});
            const honey = buildModule(type, { wallHoneycomb: true });
            assert.equal(honey.solid.status(), 'NoError', type);
            assert.equal(honey.solid.decompose().length, 1, `${type}: one piece`);
            assert.ok(honey.solid.volume() < plain.solid.volume() - 500, `${type}: lighter (${honey.solid.volume()} of ${plain.solid.volume()})`);
            // What the holes took out, measured by volume in a few regions (not a bounding box: a difference of two
            // near-identical solids leaves slivers of no volume anywhere)
            const taken = (solid, region) => plain.solid.subtract(solid).intersect(region).volume();
            const top = H + plain.p.height;
            // The front wall: the first 8 mm above the front of everything that stands on the base
            const frontY = plain.solid.intersect(box(-100, -100, H + 1, 100, 100, 300)).boundingBox().min[1];
            const front = box(-100, frontY - 1, H, 100, frontY + 8, 300);
            assert.ok(taken(honey.solid, front) < 0.5, `${type}: a decorated front stays whole`);
            assert.ok(taken(honey.solid, box(-100, -100, top - 3.9, 100, 100, 200)) < 0.5, `${type}: the rim stays whole`);
            assert.ok(taken(honey.solid, box(-100, -100, 0, 100, 100, H + 2)) < 0.5, `${type}: the base stays whole`);
            // Without a decoration, the front gets holes too
            const open = buildModule(type, { wallHoneycomb: true, deco: 'none', decoFrame: false });
            const bare = buildModule(type, { deco: 'none', decoFrame: false });
            assert.ok(bare.solid.subtract(open.solid).intersect(front).volume() > 20, `${type}: an undecorated front has holes`);
        }
    });
});

test('a honeycomb backrest, on a phone and a tablet dock: one valid part, lighter, the decoration whole', () => {
    build(() => {
        for (const type of ['dock', 'tablet']) {
            const part = (extra) => buildModule(type, extra).extras[0].solid;
            const plain = part({});
            const honey = part({ restHoneycomb: true });
            assert.equal(honey.status(), 'NoError', type);
            assert.equal(honey.decompose().length, 1, `${type}: one piece`);
            assert.ok(honey.volume() < plain.volume() * 0.85, `${type}: lighter (${honey.volume()} of ${plain.volume()})`);
            const [a, b] = [plain.boundingBox(), honey.boundingBox()];
            for (const k of [0, 1, 2]) { near(a.min[k], b.min[k]); near(a.max[k], b.max[k]); }
            // The decoration is what the plain backrest has over a bare one: none of it is taken
            const relief = plain.subtract(part({ deco: 'none', decoFrame: false }));
            assert.ok(relief.volume() > 20, `${type}: it is decorated`);
            assert.ok(plain.subtract(honey).intersect(relief).volume() < 0.5, `${type}: the decoration stays whole`);
            // The base and its slot are valid with it
            assert.equal(buildModule(type, { restHoneycomb: true }).solid.status(), 'NoError');
        }
    });
});

test('Text: capitals, no accents, spaces collapsed, unknown marks dropped', async () => {
    const { textGlyphs } = await import('../src/geometry/font.js');
    const names = (text) => textGlyphs(text).map((g) => (g === 'space' ? ' ' : g.w));
    assert.equal(textGlyphs('  Hé  llo ').length, 6); // H E space L L O
    assert.deepEqual(names('i l'), [2, ' ', 4]);
    assert.equal(textGlyphs('A~B#').length, 2);
    assert.equal(textGlyphs('').length, 0);
});

test('Text: side by side on a wide panel, one letter per row (first on top) on a tall narrow one, nothing if too long', async () => {
    const { textShape, rectRegion } = await import('../src/geometry/decor.js');
    build(() => {
        const wide = textShape({ x0: 0, y0: 0, x1: 140, y1: 30 }, 'PHONE').bounds();
        assert.ok(wide.max[0] - wide.min[0] > 2.5 * (wide.max[1] - wide.min[1]), 'along');
        const rect = { x0: 0, y0: 0, x1: 28, y1: 140 };
        const tall = textShape(rect, 'PHONE').bounds();
        assert.ok(tall.max[1] - tall.min[1] > 2.5 * (tall.max[0] - tall.min[0]), 'stacked');
        // "IL": the I (narrow) is on top, the L (wide) under it
        const il = textShape(rect, 'IL');
        const width = (shape) => { const b = shape.bounds(); return b.max[0] - b.min[0]; };
        const mid = (il.bounds().min[1] + il.bounds().max[1]) / 2;
        const top = il.intersect(rectRegion({ x0: -50, x1: 100, y0: mid, y1: 500 })), bottom = il.intersect(rectRegion({ x0: -50, x1: 100, y0: -500, y1: mid }));
        assert.ok(width(top) < width(bottom) - 3, `the I is above the L (${width(top)} vs ${width(bottom)})`);
        // Strokes at least 1.2 mm; everything inside the panel
        for (const [r, text] of [[rect, 'PHONE'], [{ x0: 0, y0: 0, x1: 60, y1: 20 }, 'Hi!']]) {
            const b = textShape(r, text).bounds();
            assert.ok(b.min[0] >= r.x0 - 0.01 && b.max[0] <= r.x1 + 0.01 && b.min[1] >= r.y0 - 0.01 && b.max[1] <= r.y1 + 0.01, `${text} fits`);
        }
        assert.equal(textShape({ x0: 0, y0: 0, x1: 40, y1: 10 }, 'A'.repeat(30)), null, 'too long');
    });
});
