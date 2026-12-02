// Scenes: what each page shows and exports. A scene is a list of parts, each a mesh with one or more placements
// ("instances": [x, y, z, turn about z in degrees]) and how to turn it for printing:
//
//   { parts: [{ key, name, role, mesh, instances, ids, print: [rx, ry, rz], exportable }], info }
//
// Meshes are cached by their parameters: moving a module on the desk rebuilds only the modules whose holes changed.

import { SPEC, HOLE_OFFSET, baseSize } from './spec.js';
import { build, toMesh } from './kernel.js';
import { box } from './shapes.js';
import { MODULES, buildModule, moduleContext, contentOf, reachOf } from './modules.js';
import { linkSolid, keeperSolid, capSolid, capTurn, KEEPER_PRINT, keeperTurn, moduleHoles } from './connector.js';
import { planBridges, holePosition, moduleCentre, joinedGroups, isCorner } from './layout.js';

const cache = new Map();
const CACHE_SIZE = 150;

function cached(key, make) {
    if (cache.has(key)) {
        const value = cache.get(key);
        cache.delete(key);
        cache.set(key, value);
        return value;
    }
    const value = make();
    cache.set(key, value);
    if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value);
    return value;
}

export const paramsOf = (type, params) => ({ ...MODULES[type].defaults, ...params });
const paramsKey = (type, p) => `${type}:` + JSON.stringify(Object.keys(MODULES[type].defaults).map((k) => (p[k] && typeof p[k] === 'object' ? p[k].id ?? '' : p[k])));

export function moduleName(type, p) {
    const size = `${p.w}x${p.d}`;
    switch (type) {
        case 'tray': return `Tray ${size}${p.dividers ? `, ${p.dividers + 1} parts` : ''}`;
        case 'cup': return `Pen cup ${size}`;
        case 'gridfinity': return `${p.sockets ? 'Gridfinity plate' : 'Plain base'} ${size}`;
        case 'dock': return `Phone dock ${size}`;
        case 'tablet': return `Tablet dock ${size}`;
        case 'custom': return `${p.model?.name ?? 'Custom model'} ${size}`;
        case 'card': return `Card holder ${size}, ${p.itemWidth} mm`;
        default: return `${MODULES[type]?.title ?? type} ${size}`;
    }
}

/** One module's mesh, with these extra holes, and what its holes can reach. Cached. */
function modulePart(type, params, extraHoles = [], recessClearance = SPEC.bridge.recessClearance) {
    const p = paramsOf(type, params);
    const extra = [...extraHoles].sort((a, b) => (a.key < b.key ? -1 : 1));
    const key = paramsKey(type, p) + '|' + extra.map((h) => h.key).join(';') + '|recess:' + recessClearance;
    const made = cached(key, () => build(() => {
        const { solid, extras, holes } = buildModule(type, p, { extraHoles: extra, recessClearance });
        return {
            mesh: toMesh(solid),
            extras: extras.map((e) => ({ key: e.key, name: e.name, print: e.print, mesh: toMesh(e.solid) })),
            holes: holes.map(({ key: k, i, j, sx, sy, x, y, angle, reach, drilled }) => ({ key: k, i, j, sx, sy, x, y, angle, reach, drilled })),
        };
    }));
    return { key, p, ...made };
}

/**
 * Which holes of a module a bridge can reach, from the side ('x') or from the front or back ('y'): every hole a
 * planner might want (all the grid points of its outline), tested against its content once, cached by its parameters.
 */
function reachMap(type, params) {
    const p = paramsOf(type, params);
    return cached('reach|' + paramsKey(type, p), () => build(() => {
        const content = contentOf(type, p, moduleContext(p));
        return Object.fromEntries(moduleHoles(p.w, p.d, { everyCell: true }).map((hole) => [hole.key, reachOf(content, hole)]));
    }));
}

const linkMesh = (kind) => cached(`bridge-${kind}`, () => build(() => toMesh(linkSolid(kind))));
const capMesh = () => cached('cap', () => build(() => toMesh(capSolid())));
const keeperMesh = () => cached('keeper', () => build(() => toMesh(keeperSolid())));

