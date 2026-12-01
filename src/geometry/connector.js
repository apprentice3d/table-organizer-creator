// The connector: keyed holes in the bases, a bridge across the seam, and a keeper (a quarter-turn pin) in each hole.
//
//   1. Lay a bridge across the seam, its holes over the bases' holes.
//   2. Push a keeper through each, its wing along the slot, down into the chamber under the base's shelf.
//   3. Turn it a quarter turn: the wing is now under the shelf, and the keeper's head holds the bridge down.
//
// On a grid, a hole near a base's corner can take a bridge from the side (along x) or from the front or back (along
// y). So the slot of every hole points along the diagonal from the grid point it belongs to: then the same bridge,
// turned, fits every seam (see bridgePlacement()).

import { SPEC, HOLE_OFFSET } from './spec.js';
import { kernel } from './kernel.js';
import { circlePoints, roundedRectPoints, section, cylinder, box, unionAll } from './shapes.js';

const H = SPEC.base.height;
const T = SPEC.bridge.thickness;
const R = SPEC.bridge.recess;
const K = SPEC.keeper;
const HOLE = SPEC.hole;

/** The keyed slot, seen from above: the round bore and the slot for the wing, along `angle` (degrees). */
export function keyedProfile(angle, clearance = 0) {
    const { CrossSection } = kernel();
    const round = section([circlePoints(2 * (HOLE.bore + clearance), 0, 0, 40)]);
    const slot = section([roundedRectPoints(HOLE.slotLength + 2 * clearance, HOLE.slotWidth + 2 * clearance, 0.45, 0, 0, 4)]);
    return CrossSection.union([round, slot]).rotate(angle);
}

/** What a hole takes out of a base: the chamber under the shelf (open at the bottom), and the keyed slot above it. */
export function holeCutter(x, y, angle, clearance = 0) {
    const chamber = cylinder(2 * (HOLE.chamber + clearance), 'z', 0, 0, -1, HOLE.chamberTop, 48);
    const entry = keyedProfile(angle, clearance).extrude(H + 1 - HOLE.entryBottom).translate([0, 0, HOLE.entryBottom]);
    return chamber.add(entry).translate([x, y, 0]);
}

/**
 * The bridges. Every bridge joins the modules around one grid point: its holes are HOLE_OFFSET from the point,
 * diagonally, one in each module's corner, their slots along the diagonals (like the bases' holes). Three kinds, by
 * their number of holes, each drawn in the point's frame (the point at the origin), lying on z = 0:
 *
 *   2: a straight bridge, holes in the quadrants (-1, +1) and (+1, +1): across a seam
 *   3: an L, holes in (-1, +1), (+1, +1) and (-1, -1): three modules, two side by side and one in front or behind
 *   4: a frame (a square loop of four arms, its middle open), holes in all four: four modules meeting at a point
 *
 * Turned by quarter turns about the point, they fit every case: the slots, pointing at the point, turn with them.
 */
export const LINK_QUADRANTS = {
    2: [[-1, 1], [1, 1]],
    3: [[-1, 1], [1, 1], [-1, -1]],
    4: [[-1, 1], [1, 1], [1, -1], [-1, -1]],
};

/** A bridge's outline seen from above, in the grid point's frame (its holes not cut). */
export function linkOutline(kind = 2) {
    const { CrossSection } = kernel();
    const r = SPEC.bridge.radius;
    const o = HOLE_OFFSET;
    const quads = LINK_QUADRANTS[kind];
    const disc = ([qx, qy]) => section([circlePoints(2 * r, qx * o, qy * o, 48)]);
    let outline;
    const arms = linkArms(quads);
    // Each arm: two discs and the neck between them (an L is two arms sharing a disc, a frame is four arms in a loop)
    outline = CrossSection.union(arms.flatMap(([a, b]) => {
        const [x0, y0, x1, y1] = [a[0] * o, a[1] * o, b[0] * o, b[1] * o];
        const along = y0 === y1;
        const neck = along
            ? roundedRectPoints(Math.abs(x1 - x0), SPEC.bridge.width, 0.01, (x0 + x1) / 2, y0, 1)
            : roundedRectPoints(SPEC.bridge.width, Math.abs(y1 - y0), 0.01, x0, (y0 + y1) / 2, 1);
        return [disc(a), disc(b), section([neck])];
    }));
    return outline;
}

