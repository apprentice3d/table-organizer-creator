// The custom model: reading an STL, splitting it into bodies, fitting a base, and building the module. Run with: npm test
import './setup.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build, kernel } from '../src/geometry/kernel.js';
import { SPEC, baseSize } from '../src/geometry/spec.js';
import { parseStl, splitBodies } from '../src/geometry/stl.js';
import { fitCells, registerModel } from '../src/geometry/custom.js';
import { MODULES, buildModule, adjustParams } from '../src/geometry/modules.js';
import { moduleScene } from '../src/geometry/scenes.js';

/** A binary STL of boxes [x, y, z, w, d, h] (12 triangles each). */
function stlOf(boxes) {
    const buffer = new ArrayBuffer(84 + boxes.length * 12 * 50);
    const view = new DataView(buffer);
    view.setUint32(80, boxes.length * 12, true);
    let o = 84;
    for (const [x, y, z, w, d, h] of boxes) {
        const c = (i) => [x + (i & 1) * w, y + ((i >> 1) & 1) * d, z + ((i >> 2) & 1) * h];
        const faces = [[0, 2, 3], [0, 3, 1], [4, 5, 7], [4, 7, 6], [0, 1, 5], [0, 5, 4], [2, 6, 7], [2, 7, 3], [0, 4, 6], [0, 6, 2], [1, 3, 7], [1, 7, 5]];
        for (const f of faces) {
            o += 12;
            for (const i of f) for (const v of c(i)) { view.setFloat32(o, v, true); o += 4; }
            o += 2;
        }
    }
    return buffer;
}

test('an STL with two boxes splits into two bodies, biggest first, welded and sized', () => {
    const bodies = splitBodies(parseStl(stlOf([[0, 0, 0, 10, 20, 30], [100, 0, 0, 5, 5, 5]])));
    assert.equal(bodies.length, 2);
    assert.deepEqual(bodies[0].size.map(Math.round), [10, 20, 30]);
    assert.equal(bodies[0].triangles, 12);
    assert.equal(bodies[0].positions.length / 3, 8, 'the eight corners are shared');
    assert.ok(Math.abs(bodies[0].volume - 6000) < 1e-3);
    assert.throws(() => parseStl(new TextEncoder().encode('hello').buffer), /not an STL/);
});

test('an ASCII STL reads the same as a binary one', () => {
    const ascii = 'solid t\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid t\n';
    assert.deepEqual([...parseStl(new TextEncoder().encode(ascii).buffer)], [0, 0, 0, 1, 0, 0, 0, 1, 0]);
});

test('fitCells: carries the model, and keeps every corner joinable', () => {
    for (const size of [[140, 85, 18], [60, 60, 10], [100, 30, 10], [200, 50, 10]]) {
        const [w, d] = fitCells(size, { margin: 2 });
        const [W, D] = baseSize(w, d);
        assert.ok(size[0] + 4 <= W && size[1] + 4 <= D, `${size}: ${w}×${d}`);
    }
    // 140 × 85: 4 × 3 cells would clip the corner holes' zones, so a wider or deeper base
    const [w, d] = fitCells([140, 85, 18]);
    assert.ok(w * d >= 15);
    // turned a quarter, the footprint swaps
    assert.deepEqual(fitCells([200, 50, 10], { turn: 90 }), fitCells([50, 200, 10]));
    assert.equal(fitCells([900, 900, 10]), null);
});

test('a custom module: the model on a base that grows, one solid, with its holes', () => {
    build(() => {
        const { Manifold } = kernel();
        const slab = Manifold.cube([140, 85, 18], true).translate([500, 500, 9]); // off the origin: it is centred for us
        const mesh = slab.getMesh();
        registerModel('slab', { positions: Float32Array.from(mesh.vertProperties), indices: Uint32Array.from(mesh.triVerts) });
        const model = { id: 'slab', name: 'Slab', size: [140, 85, 18] };
        const params = adjustParams('custom', { ...MODULES.custom.defaults, model, turn: 0, scale: 100, margin: 2, sink: 0.4, autoFit: true, w: 1, d: 1, band: true }, 'model');
        assert.ok(params.w >= 4 && params.d >= 3, `${params.w}×${params.d}`);
        const { solid, holes } = buildModule('custom', params);
        assert.equal(solid.status(), 'NoError');
        assert.equal(solid.decompose().length, 1);
        const { min, max } = solid.boundingBox();
        const [W, D] = baseSize(params.w, params.d);
        assert.ok(Math.abs(max[0] - min[0] - W) < 0.02 && Math.abs(max[1] - min[1] - D) < 0.02, 'the base sets the footprint');
        assert.ok(Math.abs(max[2] - (SPEC.base.height - 0.4 + 18)) < 0.02, 'the model sits on the base');
        assert.equal(holes.filter((h) => h.drilled).length, 4, 'every corner can be joined');
    });
});

