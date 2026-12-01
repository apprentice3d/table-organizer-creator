// The modules: each stands on a base segment of w × d grid cells, with keyed holes near its corners (connector.js),
// and carries something on top: a tray, a pen cup, a phone dock... A module is described by
//
//   { title, defaults, content(p, ctx) }
//
// where content() returns the solid on top of the base (or null for a plain base), and ctx gives the base's size
// and the area it may use: the bands along the front and back edges stay free, for the bridges.
//
// Building a module: the base, plus the content, minus the holes. A hole is only drilled if a bridge can reach it
// (its zone above the base is clear of the content), from the side, the front or the back.

import { SPEC, baseSize } from './spec.js';
import { circlePoints, extrudeFront, extrudeProfile, roundedRectPoints, section, box, cylinder, unionAll } from './shapes.js';
import { holeCutter, keyedProfile, moduleHoles, bridgeZone, holeRecess } from './connector.js';
import { hexagons } from './honeycomb.js';
import { kernel } from './kernel.js';
import { dockContent, cardContent } from './docks.js';
import { patternShape, onFront } from './decor.js';
import { customSolid, fitCells } from './custom.js';
import { socketCut, plateCeiling, feetSolid, cellCentres, FOOT } from './gridfinity.js';

const H = SPEC.base.height;

/** A rounded-rectangle prism, tapering from `scale0` at the bottom to `scale1` at the top (1 = the given size). */
function taperedBox(width, depth, radius, z0, z1, { cx = 0, cy = 0, scaleTop = 1 } = {}) {
    return section([roundedRectPoints(width, depth, radius)])
        .extrude(z1 - z0, 0, 0, [scaleTop, scaleTop])
        .translate([cx, cy, z0]);
}

/**
 * A base segment of w × d cells, without holes: a rounded slab, chamfered at the bottom (against elephant's foot)
 * and at the top.
 */
export function baseSolid(w, d, pitch = SPEC.pitch, { feet = false } = {}) {
    const [W, D] = baseSize(w, d, pitch);
    const { radius: r, bevel: b, crown: c } = SPEC.base;
    const outline = section([roundedRectPoints(W, D, r)]);
    const crown = outline.extrude(c, 0, 0, [(W - 2 * c) / W, (D - 2 * c) / D]).translate([0, 0, H - c]);
    if (feet) {
        // On Gridfinity feet: a foot per cell under the slab, which starts where the feet end
        const slab = outline.extrude(H - c - FOOT.height).translate([0, 0, FOOT.height]);
        const clip = outline.extrude(FOOT.height + 0.01); // the feet reach 0.1 mm past the base's sides: trim them to its outline
        return unionAll([feetSolid(w, d, pitch).intersect(clip), slab, crown]);
    }
    const bottom = section([roundedRectPoints(W - 2 * b, D - 2 * b, r - b * 0.6)]).extrude(b, 0, 0, [W / (W - 2 * b), D / (D - 2 * b)]);
    const body = outline.extrude(H - c - b).translate([0, 0, b]);
    return unionAll([bottom, body, crown]);
}

/** The context every module's content() gets: the base's size, and the area it may build on. */
export function moduleContext(p, pitch = SPEC.pitch) {
    const [W, D] = baseSize(p.w, p.d, pitch);
    const band = SPEC.base.band;
    return { W, D, H, band, area: { x0: -W / 2, x1: W / 2, y0: -D / 2 + band, y1: D / 2 - band } };
}

/**
 * The honeycomb settings every module has (see honeycomb.js): hexagonal holes that save plastic and printing time.
 * `baseHoneycomb`: pockets under the base, open at the bottom. Trays and cups also have `wallHoneycomb`: holes through
 * their walls; docks have `restHoneycomb`: holes through the backrest. `cell` is a hole across its flats, `rib` the material between two, `border` what stays solid at the
 * edges (the base's outline, a wall's rim and floor).
 */
export const HONEYCOMB = { baseHoneycomb: false, cell: 10, rib: 2, border: 4 };

/** What every base has: `feet` puts a Gridfinity foot under each cell (see gridfinity.js), and the honeycomb. */
const BASE = { feet: false, ...HONEYCOMB };