export function linkSolid(kind = 2, { clearance = 0, ornament = true } = {}) {
    const quads = LINK_QUADRANTS[kind];
    const arms = linkArms(quads);
    const o = HOLE_OFFSET;
    const outline = linkOutline(kind);
    let solid = outline.extrude(T);
    if (ornament) {
        // A small raised diamond on each arm, with a sunken centre: the top side
        const diamond = (a, b, x, y) => section([[[x + a, y], [x, y + b], [x - a, y], [x, y - b]]]);
        const spots = arms.map(([a, b]) => [((a[0] + b[0]) / 2) * o, ((a[1] + b[1]) / 2) * o, a[1] === b[1] ? 0 : 90]);
        for (const [x, y, turn] of spots) {
            const raised = diamond(4.5, 3.25, 0, 0).extrude(0.65).translate([0, 0, T - 0.01]);
            const sunk = diamond(2.45, 1.75, 0, 0).extrude(1).translate([0, 0, T + 0.18]);
            solid = solid.add(raised.subtract(sunk).rotate([0, 0, turn]).translate([x, y, 0]));
        }
    }
    const holes = quads.map(([qx, qy]) =>
        keyedProfile((Math.atan2(qy, qx) * 180) / Math.PI, clearance).extrude(T + 4).translate([qx * o, qy * o, -1]));
    return solid.subtract(unionAll(holes));
}

/**
 * The corner cap: fills the recess at a corner hole that no bridge uses (an outer corner of the desk): a disc round the
 * hole and a neck to each of the base's two edges, 4 mm thick, so it sits flush; a keeper through its keyed hole locks it,
 * and it covers the open hole. Drawn like a bridge, in the frame of the hole's grid point (the origin) with the hole in
 * the quadrant (+1, +1); turned by quarter turns about the point it fits the other three corners (see capTurn()).
 */
export function capSolid({ clearance = 0 } = {}) {
    const { CrossSection } = kernel();
    const o = HOLE_OFFSET, end = SPEC.gap / 2; // the necks stop at the base's edge, half the gap from the grid line
    const disc = section([circlePoints(2 * SPEC.bridge.radius, o, o, 48)]);
    const neckX = section([roundedRectPoints(o - end, SPEC.bridge.width, 0.01, (o + end) / 2, o, 1)]);
    const neckY = section([roundedRectPoints(SPEC.bridge.width, o - end, 0.01, o, (o + end) / 2, 1)]);
    const hole = keyedProfile(45, clearance).extrude(T + 4).translate([o, o, -1]);
    return CrossSection.union([disc, neckX, neckY]).extrude(T).subtract(hole);
}

/** The cap's turn for a hole in the quadrant (sx, sy) of its grid point: 0, 90, 180 or 270°. */
export const capTurn = (sx, sy) => (((Math.atan2(sy, sx) * 180) / Math.PI - 45) % 360 + 360) % 360;

/** The arms of a link: the pairs of its quadrants side by side (differing in one sign). */
export function linkArms(quads) {
    const arms = [];
    for (let i = 0; i < quads.length; i++) {
        for (let j = i + 1; j < quads.length; j++) {
            const [a, b] = [quads[i], quads[j]];
            if ((a[0] === b[0]) !== (a[1] === b[1])) arms.push([a, b]);
        }
    }
    return arms;
}

/**
 * The quarter turn (0, 90, 180 or 270 degrees) that brings a link's own quadrants onto these, or null if none does.
 * A quarter turn takes the quadrant (a, b) to (-b, a).
 */