const LINK_NAMES = { 2: 'Bridge, 2 holes', 3: 'Bridge, 3 holes (L)', 4: 'Bridge, 4 holes' };
const bridgePart = (kind = 2) => ({ key: `bridge-${kind}`, name: LINK_NAMES[kind], role: 'bridge', mesh: linkMesh(kind), instances: [], ids: [], print: [0, 0, 0] });
const capPart = () => ({ key: 'cap', name: 'Corner cap', role: 'bridge', mesh: capMesh(), instances: [], ids: [], print: [0, 0, 0] });
const keeperPart = () => ({ key: 'keeper', name: 'Keeper', role: 'keeper', mesh: keeperMesh(), instances: [], ids: [], print: KEEPER_PRINT });

/** One module on its own: its holes at the corners (and, with `everyCell`, at every grid point of its outline). */
export function moduleScene({ type, params, recessClearance }) {
    const p = paramsOf(type, params);
    const module = { w: p.w, d: p.d };
    const extra = p.everyCell ? moduleHoles(p.w, p.d, { everyCell: true }).filter((h) => !isCorner(module, h)) : [];
    const part = modulePart(type, p, extra, recessClearance);
    const [W, D] = baseSize(p.w, p.d);
    const { bounds } = part.mesh;
    return {
        parts: [
            { key: part.key, name: moduleName(type, p), role: 'module', mesh: part.mesh, instances: [[0, 0, 0]], ids: [1], print: [0, 0, 0] },
            ...part.extras.map((e) => ({ key: `${part.key}#${e.key}`, name: `${e.name} (${moduleName(type, p)})`, role: 'extra', mesh: e.mesh, instances: [[0, 0, 0]], ids: [1], print: e.print })),
        ],
        holes: part.holes,
        info: {
            width: W, depth: D, height: Math.max(bounds.max[2], ...part.extras.map((e) => e.mesh.bounds.max[2])) - bounds.min[2],
            holes: part.holes.filter((h) => h.drilled).length,
            blocked: part.holes.filter((h) => !h.drilled).length,
            volume: part.mesh.volume + part.extras.reduce((v, e) => v + e.mesh.volume, 0), triangles: part.mesh.triangles,
        },
    };
}

/**
 * The connector on its own: fit-test coupons (the touching corners of bases) with a bridge and keepers in place, locked. Print these
 * before the whole desk, to check the fit. Three sets: two bases side by side with a bridge across their seam; a corner with a cap;
 * four bases meeting at a point, with the 4-hole bridge, and three of them, with the 3-hole one (the L). These are also what to print
 * to replace a damaged bridge.
 */
