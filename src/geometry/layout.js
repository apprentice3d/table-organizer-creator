// Planning a desk: modules on the grid, the seams between neighbours, and the bridges across them. Plain arithmetic,
// no geometry kernel, so the planner can call it on every mouse move.
//
// A layout is { modules: [{ id, type, x, y, w, d }] }: (x, y) is the module's front-left cell, w × d its size in
// cells. Grid points are the corners of the cells, (gx, gy) in cells; a module's own grid points are (i, j) from its
// front-left corner.
//
// Bridges join the modules around a grid point: their holes are diagonally around it, one in each module's corner.
// A bridge has 2 holes (across a seam), 3 (an L, for three modules) or 4 (where four corners meet).

import { HOLE_OFFSET } from './spec.js';

/** Do two modules overlap (share a cell)? */
export function overlap(a, b) {
    return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.d && b.y < a.y + a.d;
}

/** Can this module go there: no overlap with the others (ignoring itself)? */
export function canPlace(module, modules) {
    return !modules.some((other) => other.id !== module.id && overlap(module, other));
}

/**
 * The seams: pairs of modules touching along an edge, with the shared stretch. A side seam (`along: 'x'`, the
 * bridges cross it along x) is at the line gx = line, from gy = from to gy = to; a front-back seam (`along: 'y'`)
 * at gy = line, from gx = from to to. `a` is the module on the left (or in front), `b` the other.
 */
export function seams(modules) {
    const out = [];
    for (const a of modules) {
        for (const b of modules) {
            if (a === b) continue;
            if (a.x + a.w === b.x) {
                const from = Math.max(a.y, b.y), to = Math.min(a.y + a.d, b.y + b.d);
                if (to > from) out.push({ along: 'x', a, b, line: b.x, from, to });
            }
            if (a.y + a.d === b.y) {
                const from = Math.max(a.x, b.x), to = Math.min(a.x + a.w, b.x + b.w);
                if (to > from) out.push({ along: 'y', a, b, line: b.y, from, to });
            }
        }
    }
    return out;
}

/** The hole of a module at a grid point (gx, gy), in the cell towards (sx, sy): its key and module coordinates. */
export function holeOf(module, gx, gy, sx, sy) {
    const i = gx - module.x, j = gy - module.y;
    return { i, j, sx, sy, key: `${i},${j},${sx},${sy}` };
}

/** Is that hole one of the four a module always has, at its corners? */
export function isCorner(module, h) {
    return (h.i === 0 || h.i === module.w) && (h.j === 0 || h.j === module.d) && h.sx === (h.i === 0 ? 1 : -1) && h.sy === (h.j === 0 ? 1 : -1);
}

// The four quadrants around a grid point, in turn order (a quarter turn takes (a, b) to (-b, a))
const QUADS = [[1, 1], [-1, 1], [-1, -1], [1, -1]];

/** The module whose cell is in quadrant q of grid point (gx, gy), if any. */
function occupant(modules, gx, gy, [qx, qy]) {
    const cx = qx > 0 ? gx : gx - 1, cy = qy > 0 ? gy : gy - 1;
    return modules.find((m) => cx >= m.x && cx < m.x + m.w && cy >= m.y && cy < m.y + m.d) ?? null;
}

/** The connected runs of quadrants (on the ring of four) with `size` members: the shapes a bridge can take. */
function runs(size) {
    if (size === 4) return [QUADS];
    return [0, 1, 2, 3].map((k) => Array.from({ length: size }, (_, i) => QUADS[(k + i) % 4]));
}

/**
 * Choose the bridges, junction by junction. At every grid point where modules meet, the bridge joins as many of them
 * as it can: 4 holes where four corners meet, 3 (an L) where three do, 2 across a seam. `maxHoles` = 2 keeps to
 * straight bridges (then a junction may get two). Every hole of a bridge must be reachable along its arms
 * (`reach(module, hole, along)`), and a hole takes one bridge. A seam left without a bridge then gets one in the
 * middle of its stretch, if there's room (with holes besides the corners: `extraHoles`).
 *
 * Returns { bridges, extraHoles, seams }:
 *   bridges: [{ kind: 2 | 3 | 4, g: [gx, gy], centre: [x, y] (mm, the grid point), turn, holes: [{ id, key, hole }] }]
 *   extraHoles: Map id -> [{ i, j, sx, sy, key }]: the holes besides the corners that the bridges need
 *   seams: every seam, with its count of bridges (0: the two modules aren't joined along it)
 */