export function linkTurn(quads) {
    const key = (list) => list.map(([a, b]) => `${a},${b}`).sort().join(' ');
    const want = key(quads);
    let turned = LINK_QUADRANTS[quads.length];
    for (let k = 0; k < 4; k++) {
        if (key(turned) === want) return k * 90;
        turned = turned.map(([a, b]) => [-b, a]);
    }
    return null;
}

/** A straight bridge, centred on its middle (for the connector page and tests): the 2-link, moved by -HOLE_OFFSET in y. */
export function bridgeSolid(options) {
    return linkSolid(2, options).translate([0, -HOLE_OFFSET, 0]);
}

/**
 * The keeper, standing in its hole (z from the base's bottom), with its wing and its head slot along x. Its length
 * follows the base and the bridge (sunk in its recess, so the head is at the base's top): the head rests on the bridge, the wing hangs just under the shelf.
 */
export function keeperSolid({ clearance = 0 } = {}) {
    const top = H + T - R; // the bridge's top: the bridge sits in a recess, flush with the base
    const headBottom = top + 0.06;
    const headTop = headBottom + 2.37;
    const { Manifold } = kernel();
    const head = cylinder(2 * K.head, 'z', 0, 0, headBottom, headTop, 48);
    const crown = Manifold.cylinder(0.65, K.head, K.head - 0.7, 48).translate([0, 0, headTop - 0.08]);
    const stem = cylinder(2 * (K.stem - clearance), 'z', 0, 0, K.wingBottom + 0.05, headBottom + 0.11, 40);
    // The end of the stem tapers in, so it finds the hole
    const tip = Manifold.cylinder(K.wingBottom + 0.05 - 0.62, 2.36, K.stem - clearance, 40).translate([0, 0, 0.62]);
    // The wing: narrow at the bottom, wide at the top (so it prints without supports: the keeper prints head down)
    const wing = section([roundedRectPoints(K.wingLength, K.wingWidth - 2 * clearance, 0.39, 0, 0, 3)])
        .extrude(K.wingTop - K.wingBottom, 0, 0, [K.wingTaper, 1])
        .translate([0, 0, K.wingBottom]);
    const slot = box(-K.slotLength / 2, -K.slotWidth / 2, headTop - 0.56, K.slotLength / 2, K.slotWidth / 2, headTop + 2);
    return unionAll([head, crown, stem, tip, wing]).subtract(slot);
}

/** The keeper's print pose: head down on the bed, so the wing's taper faces up. */
export const KEEPER_PRINT = [180, 0, 0];

/**
 * A module's holes, in its own frame (centred on its base). A w × d module's grid points are the corners of its
 * cells: (i, j) for i = 0..w, j = 0..d. A hole belongs to a grid point on the outline and to one of the module's
 * cells at that point: it's HOLE_OFFSET from the point, diagonally into that cell, its slot along that diagonal.
 *
 * Every corner has one. The other points on the outline (where a smaller neighbour's corner may meet this edge) have
 * two, one in each cell: `extra` lists the ones to add, as { i, j, sx, sy }; `everyCell` adds all of them.
 */
export function moduleHoles(w, d, { extra = [], everyCell = false, pitch = SPEC.pitch } = {}) {
    const holes = new Map();
    const add = (i, j, sx, sy) => {
        const key = `${i},${j},${sx},${sy}`;
        if (holes.has(key)) return;
        const x = (i - w / 2) * pitch + sx * HOLE_OFFSET;
        const y = (j - d / 2) * pitch + sy * HOLE_OFFSET;
        holes.set(key, { key, i, j, sx, sy, x, y, angle: (Math.atan2(sy, sx) * 180) / Math.PI });
    };
    add(0, 0, 1, 1);
    add(w, 0, -1, 1);
    add(0, d, 1, -1);
    add(w, d, -1, -1);
    if (everyCell) {
        for (let i = 1; i < w; i++) for (const sx of [-1, 1]) { add(i, 0, sx, 1); add(i, d, sx, -1); }
        for (let j = 1; j < d; j++) for (const sy of [-1, 1]) { add(0, j, 1, sy); add(w, j, -1, sy); }
    }
    for (const h of extra) add(h.i, h.j, h.sx, h.sy);
    return [...holes.values()];
}