test('a custom module without a model, or too big for its base, says what to do', () => {
    registerModel('big', { positions: new Float32Array(9), indices: new Uint32Array(3) });
    assert.throws(() => moduleScene({ type: 'custom', params: {} }), /Choose a model first/);
    assert.throws(() => moduleScene({ type: 'custom', params: { model: { id: 'big', name: 'Big', size: [200, 85, 10] }, w: 2, d: 2 } }), /too big for 2 × 2 cells: use at least/);
    assert.throws(() => moduleScene({ type: 'custom', params: { model: { id: 'nope', name: 'Gone', size: [10, 10, 10] }, w: 2, d: 2 } }), /not loaded/);
});

// ---- The Gridfinity plate ----
import { box, roundedRectPoints } from '../src/geometry/shapes.js';
import { socketCells, binCount, plateCeiling } from '../src/geometry/gridfinity.js';

test('the Gridfinity plate: a socket in every cell but the corners, the corners flat, the holes drilled', () => {
    assert.equal(binCount(5, 3), 11);
    assert.equal(binCount(3, 2), 2);
    assert.equal(binCount(2, 2), 0);
    assert.deepEqual(socketCells(3, 1), [{ i: 1, j: 0, x: 0, y: 0 }]);
    build(() => {
        const { solid, holes, p } = buildModule('gridfinity', {});
        assert.equal(solid.status(), 'NoError');
        assert.equal(solid.decompose().length, 1);
        const H = SPEC.base.height;
        const empty = (x, y, z0, z1) => solid.intersect(box(x - 15, y - 15, z0, x + 15, y + 15, z1)).volume();
        const [W, D] = baseSize(p.w, p.d);
        // the centre cell (2, 1) is hollow from 0.1 mm below the top down to the socket floor, but solid under it
        assert.ok(empty(0, 0, H - 4, H) < 1e-3, 'the socket is open');
        assert.ok(empty(0, 0, H - 6, H - 4.7) > 0.999 * 30 * 30 * 1.3, 'solid under the socket');
        // the front-left corner cell keeps its flat top
        const cx = -W / 2 + 21, cy = -D / 2 + 21;
        assert.ok(solid.intersect(box(cx - 3, cy - 3, H - 1, cx + 3, cy + 3, H + 1)).volume() > 0.9 * 6 * 6 * 1, 'the corner is flat');
        assert.equal(holes.filter((h) => h.drilled).length, 4);
    });
});

test('the Gridfinity plate with magnets and honeycomb pockets: pockets stay below the sockets and magnets', () => {
    build(() => {
        const plain = buildModule('gridfinity', {}).solid;
        const magnets = buildModule('gridfinity', { magnets: true }).solid;
        const both = buildModule('gridfinity', { magnets: true, baseHoneycomb: true }).solid;
        assert.ok(magnets.volume() < plain.volume() - 4 * 11 * 50 * 0.9, 'a pocket for 4 magnets per socket');
        assert.equal(both.status(), 'NoError');
        assert.equal(both.decompose().length, 1);
        assert.ok(both.volume() < magnets.volume() - 5000, 'lighter');
        const ceiling = plateCeiling(SPEC.base.height, true);
        // above the ceiling the plate is what it was without pockets
        const above = box(-200, -200, ceiling + 0.01, 200, 200, SPEC.base.height + 1);
        assert.ok(Math.abs(both.intersect(above).volume() - magnets.intersect(above).volume()) < 1, 'pockets stay under the ceiling');
    });
});