const SKIN = 3; // mm of base left solid over the pockets: what the walls and the bridges stand on

/**
 * The pockets under a base, as a solid to subtract: hexagons from the bottom up to SKIN below the top. They keep clear
 * of every hole (its chamber and its keyed slot, with a margin) and of any cut the content makes in the base (a cable
 * channel, a slot), so they never open into them.
 */
function basePockets(p, { W, D }, holes, cut, top = H - SKIN) {
    // With feet, a honeycomb in each foot (inside its sloped sides, which stay whole); otherwise one over the whole base
    const rings = p.feet
        ? cellCentres(p.w, p.d).flatMap(({ x, y }) => hexagons({ u0: x - FOOT.size / 2 + p.border, v0: y - FOOT.size / 2 + p.border, u1: x + FOOT.size / 2 - p.border, v1: y + FOOT.size / 2 - p.border, cell: p.cell, rib: p.rib }))
        : hexagons({ u0: -W / 2 + p.border, v0: -D / 2 + p.border, u1: W / 2 - p.border, v1: D / 2 - p.border, cell: p.cell, rib: p.rib });
    if (!rings.length) return null;
    const { CrossSection } = kernel();
    const margin = 2;
    // Keep-out, seen from above: every hole's chamber and keyed slot, and the footprint of the content's cut in the
    // base (a cable channel, the backrest's slot), each with a margin
    const guards = holes.map((h) => CrossSection.union([
        section([circlePoints(2 * (SPEC.hole.chamber + margin), 0, 0, 40)]),
        keyedProfile(h.angle, margin),
    ]).translate([h.x, h.y]));
    if (cut) {
        const inBase = cut.intersect(box(-W, -D, -1, W, D, top)); // a cut that stays above the pockets (sockets) needs no keep-out
        if (inBase.volume() > 0) guards.push(inBase.project().offset(margin, 'Round'));
    }
    const guard = guards.length ? CrossSection.union(guards) : null;
    const kept = rings.filter((ring) => !guard || section([ring]).intersect(guard).area() <= 1e-6);
    return kept.length ? section(kept).extrude(top + 1).translate([0, 0, -1]) : null;
}

/**
 * Hexagonal holes through the flat parts of the walls of an upright rounded box, as solids to subtract: centred on
 * (cx, cy), `width` by `depth` outside, with corners of `radius` (which stay solid), from z0 to z1. Each hole is cut
 * `thick` deep from outside. `front: false` leaves the front wall whole (a decoration goes there).
 */
function wallHoles(p, { cx = 0, cy = 0, width, depth, radius, thick, z0, z1, front = true }) {
    const { cell, rib } = p;
    const flatX = width / 2 - radius - 1, flatY = depth / 2 - radius - 1;
    const cuts = [];
    const sides = hexagons({ u0: cy - flatY, v0: z0, u1: cy + flatY, v1: z1, cell, rib });
    if (sides.length) {
        const profile = section(sides);
        cuts.push(extrudeProfile(profile, cx - width / 2 - 1, cx - width / 2 + thick), extrudeProfile(profile, cx + width / 2 - thick, cx + width / 2 + 1));
    }
    const across = hexagons({ u0: cx - flatX, v0: z0, u1: cx + flatX, v1: z1, cell, rib });
    if (across.length) {
        const profile = section(across);
        cuts.push(extrudeFront(profile, cy + depth / 2 - thick, cy + depth / 2 + 1));
        if (front) cuts.push(extrudeFront(profile, cy - depth / 2 - 1, cy - depth / 2 + thick));
    }
    return cuts;
}

/** The decoration settings every decorated module has (see decor.js). */
export const DECOR = { deco: 'none', decoText: 'OGHAM', decoFrame: false, decoDepth: 1, decoSvg: null };

/**
 * A pattern on a module's front wall: the wall's face at y = faceY, `faceWidth` wide with corners of `radius`, from
 * z0 to z1. The pattern stays on the flat part of the face, and out of the corners' bridge zones.
 */
export function frontDecor(p, ctx, { faceY, faceWidth, radius, z0, z1 }) {
    if (p.deco === 'none' && !p.decoFrame) return null;
    const half = Math.min(faceWidth / 2 - radius - 1, ctx.W / 2 - SPEC.base.band - 1.5);
    if (half < 5 || z1 - z0 < 8) return null;
    const shape = patternShape(p, { x0: -half, x1: half, y0: z0, y1: z1 });
    return shape ? onFront(shape, faceY, p.decoDepth) : null;
}

