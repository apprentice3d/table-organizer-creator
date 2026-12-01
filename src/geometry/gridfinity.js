// The Gridfinity plate: a base whose top has a Gridfinity socket in every cell (the negative of a bin's foot), so
// Gridfinity bins drop in beside the rest of the desk. The grid is 42 mm, like this app's, so the sockets line up with
// the base's cells. The profile is the one of Gridfinity Creator's baseplate: a 45° chamfer, a vertical band, a small chamfer.
//
// The four corner cells stay flat: the keyed holes are there, and a bridge needs a flat top. (A hole that falls in a
// socket is simply left out, by the reach check in modules.js.)

import { SPEC } from './spec.js';
import { kernel, keep } from './kernel.js';
import { roundedRectPoints, cylinder, unionAll } from './shapes.js';

export const SOCKET = Object.freeze({
    topChamfer: 2.15,
    vertical: 1.8,
    bottomChamfer: 0.7,
    height: 4.65,       // 2.15 + 1.8 + 0.7
    cornerRadius: 4,    // of the 42 mm opening
});
export const MAGNET = Object.freeze({ diameter: 6.5, depth: 2.4, offset: 13 }); // for 6 × 2 mm discs, 13 mm from a cell's centre
// The foot of a Gridfinity bin, from the bottom up: 0.8 mm chamfer, 1.8 mm band, 2.15 mm chamfer; 41.5 mm across (0.5 less than the cell)
export const FOOT = Object.freeze({ bottomChamfer: 0.8, vertical: 1.8, topChamfer: 2.15, height: 4.75, size: 41.5, cornerRadius: 3.75 });
const FLOOR = 1.2;       // mm of solid under a socket, with no magnets (a few layers)
const MAGNET_SKIN = 0.8; // mm of solid under a magnet's pocket

/** The cells of a w × d base that get a socket: all but the corner cells. [{ i, j, x, y }], centres in the module's frame. */
export function socketCells(w, d, pitch = SPEC.pitch) {
    const cells = [];
    for (let i = 0; i < w; i++) {
        for (let j = 0; j < d; j++) {
            if ((i === 0 || i === w - 1) && (j === 0 || j === d - 1)) continue;
            cells.push({ i, j, x: (i + 0.5 - w / 2) * pitch, y: (j + 0.5 - d / 2) * pitch });
        }
    }
    return cells;
}

/** The centres of all the cells of a w × d base: [{ x, y }]. */
export function cellCentres(w, d, pitch = SPEC.pitch) {
    const cells = [];
    for (let i = 0; i < w; i++) for (let j = 0; j < d; j++) cells.push({ i, j, x: (i + 0.5 - w / 2) * pitch, y: (j + 0.5 - d / 2) * pitch });
    return cells;
}

/** The Gridfinity feet under a w × d base: one foot per cell, each a hull of three rounded rectangles stacked. */
export function feetSolid(w, d, pitch = SPEC.pitch) {
    const { Manifold } = kernel();
    const { bottomChamfer, vertical, topChamfer, height, size, cornerRadius } = FOOT;
    const sections = [[bottomChamfer + topChamfer, 0], [topChamfer, bottomChamfer], [topChamfer, bottomChamfer + vertical], [0, height]];
    return unionAll(cellCentres(w, d, pitch).map(({ x, y }) => {
        const points = [];
        for (const [inset, z] of sections) {
            for (const [px, py] of roundedRectPoints(size - 2 * inset, size - 2 * inset, cornerRadius - inset, x, y)) points.push([px, py, z]);
        }
        return Manifold.hull(points);
    }));
}

/** How many bins a w × d plate takes (one per socket). */
export const binCount = (w, d) => socketCells(w, d).length;

/** The lowest the pockets under the base may reach: below the sockets (and their magnets), with a skin of plastic. */
export const plateCeiling = (top, magnets) => top - SOCKET.height - (magnets ? MAGNET.depth + MAGNET_SKIN : FLOOR);

/** The sockets (and the magnet pockets) as one solid to cut from a base whose top is at `top`, or null if no socket fits this size. */
export function socketCut(p, top) {
    const cells = socketCells(p.w, p.d);
    if (!cells.length) return null; // too small for one: the corner cells stay flat, so it takes at least 3 × 2 cells
    const { Manifold } = kernel();
    const { topChamfer, vertical, bottomChamfer, cornerRadius, height } = SOCKET;
    const floor = top - height;
    const sections = [[-0.01, top + 0.01], [topChamfer, top - topChamfer], [topChamfer, top - topChamfer - vertical], [topChamfer + bottomChamfer, floor]];
    const cuts = [];
    for (const { x, y } of cells) {
        const points = [];
        for (const [inset, z] of sections) {
            for (const [px, py] of roundedRectPoints(SPEC.pitch - 2 * inset, SPEC.pitch - 2 * inset, cornerRadius - inset, x, y)) points.push([px, py, z]);
        }
        cuts.push(Manifold.hull(points));
        if (p.magnets) {
            for (const [sx, sy] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) {
                cuts.push(cylinder(MAGNET.diameter, 'z', x + sx * MAGNET.offset, y + sy * MAGNET.offset, floor - MAGNET.depth, floor + 0.01, 24));
            }
        }
    }
    return unionAll(cuts);
}