test('a Gridfinity bin foot (41.5 mm, 0.8 + 1.8 + 2.15 mm) sits in a socket without touching the plate, and nearly fills it', () => {
    build(() => {
        const { Manifold } = kernel();
        const { solid } = buildModule('gridfinity', {});
        const H = SPEC.base.height;
        const z0 = H - 4.65; // the foot (4.75 mm) stands on the socket's floor, 0.1 mm proud of the plate
        const ring = (inset, z) => roundedRectPoints(41.5 - 2 * inset, 41.5 - 2 * inset, 3.75 - inset).map(([x, y]) => [x, y, z]);
        const foot = Manifold.hull([...ring(2.95, z0), ...ring(2.15, z0 + 0.8), ...ring(2.15, z0 + 2.6), ...ring(0, z0 + 4.75)]);
        const touching = solid.intersect(foot).volume();
        assert.ok(touching < 1, `${touching.toFixed(2)} mm³ of the foot are inside the plate`);
        // and the socket is not much bigger than the foot: its room minus the foot is a thin film
        const room = box(-21, -21, z0, 21, 21, H + 0.1).subtract(solid).volume() - foot.volume();
        assert.ok(room < 0.12 * foot.volume(), `${room.toFixed(0)} mm³ of play around a ${foot.volume().toFixed(0)} mm³ foot`);
    });
});

import { deskScene } from '../src/geometry/scenes.js';
test('a Gridfinity plate joins its neighbours by the corner holes, in the desk', () => {
    const scene = deskScene({ joining: 'combined', modules: [
        { id: 1, type: 'gridfinity', x: 0, y: 0, params: { w: 5, d: 3 } },
        { id: 2, type: 'tray', x: 5, y: 0, params: { w: 2, d: 3 } },
    ] });
    assert.equal(scene.info.unjoined, 0, 'the seam is bridged');
    assert.ok(scene.info.bridges >= 1);
});

test('Gridfinity feet: a foot per cell, a gap between them, the same top, and a foot that fits a Gridfinity socket', () => {
    build(() => {
        const H = SPEC.base.height;
        const plain = buildModule('gridfinity', { sockets: false, w: 2, d: 2 }).solid;
        const { solid: feet } = buildModule('gridfinity', { sockets: false, w: 2, d: 2, feet: true });
        assert.equal(feet.status(), 'NoError');
        assert.equal(feet.decompose().length, 1);
        const a = plain.boundingBox(), b = feet.boundingBox();
        for (let k = 0; k < 3; k++) assert.ok(Math.abs(a.max[k] - b.max[k]) < 0.02 && Math.abs(a.min[k] - b.min[k]) < 0.02, 'same outline and height');
        // the gap between two feet, along the seam: empty at the bottom, solid at the foot's top
        const seam = (z0, z1) => feet.intersect(box(-0.2, -30, z0, 0.2, 30, z1)).volume();
        assert.ok(seam(0.3, 4.5) < 1e-3, 'a gap between the feet');
        assert.ok(seam(5, 6) > 0.9 * 0.4 * 60, 'joined above them');
        // every foot, trimmed to its 4.75 mm, fits a socket of the Gridfinity plate: stood on its floor, it touches nothing
        const plate = buildModule('gridfinity', {}).solid; // 5 × 3: the centre cell is at the origin
        const foot = buildModule('gridfinity', { sockets: false, w: 1, d: 1, feet: true }).solid.intersect(box(-30, -30, -1, 30, 30, 4.75));
        const stood = foot.translate([0, 0, H - 4.65]);
        assert.ok(plate.intersect(stood).volume() < 1, `${plate.intersect(stood).volume().toFixed(2)} mm³ inside the plate`);
        assert.ok(stood.volume() > 4500, `a solid foot: ${stood.volume().toFixed(0)} mm³`);
    });
});

test('Gridfinity feet with honeycomb pockets: one solid, the pockets inside the feet, lighter, holes drilled', () => {
    build(() => {
        const plain = buildModule('gridfinity', { sockets: false, w: 2, d: 3, feet: true }).solid;
        const { solid, holes } = buildModule('gridfinity', { sockets: false, w: 2, d: 3, feet: true, baseHoneycomb: true });
        assert.equal(solid.status(), 'NoError');
        assert.equal(solid.decompose().length, 1);
        assert.ok(solid.volume() < plain.volume() - 5000, 'lighter');
        assert.equal(holes.filter((h) => h.drilled).length, 4);
        // the feet's sloped sides stay whole: the ring of the outline, 3 mm wide at the bottom, has all its material
        const ring = (v) => v.intersect(box(-42, -63, 0, 42, 63, 1)).subtract(box(-38, -59, -1, 38, 59, 2)).volume();
        assert.ok(Math.abs(ring(solid) - ring(plain)) < 1, 'the foot walls are whole');
    });
});