export function connectorScene({ recessClearance = SPEC.bridge.recessClearance } = {}) {
    const P = SPEC.pitch;
    const [W, D] = baseSize(1, 1);
    // The corner of a 1 x 1 base around one of its holes: (i, j) is the front-left (0, 0), front-right (1, 0), back-left (0, 1) or back-right (1, 1) one
    const coupon = (i, j = 0) => cached(`coupon-${i}${j ? `-${j}` : ''}-${recessClearance}`, () => build(() => {
        const { solid, holes } = buildModule('gridfinity', { w: 1, d: 1, sockets: false }, { recessClearance });
        const h = holes.find((x) => x.i === i && x.j === j);
        const [x0, x1] = i === 0 ? [-W / 2 - 1, h.x + 13] : [h.x - 13, W / 2 + 1];
        const [y0, y1] = j === 0 ? [-D / 2 - 1, h.y + 13] : [h.y - 13, D / 2 + 1];
        const piece = solid.intersect(box(x0, y0, -1, x1, y1, SPEC.base.height + 1));
        return { mesh: toMesh(piece), hole: { x: h.x, y: h.y, angle: h.angle } };
    }));
    const left = coupon(1), right = coupon(0); // the left base's front-right corner, the right base's front-left one
    const backLeft = coupon(1, 1), backRight = coupon(0, 1); // the back-right corner of a left base, the back-left one of a right base
    // Left to right: 1 hole (a corner cap, on a second right coupon), 2 holes, 3 holes, 4 holes
    const at = { cap: [0, 0, 0], left: [1.5 * P, 0, 0], right: [2.5 * P, 0, 0] };
    const bridges = bridgePart(), corner = bridgePart(3), square = bridgePart(4), keepers = keeperPart(), cap = capPart();
    const hole = (c, [x, y]) => ({ x: x + c.hole.x, y: y + c.hole.y, angle: c.hole.angle });
    const hl = hole(left, at.left), hr = hole(right, at.right);
    // The grid point the two holes belong to: on the seam, at the bases' front edge line
    bridges.instances.push([(hl.x + hr.x) / 2, -P / 2, SPEC.base.height - SPEC.bridge.recess, 0]);
    keepers.instances.push([hl.x, hl.y, 0, keeperTurn(hl)], [hr.x, hr.y, 0, keeperTurn(hr)]);
    // The cap, on its coupon's corner: its grid point is the corner's, and its hole is the coupon's
    cap.instances.push([at.cap[0] - P / 2, -P / 2, SPEC.base.height - SPEC.bridge.recess, 0]);
    keepers.instances.push([at.cap[0] + right.hole.x, right.hole.y, 0, keeperTurn(right.hole)]);
    // Four bases meeting at a point: the two in front of it show their back corners, the two behind it their front corners
    const point = [6 * P, 0];
    const four = [
        [left, [point[0] - P / 2, point[1] + P / 2]], [right, [point[0] + P / 2, point[1] + P / 2]],
        [backLeft, [point[0] - P / 2, point[1] - P / 2]], [backRight, [point[0] + P / 2, point[1] - P / 2]],
    ];
    square.instances.push([...point, SPEC.base.height - SPEC.bridge.recess, 0]);
    for (const [c, centre] of four) {
        const h = hole(c, centre);
        keepers.instances.push([h.x, h.y, 0, keeperTurn(h)]);
    }
    // Three bases meeting at a point: the L has its holes at the upper left, upper right and lower left of the point (no base at the lower right)
    const third = [4 * P, 0];
    const three = [
        [left, [third[0] - P / 2, third[1] + P / 2]], [right, [third[0] + P / 2, third[1] + P / 2]],
        [backLeft, [third[0] - P / 2, third[1] - P / 2]],
    ];
    corner.instances.push([...third, SPEC.base.height - SPEC.bridge.recess, 0]);
    for (const [c, centre] of three) {
        const h = hole(c, centre);
        keepers.instances.push([h.x, h.y, 0, keeperTurn(h)]);
    }
    const placeOf = (c) => [...four, ...three].filter(([k]) => k === c).map(([, centre]) => [...centre, 0]); // where a coupon stands, in the two sets
    const parts = [
        { key: 'coupon-1', name: 'Fit coupon, left', role: 'module', mesh: left.mesh, instances: [at.left, ...placeOf(left)], ids: [], print: [0, 0, 0] },
        { key: 'coupon-0', name: 'Fit coupon, right', role: 'module', mesh: right.mesh, instances: [at.right, at.cap, ...placeOf(right)], ids: [], print: [0, 0, 0] },
        { key: 'coupon-1-1', name: 'Fit coupon, back left', role: 'module', mesh: backLeft.mesh, instances: placeOf(backLeft), ids: [], print: [0, 0, 0] },
        { key: 'coupon-0-1', name: 'Fit coupon, back right', role: 'module', mesh: backRight.mesh, instances: placeOf(backRight), ids: [], print: [0, 0, 0] },
        cap, bridges, corner, square, keepers,
    ];
    parts.forEach((part) => { if (part.role === 'module') part.ids = part.instances.map((_, k) => 1 + parts.slice(0, parts.indexOf(part)).reduce((n, q) => n + (q.role === 'module' ? q.instances.length : 0), 0) + k); });
    return { parts, info: { volume: parts.reduce((s, x) => s + x.mesh.volume * x.instances.length, 0) } };
}

/**
 * The desk: modules on the grid, joined by bridges, locked by keepers. `layout.modules` is a list of
 * { id, type, x, y, params } ((x, y): the front-left cell; the size w × d is in the params).
 */