/**
 * Where the space above a hole must stay clear for a bridge to reach it: the bridge's round end around the hole, and
 * its neck to the base's edge, towards the neighbour (`along`: 'x' for a side seam, 'y' for a front or back one).
 * A little wider than the bridge, for fingers and the keeper's head. Returns [x0, y0, x1, y1] boxes in the module's
 * frame (a square around the hole, and a strip to the edge).
 */
export function bridgeZone(hole, along) {
    const r = SPEC.bridge.radius + 1;
    const zone = [[hole.x - r, hole.y - r, hole.x + r, hole.y + r]];
    if (along === 'x') {
        const edge = hole.x - hole.sx * HOLE_OFFSET;
        zone.push([Math.min(edge, hole.x), hole.y - r, Math.max(edge, hole.x), hole.y + r]);
    } else {
        const edge = hole.y - hole.sy * HOLE_OFFSET;
        zone.push([hole.x - r, Math.min(edge, hole.y), hole.x + r, Math.max(edge, hole.y)]);
    }
    return zone;
}

/** The keeper's turn when locked in a hole: a quarter turn from its slot. */
export const keeperTurn = (hole) => hole.angle + 90;

export { H as BASE_TOP };

/**
 * The recess for bridges in a base, as a solid to subtract, from R below the base's top. It fits the 2-hole bridge, with
 * `clearance` of play all round, at every drilled hole, in every direction a bridge can leave it: a disc around the hole,
 * and a neck towards each seam the hole can cross (from a corner: along x and along y), and, where a base has two holes at
 * one point of an edge, a neck between them.
 *
 * It does not follow the bridges laid today: a printed module must take a bridge across any of its seams later. And it
 * holds every kind: the 3-hole L is two 2-hole arms sharing a disc, and the 4-hole frame is four arms in a loop, so each
 * lies in the recesses of the modules it joins. (Each arm is the same disc, neck, disc; that is why the 4-hole bridge is
 * a frame, not a plate.) A direction no bridge takes is left as an empty channel to the base's edge.
 */
export function holeRecess(holes, w, d, clearance = SPEC.bridge.recessClearance) {
    const { CrossSection } = kernel();
    const r = SPEC.bridge.radius + clearance, half = SPEC.bridge.width / 2 + clearance;
    const rect = (x0, y0, x1, y1) => section([[[Math.min(x0, x1), Math.min(y0, y1)], [Math.max(x0, x1), Math.min(y0, y1)], [Math.max(x0, x1), Math.max(y0, y1)], [Math.min(x0, x1), Math.max(y0, y1)]]]);
    const shapes = [];
    const at = new Map();
    for (const h of holes.filter((x) => x.drilled)) {
        shapes.push(section([circlePoints(2 * r, h.x, h.y, 48)]));
        const edge = [h.x - h.sx * HOLE_OFFSET, h.y - h.sy * HOLE_OFFSET]; // the grid point the hole belongs to
        if (h.i === 0 || h.i === w) shapes.push(rect(h.x, h.y - half, edge[0], h.y + half));
        if (h.j === 0 || h.j === d) shapes.push(rect(h.x - half, h.y, h.x + half, edge[1]));
        const k = `${h.i},${h.j}`;
        at.set(k, [...(at.get(k) ?? []), h]);
    }
    for (const pair of at.values()) {
        if (pair.length !== 2) continue;
        const [a, b] = pair;
        shapes.push(a.sy === b.sy ? rect(a.x, a.y - half, b.x, a.y + half) : rect(a.x - half, a.y, a.x + half, b.y));
    }
    return shapes.length ? recessSolid(CrossSection.union(shapes)) : null;
}

const recessSolid = (shape) => shape.extrude(R + 0.01).translate([0, 0, H - R]);