/** The area for a decorated module's content: its front set back by the relief, so the relief stays out of the band. */
export const decorArea = (p, area) => (p.deco !== 'none' || p.decoFrame ? { ...area, y0: area.y0 + p.decoDepth } : area);

// The modules. Sizes are in cells (w across, d deep); every other size in mm.
export const MODULES = {
    tray: {
        title: 'Tray',
        // A catch-all: a rounded rim, its well with a gentle draft, on a floor above the base
        defaults: { w: 2, d: 3, band: true, height: 24, wall: 2.4, radius: 10, floor: 3, side: 3, dividers: 0, ...BASE, wallHoneycomb: false, ...DECOR, deco: 'knot' },
        content(p, ctx) {
            const area = decorArea(p, ctx.area);
            const width = area.x1 - area.x0 - 2 * p.side;
            const depth = area.y1 - area.y0;
            if (width < 20 || depth < 20) throw new Error('Too small for a tray: make it wider or deeper');
            const radius = Math.min(p.radius, width / 2 - 1, depth / 2 - 1);
            const top = H + p.height;
            const rim = taperedBox(width, depth, radius, H - 0.3, top);
            const innerW = width - 2 * p.wall, innerD = depth - 2 * p.wall;
            const well = taperedBox(innerW, innerD, Math.max(1, radius - p.wall), H + p.floor, top + 1, { scaleTop: 1.04 });
            let tray = rim.subtract(well);
            if (p.wallHoneycomb) {
                const holes = wallHoles(p, { width, depth, radius, thick: p.wall + 0.6, z0: H + p.floor + p.border, z1: top - p.border, front: p.deco === 'none' && !p.decoFrame });
                if (holes.length) tray = tray.subtract(unionAll(holes));
            }
            // Dividers across the well, evenly spaced
            for (let i = 1; i <= p.dividers; i++) {
                const x = -innerW / 2 + (innerW * i) / (p.dividers + 1);
                tray = tray.add(box(x - p.wall / 2, -innerD / 2 - 0.5, H + p.floor - 0.1, x + p.wall / 2, innerD / 2 + 0.5, top - 3).intersect(rim));
            }
            const decor = frontDecor(p, ctx, { faceY: area.y0, faceWidth: width, radius, z0: H + 2.5, z1: top - 2.5 });
            tray = tray.translate([0, (area.y0 + area.y1) / 2, 0]); // the rim was drawn centred on y = 0
            return decor ? tray.add(decor) : tray;
        },
    },

    cup: {
        title: 'Pen cup',
        // A tall cup with a thick floor (it carries the weight of the pens) and a lip around the top
        defaults: { w: 2, d: 3, band: true, height: 74, wall: 2.4, radius: 10, floor: 4, square: true, side: 8, lip: true, ...BASE, wallHoneycomb: false, ...DECOR, deco: 'ogham', decoText: 'PENS', decoFrame: true },
        content(p, ctx) {
            const area = decorArea(p, ctx.area);
            let width = area.x1 - area.x0 - 2 * p.side;
            let depth = area.y1 - area.y0;
            if (p.square) width = depth = Math.min(width, depth);
            if (width < 20 || depth < 20) throw new Error('Too small for a cup: make it wider or deeper');
            const radius = Math.min(p.radius, width / 2 - 1, depth / 2 - 1);
            const top = H + p.height;
            const lip = p.lip ? 1.25 : 0;
            const cy = (area.y0 + area.y1) / 2; // the cup's centre: off 0 when its front is set back for a decoration
            const body = taperedBox(width - 2 * lip, depth - 2 * lip, radius, H - 0.3, top - (p.lip ? 2.5 : 0), { cy });
            const parts = [body];
            if (p.lip) parts.push(taperedBox(width, depth, radius, top - 2.6, top, { cy }));
            const well = taperedBox(width - 2 * lip - 2 * p.wall, depth - 2 * lip - 2 * p.wall, Math.max(1, radius - p.wall - lip), H + p.floor, top + 1, { cy, scaleTop: 1.03 });
            let cup = unionAll(parts).subtract(well);
            if (p.wallHoneycomb) {
                const holes = wallHoles(p, { cy, width: width - 2 * lip, depth: depth - 2 * lip, radius, thick: p.wall + 0.6, z0: H + p.floor + p.border, z1: top - (p.lip ? 2.6 : 0) - p.border, front: p.deco === 'none' && !p.decoFrame });
                if (holes.length) cup = cup.subtract(unionAll(holes));
            }
            const decor = frontDecor(p, ctx, { faceY: cy - depth / 2 + lip, faceWidth: width - 2 * lip, radius, z0: H + 5, z1: top - (p.lip ? 2.6 : 0) - 4 });
            return decor ? cup.add(decor) : cup;
        },
    },

    dock: {
        title: 'Phone dock',
        // The device leans back against a separate backrest, on two pads with a lip, a cable channel between them
        defaults: { w: 3, d: 3, band: true, lean: 13, deviceWidth: 80, deviceHeight: 150, deviceThickness: 15, deviceOffset: 14, restWidth: 121, restHeight: 160, restThickness: 6, padHeight: 6, lip: 5, channel: 26, channelDepth: 6, fit: 0.2, ...BASE, restHoneycomb: false, ...DECOR, deco: 'ogham', decoFrame: true },
        content: (p, ctx) => dockContent(p, ctx),
    },

    tablet: {
        title: 'Tablet dock',
        // The same dock, wider, for a tablet or an e-reader
        defaults: { w: 5, d: 3, band: true, lean: 15, deviceWidth: 180, deviceHeight: 120, deviceThickness: 12, deviceOffset: 0, restWidth: 170, restHeight: 175, restThickness: 7, padHeight: 6, lip: 6, channel: 30, channelDepth: 6, fit: 0.2, ...BASE, restHoneycomb: false, ...DECOR, deco: 'knot', decoFrame: true },
        content: (p, ctx) => dockContent(p, ctx),
    },

    custom: {
        title: 'Custom model',
        // Your own solid (an STL), centred on a base that grows to carry it and keeps the corners free for the bridges
        defaults: { w: 4, d: 3, band: true, model: null, turn: 0, scale: 100, margin: 2, sink: 0.4, autoFit: true, ...BASE },
        content: (p, ctx) => customSolid(p, ctx),
        /** When the model, its turn, scale or margin change, the base is refitted (if `autoFit`). */
        adjust(values, key) {
            if (!values.autoFit || !values.model || !['model', 'turn', 'scale', 'margin', 'autoFit'].includes(key)) return values;
            const cells = fitCells(values.model.size, values);
            return cells ? { ...values, w: cells[0], d: cells[1] } : values;
        },
    },

    gridfinity: {
        title: 'Gridfinity plate',
        // A base with a Gridfinity socket in every cell but the corners (flat, for the bridges): bins stand beside the desk's modules.
        // With `sockets` off it is a plain base: room between modules, a place for a mug or a lamp
        defaults: { w: 5, d: 3, band: true, sockets: true, magnets: false, ...BASE },
        content(p) {
            const cut = p.sockets ? socketCut(p, H) : null;
            return cut ? { cut, pocketTop: plateCeiling(H, p.magnets) } : null;
        },
    },

    card: {
        title: 'Card holder',
        // A block with a slot leaning back: business cards, sticky notes, a small notebook
        defaults: { w: 3, d: 2, band: true, itemWidth: 90, slot: 12, lean: 12, wall: 2.4, blockHeight: 28, floor: 3, ...BASE, ...DECOR, deco: 'dots' },
        content: (p, ctx) => cardContent(p, ctx),
    },
};