export function deskScene(layout) {
    const P = SPEC.pitch;
    const modules = layout.modules.map((m) => {
        const p = paramsOf(m.type, m.params);
        return { ...m, p, w: p.w, d: p.d };
    });
    const reach = (module, hole, along) => {
        try {
            return reachMap(module.type, module.p)[hole.key]?.[along] ?? false;
        } catch (error) {
            throw new Error(`[#${module.id}] ${moduleName(module.type, module.p)}: ${error.message}`);
        }
    };
    const { bridges, extraHoles, seams } = planBridges(modules, { pitch: P, maxHoles: layout.joining === 'pairs' ? 2 : 4, reach });

    const byId = new Map(modules.map((m) => [m.id, m]));
    const groups = new Map();
    const holesOf = new Map();
    for (const m of modules) {
        let part;
        try {
            part = modulePart(m.type, m.p, extraHoles.get(m.id), layout.recessClearance);
        } catch (error) {
            throw new Error(`[#${m.id}] ${moduleName(m.type, m.p)}: ${error.message}`); // the planner offers to reset it
        }
        holesOf.set(m.id, part.holes);
        if (!groups.has(part.key)) {
            groups.set(part.key, { key: part.key, name: moduleName(m.type, m.p), role: 'module', type: m.type, mesh: part.mesh, instances: [], ids: [], print: [0, 0, 0] });
            for (const e of part.extras) {
                groups.set(`${part.key}#${e.key}`, { key: `${part.key}#${e.key}`, name: `${e.name} (${moduleName(m.type, m.p)})`, role: 'extra', mesh: e.mesh, instances: [], ids: [], print: e.print });
            }
        }
        for (const key of [part.key, ...part.extras.map((e) => `${part.key}#${e.key}`)]) {
            groups.get(key).instances.push([...moduleCentre(m, P), 0]);
            groups.get(key).ids.push(m.id);
        }
    }
    const links = { 2: bridgePart(2), 3: bridgePart(3), 4: bridgePart(4) }, keeperP = keeperPart();
    for (const b of bridges) {
        links[b.kind].instances.push([...b.centre, SPEC.base.height - SPEC.bridge.recess, b.turn]);
        links[b.kind].ids.push(null);
        for (const { id, hole } of b.holes) {
            const [x, y] = holePosition(byId.get(id), hole, P);
            keeperP.instances.push([x, y, 0, keeperTurn({ angle: (Math.atan2(hole.sy, hole.sx) * 180) / Math.PI })]);
            keeperP.ids.push(null);
        }
    }
    // Corner caps: in the recess of every corner hole that no bridge uses, locked by a keeper
    const caps = [], capP = capPart();
    if (layout.caps) {
        const used = new Set(bridges.flatMap((b) => b.holes.map(({ id, hole }) => `${id}|${hole.key}`)));
        for (const m of modules) {
            for (const h of holesOf.get(m.id)) {
                if (!h.drilled || !isCorner(m, h) || used.has(`${m.id}|${h.key}`)) continue;
                const [x, y] = holePosition(m, h, P);
                const grid = [x - h.sx * HOLE_OFFSET, y - h.sy * HOLE_OFFSET];
                capP.instances.push([...grid, SPEC.base.height - SPEC.bridge.recess, capTurn(h.sx, h.sy)]);
                capP.ids.push(null);
                keeperP.instances.push([x, y, 0, keeperTurn({ angle: (Math.atan2(h.sy, h.sx) * 180) / Math.PI })]);
                keeperP.ids.push(null);
                caps.push({ hole: [x, y] });
            }
        }
    }
    const parts = [...groups.values()];
    parts.push(...Object.values(links).filter((l) => l.instances.length));
    if (caps.length) parts.push(capP);
    if (keeperP.instances.length) parts.push(keeperP);
    const xs = modules.flatMap((m) => [m.x, m.x + m.w]), ys = modules.flatMap((m) => [m.y, m.y + m.d]);
    return {
        parts,
        bridges: bridges.map((b) => ({ kind: b.kind, g: b.g, centre: b.centre, turn: b.turn })),
        caps,
        seams: seams.map((s) => ({ along: s.along, a: s.a.id, b: s.b.id, line: s.line, from: s.from, to: s.to, bridges: s.bridges })),
        info: {
            width: modules.length ? (Math.max(...xs) - Math.min(...xs)) * P - SPEC.gap : 0,
            depth: modules.length ? (Math.max(...ys) - Math.min(...ys)) * P - SPEC.gap : 0,
            height: Math.max(0, ...parts.map((x) => x.mesh.bounds.max[2])),
            modules: modules.length,
            bridges: bridges.length,
            caps: caps.length,
            keepers: bridges.reduce((n, b) => n + b.kind, 0) + caps.length,
            bridgeKinds: Object.fromEntries([2, 3, 4].map((k) => [k, bridges.filter((b) => b.kind === k).length])),
            pieces: joinedGroups(modules, bridges),
            unjoined: seams.filter((s) => s.bridges === 0).length,
            volume: parts.reduce((s, x) => s + x.mesh.volume * x.instances.length, 0),
            triangles: parts.reduce((s, x) => s + x.mesh.triangles * x.instances.length, 0),
        },
    };
}

export function clearCache() {
    cache.clear();
}