// ---- The bridge recess and the shorter keeper ----
import { bridgeSolid, keeperSolid } from '../src/geometry/connector.js';
import { HOLE_OFFSET } from '../src/geometry/spec.js';
import { holeRecess } from '../src/geometry/connector.js';
import { linkSolid } from '../src/geometry/connector.js';
const near = (a, b, tolerance = 0.02) => assert.ok(Math.abs(a - b) <= tolerance, `${a} is not ${b}`);

test('the bridge sits in a recess, flush with the base, held to within its clearance; the keeper is as short as that needs', () => {
    build(() => {
        const H = SPEC.base.height, R = SPEC.bridge.recess, C = SPEC.bridge.recessClearance;
        const { solid: base, holes } = buildModule('gridfinity', { sockets: false, w: 1, d: 1 });
        const h = holes.find((x) => x.i === 0 && x.j === 0);
        // Two bases side by side, a 2-hole bridge across the front seam, its discs in the corner recesses
        const [W] = baseSize(1, 1), P = SPEC.pitch;
        const pair = base.translate([-P / 2, 0, 0]).add(base.translate([P / 2, 0, 0]));
        const bridgeAt = (dx = 0, dy = 0, dz = 0) => linkSolid(2, { ornament: false }).translate([dx, -P / 2 + dy, H - R + dz]);
        const touch = (b) => pair.intersect(b).volume();
        assert.ok(touch(bridgeAt()) < 0.01, 'the bridge drops in');
        near(bridgeAt().boundingBox().max[2], H, 1e-6); // its top is the base's top
        for (const [dx, dy] of [[0.6 * C, 0], [-0.6 * C, 0], [0, 0.6 * C], [0, -0.6 * C]]) assert.ok(touch(bridgeAt(dx, dy)) < 0.01, `it can move ${dx}, ${dy} within the clearance`);
        for (const [dx, dy] of [[2.5 * C, 0], [-2.5 * C, 0], [0, 2.5 * C], [0, -2.5 * C]]) assert.ok(touch(bridgeAt(dx, dy)) > 0.05, `and not much more, ${dx}, ${dy}: the recess holds it on every side`);
        assert.ok(touch(bridgeAt(0, 0, 1)) < 0.01, 'and it lifts out');
        void W;
        // the keeper: its head rests on the flush bridge, its wing is under the shelf
        const keeper = keeperSolid().boundingBox();
        assert.ok(keeper.max[2] > H + 2 && keeper.max[2] < H + 3.6, `the head stands ${(keeper.max[2] - H).toFixed(2)} mm above the base`);
        assert.ok(keeper.min[2] > 0.5 && keeper.min[2] < 1.5);
    });
});

test('every module takes a bridge of any kind (2, 3 holes, the 4-hole frame), in any turn, across any of its seams: the recess is there before the neighbour is', () => {
    build(() => {
        const H = SPEC.base.height, R = SPEC.bridge.recess, P = SPEC.pitch;
        for (const type of ['gridfinity', 'tray']) {
            const { solid } = buildModule(type, { w: 2, d: 3, sockets: false });
            for (const kind of [2, 3, 4]) {
                for (const turn of [0, 90, 180, 270]) {
                    // at each corner of the module (its grid points), with the bridge lying on the recess' floor
                    for (const [gx, gy] of [[-P, -1.5 * P], [P, -1.5 * P], [-P, 1.5 * P], [P, 1.5 * P]]) {
                        const bridge = linkSolid(kind, { ornament: false }).rotate([0, 0, turn]).translate([gx, gy, H - R]);
                        assert.ok(solid.intersect(bridge).volume() < 0.01, `${type}: a ${kind}-hole bridge, turned ${turn}°, at (${gx}, ${gy}) collides with the module`);
                    }
                }
            }
        }
    });
});

test('the recess is at every drilled hole only, and the honeycomb pockets keep clear of it', () => {
    build(() => {
        const H = SPEC.base.height, R = SPEC.bridge.recess;
        const corners = buildModule('gridfinity', { sockets: false, w: 2, d: 3 });
        const all = buildModule('gridfinity', { sockets: false, w: 2, d: 3 }, { everyCell: true });
        const top = (m) => m.solid.intersect(box(-100, -100, H - R, 100, 100, H + 0.5)).volume();
        assert.ok(top(all) < top(corners), 'more holes, more recess');
        const honey = buildModule('gridfinity', { sockets: false, w: 2, d: 3, baseHoneycomb: true });
        assert.equal(honey.solid.status(), 'NoError');
        assert.equal(honey.solid.decompose().length, 1);
        // under the recess' floor, in its outline, the plastic is whole (the same as with no pockets at all)
        const under = holeRecess(corners.holes, 2, 3).project().extrude(1.5).translate([0, 0, H - R - 1.5]);
        assert.ok(under.volume() > 100);
        assert.ok(Math.abs(honey.solid.intersect(under).volume() - corners.solid.intersect(under).volume()) < 0.5, 'the pockets stay clear of the recess');
    });
});