export function planBridges(modules, { pitch = 42, maxHoles = 4, reach = () => true } = {}) {
    const used = new Set();
    const bridges = [];
    const extraHoles = new Map(modules.map((m) => [m.id, []]));
    const list = seams(modules);
    const seamOf = (a, b) => list.find((s) => (s.a === a && s.b === b) || (s.a === b && s.b === a));

    // Try a bridge of these quadrants at (gx, gy): every quadrant a different module, every hole free and reachable
    const attempt = (gx, gy, quads, { cornersOnly }) => {
        const owners = quads.map((q) => occupant(modules, gx, gy, q));
        if (owners.some((m) => !m) || new Set(owners).size !== owners.length) return null;
        const holes = quads.map(([qx, qy], i) => ({ m: owners[i], h: holeOf(owners[i], gx, gy, qx, qy) }));
        if (cornersOnly && holes.some(({ m, h }) => !isCorner(m, h))) return null;
        if (holes.some(({ m, h }) => used.has(`${m.id}:${h.key}`))) return null;
        // Each arm crosses a seam: along x if the two quadrants differ in x
        const arms = [];
        for (let i = 0; i < quads.length; i++) for (let j = i + 1; j < quads.length; j++) {
            const [a, b] = [quads[i], quads[j]];
            if ((a[0] === b[0]) !== (a[1] === b[1])) arms.push([i, j, a[0] !== b[0] ? 'x' : 'y']);
        }
        for (const [i, j, along] of arms) {
            if (!reach(holes[i].m, holes[i].h, along) || !reach(holes[j].m, holes[j].h, along)) return null;
        }
        return { holes, arms };
    };
    const commit = (gx, gy, quads, { holes, arms }) => {
        for (const { m, h } of holes) {
            used.add(`${m.id}:${h.key}`);
            if (!isCorner(m, h)) extraHoles.get(m.id).push(h);
        }
        for (const [i, j] of arms) {
            const seam = seamOf(holes[i].m, holes[j].m);
            if (seam) seam.bridges = (seam.bridges ?? 0) + 1;
        }
        bridges.push({
            kind: quads.length, g: [gx, gy], centre: [gx * pitch, gy * pitch], turn: linkTurnOf(quads),
            holes: holes.map(({ m, h }) => ({ id: m.id, key: h.key, hole: h })),
        });
    };
    for (const seam of list) seam.bridges = 0;

    // 1. The junctions: grid points that are a corner of some module, with two or more modules around them
    const points = new Map();
    for (const m of modules) for (const [gx, gy] of [[m.x, m.y], [m.x + m.w, m.y], [m.x, m.y + m.d], [m.x + m.w, m.y + m.d]]) points.set(`${gx},${gy}`, [gx, gy]);
    const ordered = [...points.values()].sort((p, q) => p[1] - q[1] || p[0] - q[0]);
    for (const [gx, gy] of ordered) {
        // Biggest bridge first; at the same size, the one needing the fewest extra holes
        for (let more = true; more;) {
            more = false;
            for (let size = Math.min(4, maxHoles); size >= 2 && !more; size--) {
                for (const cornersOnly of [true, false]) {
                    const choice = runs(size).map((quads) => [quads, attempt(gx, gy, quads, { cornersOnly })]).find(([, a]) => a);
                    if (choice) {
                        commit(gx, gy, choice[0], choice[1]);
                        more = true; // another bridge may still fit at this point (two straight ones, say)
                        break;
                    }
                }
            }
        }
    }

    // 2. Seams still without a bridge: a straight one at a point inside the shared stretch
    for (const seam of list) {
        if (seam.bridges > 0) continue;
        for (let g = seam.from + 1; g < seam.to && seam.bridges === 0; g++) {
            const [gx, gy] = seam.along === 'x' ? [seam.line, g] : [g, seam.line];
            for (const quads of runs(2)) {
                const tried = attempt(gx, gy, quads, { cornersOnly: false });
                const crosses = tried && occupant(modules, gx, gy, quads[0]) !== occupant(modules, gx, gy, quads[1]);
                if (crosses && [seam.a, seam.b].includes(tried.holes[0].m) && [seam.a, seam.b].includes(tried.holes[1].m)) {
                    commit(gx, gy, quads, tried);
                    break;
                }
            }
        }
    }
    return { bridges, extraHoles, seams: list };
}

// The quarter turn of a bridge with these quadrants (see linkTurn() in connector.js; repeated here, without the kernel)
function linkTurnOf(quads) {
    const own = { 2: [[-1, 1], [1, 1]], 3: [[-1, 1], [1, 1], [-1, -1]], 4: [[-1, 1], [1, 1], [1, -1], [-1, -1]] }[quads.length];
    const key = (list) => list.map(([a, b]) => `${a},${b}`).sort().join(' ');
    let turned = own;
    for (let k = 0; k < 4; k++) {
        if (key(turned) === key(quads)) return k * 90;
        turned = turned.map(([a, b]) => [-b, a]);
    }
    return 0;
}

/** The world position (mm) of a module's hole, and of a module's centre. */
export const holePosition = (module, h, pitch = 42) => [(module.x + h.i) * pitch + h.sx * HOLE_OFFSET, (module.y + h.j) * pitch + h.sy * HOLE_OFFSET];
export const moduleCentre = (module, pitch = 42) => [(module.x + module.w / 2) * pitch, (module.y + module.d / 2) * pitch];

/** Groups of modules joined by bridges: more than one group means the desk comes apart in pieces. */
export function joinedGroups(modules, bridges) {
    const parent = new Map(modules.map((m) => [m.id, m.id]));
    const find = (id) => (parent.get(id) === id ? id : find(parent.get(id)));
    for (const b of bridges) for (const h of b.holes.slice(1)) parent.set(find(h.id), find(b.holes[0].id));
    return new Set(modules.map((m) => find(m.id))).size;
}

/**
 * A saved desk from before the Spacer was folded into the Gridfinity plate: its spacers become Gridfinity plates with their sockets
 * off (the same plain base), and "add a spacer" becomes "add a plate". Returns the same object if there is nothing to change.
 */
export function migrateLayout(layout) {
    const old = (layout.modules ?? []).some((m) => m.type === 'spacer') || layout.addType === 'spacer' || layout.newParams?.spacer;
    if (!old) return layout;
    const { spacer, ...newParams } = layout.newParams ?? {};
    return {
        ...layout,
        addType: layout.addType === 'spacer' ? 'gridfinity' : layout.addType,
        newParams,
        modules: (layout.modules ?? []).map((m) => (m.type === 'spacer' ? { ...m, type: 'gridfinity', params: { ...m.params, sockets: false } } : m)),
    };
}