/** The settings after a change of `key`: a module may adjust others (the custom model refits its base). */
export const adjustParams = (type, values, key) => (MODULES[type].adjust ? MODULES[type].adjust(values, key) : values);

/**
 * A module's content, in one shape: { add, cut, extras }. content() may return a solid (added on the base), null (a
 * plain base), or { add, cut, extras }: `cut` takes something out of the base (a cable channel, a slot), `pocketTop` lowers the ceiling of the pockets under the
 * base (see basePockets()) when the cut is a wide, shallow one like the Gridfinity sockets, `extras`
 * are separate parts that come with the module ([{ key, name, solid, print }], e.g. a phone dock's backrest), in
 * place on the module.
 */
export function contentOf(type, p, ctx) {
    const c = MODULES[type].content(p, ctx);
    if (!c) return { add: null, cut: null, extras: [] };
    if (typeof c.volume === 'function') return { add: c, cut: null, extras: [] }; // a Manifold
    return { add: c.add ?? null, cut: c.cut ?? null, extras: c.extras ?? [], pocketTop: c.pocketTop };
}

/**
 * Can a bridge reach this hole, from the side (x) and from the front or back (y)? Its zone must be clear of the
 * content (and of the extras, like a backrest) up to `SPEC.bridge.clearHeight` above the base, and the hole mustn't
 * fall in a cut.
 */