// ---- The corner cap ----
import { capSolid, capTurn, keeperTurn } from '../src/geometry/connector.js';

/** Every pair of the scene's placed parts that collide, by more than a sliver. */
function collisions(scene) {
    return build(({ Manifold, Mesh }) => {
        const placed = [];
        for (const part of scene.parts) {
            const mesh = new Mesh({ numProp: 3, vertProperties: part.mesh.positions, triVerts: part.mesh.indices });
            mesh.merge();
            const solid = new Manifold(mesh);
            for (const [x, y, z, turn = 0] of part.instances) placed.push({ name: part.name, solid: solid.rotate([0, 0, turn]).translate([x, y, z]) });
        }
        const bad = [];
        for (let i = 0; i < placed.length; i++) for (let j = i + 1; j < placed.length; j++) {
            const v = placed[i].solid.intersect(placed[j].solid).volume();
            if (v >= 0.075) bad.push(`${placed[i].name} and ${placed[j].name}: ${v.toFixed(2)} mm³`);
        }
        return bad;
    });
}

test('a corner cap: one solid, fills a corner recess flush, and a keeper locks it', () => {
    build(() => {
        const H = SPEC.base.height, R = SPEC.bridge.recess, P = SPEC.pitch;
        const cap = capSolid();
        assert.equal(cap.status(), 'NoError');
        assert.equal(cap.decompose().length, 1);
        const { solid: base, holes } = buildModule('gridfinity', { sockets: false, w: 1, d: 1 });
        for (const h of holes) {
            // the cap, turned for this corner, on its grid point
            const g = [h.x - h.sx * HOLE_OFFSET, h.y - h.sy * HOLE_OFFSET];
            const placed = (dz = 0) => cap.rotate([0, 0, capTurn(h.sx, h.sy)]).translate([g[0], g[1], H - R + dz]);
            assert.ok(base.intersect(placed()).volume() < 0.01, `the cap drops into corner ${h.sx},${h.sy}`);
            near(placed().boundingBox().max[2], H, 1e-6);
            // it fills the recess: the base and the cap together leave a gap of the clearance only
            const filled = base.add(placed());
            const open = box(h.x - 8, h.y - 8, H - R, h.x + 8, h.y + 8, H).subtract(filled).volume();
            const recess = box(h.x - 8, h.y - 8, H - R, h.x + 8, h.y + 8, H).subtract(base).volume();
            assert.ok(open < 0.45 * recess, `${open.toFixed(0)} of ${recess.toFixed(0)} mm³ left open`);
            // a keeper drops in and locks it: the wing turned under the shelf stops it coming out
            const fixed = base.add(placed());
            const keeper = (angle, dz = 0) => keeperSolid().rotate([0, 0, angle]).translate([h.x, h.y, dz]);
            assert.ok(fixed.intersect(keeper(h.angle, 0)).volume() < 0.01, 'the keeper drops in');
            assert.ok(fixed.intersect(keeper(keeperTurn(h), 2)).volume() > 5, 'and locks the cap');
        }
    });
});

test('the desk planner adds a cap and a keeper to every unused corner, and nothing collides', () => {
    const layout = (caps) => ({ caps, modules: [
        { id: 1, type: 'gridfinity', x: 0, y: 0, params: { sockets: false, w: 2, d: 2 } },
        { id: 2, type: 'gridfinity', x: 2, y: 0, params: { sockets: false, w: 2, d: 2 } },
    ] });
    const without = deskScene(layout(false));
    assert.equal(without.info.caps, 0);
    assert.equal(without.parts.find((p) => p.key === 'cap'), undefined);
    const scene = deskScene(layout(true));
    assert.equal(scene.info.caps, 4, 'the four outer corners');
    assert.equal(scene.info.keepers, without.info.keepers + 4);
    assert.equal(scene.parts.find((p) => p.key === 'cap').instances.length, 4);
    assert.deepEqual(collisions(scene), []);
    // a desk with 3 modules in an L, and all kinds of bridges, with caps: nothing collides
    const bigger = deskScene({ caps: true, joining: 'combined', modules: [
        { id: 1, type: 'tray', x: 0, y: 0, params: { w: 2, d: 3 } },
        { id: 2, type: 'cup', x: 2, y: 0, params: { w: 2, d: 3 } },
        { id: 3, type: 'tray', x: 0, y: 3, params: { w: 3, d: 2, height: 15 } },
    ] });
    assert.ok(bigger.info.caps >= 1);
    assert.deepEqual(collisions(bigger), []);
});

