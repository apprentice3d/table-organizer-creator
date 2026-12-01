// The basic shapes of Skadis parts. Two ideas carry most of them:
//
// 1. A slot is a stadium: a rectangle with round ends. A slot with chamfered mouths is the convex hull of stadiums
//    at a few depths (wider at the faces, exact in the middle), the same trick as a 45° chamfer on any outline.
// 2. Most accessories are a side profile (in the y-z plane: depth and height) extruded across their width (x):
//    a hook, the lip of a shelf, a peg. So we draw 2D profiles with rectangles and round "strokes", and extrude them.

import { kernel, keep } from './kernel.js';

const SEGMENTS = 8; // segments per quarter circle

/** The outline of a rounded rectangle centred on (cx, cy), as [x, y] points, counter-clockwise. */
export function roundedRectPoints(width, depth, radius, cx = 0, cy = 0, segments = SEGMENTS) {
    const r = Math.max(0.01, Math.min(radius, width / 2 - 0.001, depth / 2 - 0.001));
    const hx = width / 2 - r;
    const hy = depth / 2 - r;
    const points = [];
    for (const [x, y, start] of [[hx, hy, 0], [-hx, hy, 90], [-hx, -hy, 180], [hx, -hy, 270]]) {
        for (let i = 0; i <= segments; i++) {
            const a = ((start + (90 * i) / segments) * Math.PI) / 180;
            points.push([cx + x + r * Math.cos(a), cy + y + r * Math.sin(a)]);
        }
    }
    return points;
}

/** A stadium (a slot): `width` across, `length` along y, centred on (cx, cy). */
export function stadiumPoints(width, length, cx = 0, cy = 0) {
    return roundedRectPoints(width, length, width / 2, cx, cy, 10);
}

/** A circle of `n` points. */
export function circlePoints(diameter, cx = 0, cy = 0, n = 40) {
    return Array.from({ length: n }, (_, i) => {
        const a = (2 * Math.PI * i) / n;
        return [cx + (diameter / 2) * Math.cos(a), cy + (diameter / 2) * Math.sin(a)];
    });
}

/** A 2D shape (CrossSection) from contours. */
export function section(contours) {
    const { CrossSection } = kernel();
    return keep(new CrossSection(contours, 'Positive'));
}

/** A rounded-rectangle prism from z0 to z1 (an outline seen from above, extruded up). */
export function roundedBox(width, depth, radius, z0, z1, cx = 0, cy = 0) {
    return section([roundedRectPoints(width, depth, radius, cx, cy)]).extrude(z1 - z0).translate([0, 0, z0]);
}

/** A box from (x0, y0, z0) to (x1, y1, z1). */
export function box(x0, y0, z0, x1, y1, z1) {
    const { Manifold } = kernel();
    return Manifold.cube([x1 - x0, y1 - y0, z1 - z0]).translate([x0, y0, z0]);
}

/** A cylinder along an axis ('x', 'y' or 'z'), centred on (a, b) in the two other axes, from t0 to t1 along it. */
export function cylinder(diameter, axis, a, b, t0, t1, segments = 32) {
    const { Manifold } = kernel();
    const c = Manifold.cylinder(t1 - t0, diameter / 2, diameter / 2, segments);
    if (axis === 'z') return c.translate([a, b, t0]);
    if (axis === 'y') return c.rotate([-90, 0, 0]).translate([a, t0, b]); // z -> y
    return c.rotate([0, 90, 0]).translate([t0, a, b]);                    // z -> x
}

/** The convex hull of 3D points. */
export function hull(points) {
    return kernel().Manifold.hull(points);
}

/**
 * Extrude a side profile across the width: `profile` is a CrossSection drawn in the y-z plane (its 2D x is our y,
 * its 2D y is our z), extruded from x0 to x1. The axes are swapped with warp(); the swap is a rotation, so the solid
 * stays valid.
 */
export function extrudeProfile(profile, x0, x1) {
    return profile.extrude(x1 - x0).warp((v) => {
        const [a, b, c] = [v[0], v[1], v[2]];
        v[0] = c + x0;
        v[1] = a;
        v[2] = b;
    });
}

/**
 * The same for a profile drawn in the x-z plane (its 2D x is our x, its 2D y is our z), extruded across the depth from
 * y0 to y1: a cut through a front or back wall. (a, b, c) -> (a, -c, b) is a rotation too.
 */
export function extrudeFront(profile, y0, y1) {
    return profile.extrude(y1 - y0).warp((v) => {
        const [a, b, c] = [v[0], v[1], v[2]];
        v[0] = a;
        v[1] = y1 - c;
        v[2] = b;
    });
}

/** A rectangle in a profile, from (y0, z0) to (y1, z1). */
export function rect(y0, z0, y1, z1) {
    return [[Math.min(y0, y1), Math.min(z0, z1)], [Math.max(y0, y1), Math.min(z0, z1)],
        [Math.max(y0, y1), Math.max(z0, z1)], [Math.min(y0, y1), Math.max(z0, z1)]];
}

/** A stroke in a profile: a bar of `thickness` with round ends, from p0 to p1 (the hull of two circles). */
export function stroke(p0, p1, thickness) {
    const { CrossSection } = kernel();
    return CrossSection.hull([section([circlePoints(thickness, ...p0, 24)]), section([circlePoints(thickness, ...p1, 24)])]);
}

/** A polyline of strokes, e.g. the arm and tip of a hook. */
export function polyline(points, thickness) {
    return union2D(points.slice(1).map((p, i) => stroke(points[i], p, thickness)));
}

/** Union of many 2D shapes. Accepts CrossSections and point lists. */
export function union2D(shapes) {
    const { CrossSection } = kernel();
    const list = shapes.filter(Boolean).map((s) => (Array.isArray(s) ? section([s]) : s));
    if (list.length === 1) return list[0];
    return CrossSection.union(list);
}

/** Union of many solids at once (much faster than adding them one by one). */
export function unionAll(solids) {
    const { Manifold } = kernel();
    const list = solids.filter(Boolean);
    if (list.length === 0) return null;
    if (list.length === 1) return list[0];
    return Manifold.union(list);
}
