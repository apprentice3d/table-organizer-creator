// The "Custom model" module: your own solid (from an STL file) stood on a base that grows to carry it, with the same
// keyed holes as every other module, so it joins the rest of the desk.
//
// The models live in a registry in the geometry worker ({ positions, indices } per id, sent by the page, which keeps
// them in IndexedDB: a model is too big for localStorage). A module's params hold only { id, name, size }.

import { SPEC, baseSize } from './spec.js';
import { kernel, keep } from './kernel.js';
import { bridgeZone, moduleHoles } from './connector.js';

const H = SPEC.base.height;
const registry = new Map();

export function registerModel(id, mesh) {
    registry.set(id, mesh);
}
export const hasModel = (id) => registry.has(id);

/** The model's footprint once turned by `turn` degrees (0, 90, 180, 270) and scaled: [width, depth]. */
export function footprint(size, turn = 0, scale = 100) {
    const k = scale / 100;
    const swap = Math.round(turn / 90) % 2 !== 0;
    return swap ? [size[1] * k, size[0] * k] : [size[0] * k, size[1] * k];
}

/** Do the boxes [x0, y0, x1, y1] and the model's footprint (centred, `half` = half width and depth) overlap? */
const hits = (zone, [hw, hd]) => zone.some(([x0, y0, x1, y1]) => x0 < hw && x1 > -hw && y0 < hd && y1 > -hd);

/**
 * The smallest base, in cells, that carries a model of this footprint: it fits inside the outline (with `margin` to
 * spare) and clears the bridge zone of every corner hole, from the side or from the front and back (so each corner
 * can be joined). Returns [w, d], or null if nothing up to `max` cells fits.
 */
export function fitCells(size, { turn = 0, scale = 100, margin = 2, max = 6 } = {}) {
    const [fw, fd] = footprint(size, turn, scale);
    const half = [fw / 2 + margin, fd / 2 + margin];
    let best = null;
    for (let w = 1; w <= max; w++) {
        for (let d = 1; d <= max; d++) {
            const [W, D] = baseSize(w, d);
            if (2 * half[0] > W || 2 * half[1] > D) continue;
            const joinable = moduleHoles(w, d).every((hole) => !hits(bridgeZone(hole, 'x'), half) || !hits(bridgeZone(hole, 'y'), half));
            if (!joinable) continue;
            const key = [w * d, Math.abs(w - d)];
            if (!best || key[0] < best.key[0] || (key[0] === best.key[0] && key[1] < best.key[1])) best = { w, d, key };
        }
    }
    return best ? [best.w, best.d] : null;
}

/**
 * The model as a solid, in place on the base: turned, scaled, centred on the base, its bottom `sink` mm into the base's
 * top. Throws if it isn't loaded, isn't a closed solid, or doesn't fit the base.
 */
export function customSolid(p, ctx) {
    const meta = p.model;
    if (!meta?.id) throw new Error('Choose a model first: import an STL file on the Custom tab');
    const model = registry.get(meta.id);
    if (!model) throw new Error(`The model “${meta.name}” is not loaded: import its file again`);
    const [fw, fd] = footprint(meta.size, p.turn, p.scale);
    if (fw + 2 * p.margin > ctx.W + 1e-6 || fd + 2 * p.margin > ctx.D + 1e-6) {
        const need = fitCells(meta.size, p);
        throw new Error(`The model (${fw.toFixed(0)} × ${fd.toFixed(0)} mm) is too big for ${p.w} × ${p.d} cells${need ? `: use at least ${need[0]} × ${need[1]}` : ''}`);
    }
    const { Manifold, Mesh } = kernel();
    let solid;
    try {
        solid = keep(new Manifold(new Mesh({ numProp: 3, vertProperties: model.positions, triVerts: model.indices })));
    } catch (error) {
        throw new Error(`“${meta.name}” is not a closed solid (${error.message}): repair it in your CAD program or the slicer, then import it again`);
    }
    solid = solid.scale(p.scale / 100).rotate([0, 0, p.turn]);
    const { min, max } = solid.boundingBox();
    return solid.translate([-(min[0] + max[0]) / 2, -(min[1] + max[1]) / 2, H - p.sink - min[2]]);
}