// ---- The Gridfinity plate with its sockets off is the plain base the Spacer was ----
import { migrateLayout } from '../src/geometry/layout.js';

test('with the sockets off, the Gridfinity plate is a plain base: flat top, no magnets, still joinable', () => {
    build(() => {
        const H = SPEC.base.height;
        const on = buildModule('gridfinity', { w: 3, d: 2 });
        const off = buildModule('gridfinity', { w: 3, d: 2, sockets: false, magnets: true }); // magnets mean nothing without sockets
        assert.equal(off.solid.status(), 'NoError');
        assert.equal(off.solid.decompose().length, 1);
        assert.ok(off.solid.volume() > on.solid.volume() + 1500, 'the sockets take material out');
        const top = off.solid.intersect(box(-60, -40, H - 1, 60, 40, H + 1)).volume();
        assert.ok(top > 0.6 * 120 * 80 * 1, 'a flat top: nothing cut from the middle');
        assert.equal(off.holes.filter((h) => h.drilled).length, 4);
        // a size too small for any socket is a plain base too, not an error
        const small = buildModule('gridfinity', { w: 2, d: 2 });
        assert.equal(small.solid.status(), 'NoError');
        near(small.solid.volume(), buildModule('gridfinity', { w: 2, d: 2, sockets: false }).solid.volume(), 1);
    });
});

test('a saved desk with spacers becomes one with plain Gridfinity plates, and the rest is left alone', () => {
    const layout = { addType: 'spacer', newParams: { spacer: { w: 1, d: 3 }, tray: { w: 2 } }, modules: [
        { id: 1, type: 'spacer', x: 0, y: 0, params: { w: 1, d: 3, band: true } },
        { id: 2, type: 'tray', x: 1, y: 0, params: { w: 2, d: 3 } },
    ] };
    const out = migrateLayout(layout);
    assert.deepEqual(out.modules[0], { id: 1, type: 'gridfinity', x: 0, y: 0, params: { w: 1, d: 3, band: true, sockets: false } });
    assert.equal(out.modules[1].type, 'tray');
    assert.equal(out.addType, 'gridfinity');
    assert.equal(out.newParams.spacer, undefined);
    assert.deepEqual(out.newParams.tray, { w: 2 });
    // the same desk builds as before: one 1 × 3 module of the same size
    const scene = deskScene({ modules: out.modules });
    assert.equal(scene.info.modules, 2);
    assert.equal(migrateLayout(out), out, 'a current desk is the same object');
});

// ---- The desk the planner starts with ----
import { DEFAULT_DESK } from '../src/geometry/default-desk.js';
import { printLayout } from '../src/geometry/orient.js';

test('the starting desk is the author’s: the parts have the volumes of the 3MF it was taken from, and it fits on 2 beds', () => {
    // Volumes (mm³) of the parts in the 3MF the author downloaded from their own desk, but for the backrest's tongue (and the dock's slot
    // for it), which now lies flush with the plate's back face (the file had 73281 for the backrest), and the dock, whose Gridfinity feet the author
    // took off afterwards
    const want = { tray: 253471, dock: 192433, backrest: 73665, cup: 259781 };
    build(() => {
        for (const m of DEFAULT_DESK.modules) {
            const built = buildModule(m.type, m.params);
            near(built.solid.volume(), want[m.type], 5);
            if (m.type === 'dock') near(built.extras[0].solid.volume(), want.backrest, 5);
        }
    });
    const scene = deskScene({ modules: DEFAULT_DESK.modules, caps: DEFAULT_DESK.caps, joining: 'combined' });
    assert.equal(scene.info.modules, 3);
    assert.equal(scene.info.bridges, 4);
    assert.equal(scene.info.caps, 4);
    assert.equal(scene.info.keepers, 12);
    assert.equal(scene.info.unjoined, 0);
    assert.equal(printLayout(scene.parts, { bedWidth: 256, bedDepth: 256, exclusions: [[246, 0, 256, 20]] }).beds.length, 2);
});