export function reachOf(content, hole) {
    const above = [content.add, ...content.extras.map((e) => e.solid)].filter(Boolean);
    if (content.cut) {
        const around = cylinderAt(hole.x, hole.y, 2 * (SPEC.hole.chamber + 1), -1, H + 1);
        if (around.intersect(content.cut).volume() > 0.01) return { x: false, y: false };
    }
    const reach = {};
    for (const along of ['x', 'y']) {
        const zone = unionAll(bridgeZone(hole, along).map(([x0, y0, x1, y1]) => box(x0, y0, H + 0.05, x1, y1, H + SPEC.bridge.clearHeight)));
        reach[along] = above.every((solid) => zone.intersect(solid).volume() < 0.01);
    }
    return reach;
}

/**
 * Build a module: { solid, extras, holes } where holes is every candidate hole, with whether a bridge can reach it
 * from the side or from the front or back (`reach.x`, `reach.y`), and whether it was drilled. `extraHoles` are the
 * planner's T-junction holes (see moduleHoles()).
 *
 * The bridges lie in a recess in the base's top, at every drilled hole, ready for any bridge (see holeRecess()).
 */
export function buildModule(type, params, { extraHoles = [], everyCell = false, pitch = SPEC.pitch, recessClearance = SPEC.bridge.recessClearance } = {}) {
    const m = MODULES[type];
    const p = { ...m.defaults, ...params };
    const ctx = moduleContext(p, pitch);
    const base = baseSolid(p.w, p.d, pitch, { feet: p.feet });
    const content = contentOf(type, p, ctx);
    const holes = moduleHoles(p.w, p.d, { extra: extraHoles, everyCell, pitch });
    for (const hole of holes) {
        hole.reach = reachOf(content, hole);
        hole.drilled = hole.reach.x || hole.reach.y;
    }
    let solid = content.add ? base.add(content.add) : base;
    if (content.cut) solid = solid.subtract(content.cut);
    if (p.band) solid = solid.subtract(bandGroove(p.w, p.d, pitch));
    const recess = holeRecess(holes, p.w, p.d, recessClearance);
    if (recess) solid = solid.subtract(recess);
    if (p.baseHoneycomb) {
        // The pockets keep clear of the content's cuts and of the recess
        const pockets = basePockets(p, ctx, holes, recess ? (content.cut ? content.cut.add(recess) : recess) : content.cut, content.pocketTop);
        if (pockets) solid = solid.subtract(pockets);
    }
    const cutters = holes.filter((h) => h.drilled).map((h) => holeCutter(h.x, h.y, h.angle));
    if (cutters.length) solid = solid.subtract(unionAll(cutters));
    return { solid, extras: content.extras, holes, p, ctx };
}

/** A shallow groove around the base's sides, a decorative band (like a moulding): 0.5 mm deep, 1.6 mm tall. */
function bandGroove(w, d, pitch) {
    const [W, D] = baseSize(w, d, pitch);
    const r = SPEC.base.radius;
    const outer = section([roundedRectPoints(W + 2, D + 2, r + 1)]);
    const inner = section([roundedRectPoints(W - 1, D - 1, r - 0.5)]);
    return outer.subtract(inner).extrude(1.6).translate([0, 0, 5.2]);
}

const cylinderAt = (x, y, diameter, z0, z1) => cylinder(diameter, 'z', x, y, z0, z1, 32);
