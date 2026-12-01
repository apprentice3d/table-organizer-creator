// The phone and tablet docks. The device leans back against a backrest, its bottom on two pads with a lip in front;
// a cable channel runs between the pads from the front edge. The backrest is a separate part: printed flat (the
// best surface for a relief, and the strongest way for a tall thin plate), it slides into an angled slot in the base,
// along its own slope, and lifts out the same way.
//
// The backrest's frame: u across (x), v up along the board, w through it (towards the front). In place, it leans back
// by `lean`: (u, v, w) -> (u, yb + v sin(lean) - w cos(lean), H + v cos(lean) + w sin(lean)), where yb is where its
// back face meets the base. That's a turn of 90° - lean about x, then a shift.

import { SPEC } from './spec.js';
import { roundedRectPoints, section, box, unionAll } from './shapes.js';
import { patternShape, frameShape, onFace, rectRegion } from './decor.js';
import { hexagons } from './honeycomb.js';
import { frontDecor } from './modules.js';

const H = SPEC.base.height;
const rad = (deg) => (deg * Math.PI) / 180;

/** A box in the backrest's frame (u0..u1, v0..v1, w0..w1), put in place. */
function boardBox(u0, v0, w0, u1, v1, w1, place) {
    return place(box(u0, v0, w0, u1, v1, w1));
}

/**
 * The dock: { add, cut, extras }. `p`: lean (degrees back from upright), device (its width, thickness with the
 * case), backrest (width, height, thickness), pads, lip and channel.
 */
export function dockLayout(p, ctx) {
    const { area } = ctx;
    const lean = rad(p.lean);
    const [sin, cos, tan] = [Math.sin(lean), Math.cos(lean), Math.tan(lean)];
    const t = p.restThickness;
    const lipT = 4; // the lip's thickness, front to back
    // Work back from the front: the lip just inside the front band, the device's front-bottom corner behind it, its
    // back-bottom corner on the backrest's front face at the pads' top. That gives yb.
    const lipFront = area.y0 + 1;
    const lipBack = lipFront + lipT;
    const corner = lipBack + 1 + cos * p.deviceThickness;      // the device's back-bottom corner (y), at z = H + padHeight
    const yb = corner + t / cos - tan * p.padHeight;            // the backrest's back face at the base's top
    const frontAtBase = yb - t / cos;                           // its front face, at the base's top
    const v0 = (p.padHeight - sin * t) / cos;                   // the device's bottom, along the backrest
    if (yb > area.y1) throw new Error('Not deep enough for this dock: add a cell of depth, or set a thinner device');
    /** Put a solid made in the backrest's frame in place. */
    const place = (solid) => solid.rotate([90 - p.lean, 0, 0]).translate([0, yb, H]);
    return { lean, sin, cos, tan, t, lipT, lipFront, lipBack, yb, frontAtBase, v0, place };
}

export function dockContent(p, ctx) {
    const { W, D } = ctx;
    const { sin, t, lipT, lipFront, lipBack, frontAtBase, place } = dockLayout(p, ctx);
    const padH = p.padHeight;

    // The pads and their lips: one each side of the channel, under the device's bottom
    const off = p.deviceOffset;
    const padW = Math.max(12, Math.min(40, (p.deviceWidth - p.channel) / 2 - 4));
    const padX = p.channel / 2 + padW / 2 + 1;
    if (Math.abs(off) + padX + padW / 2 > W / 2 - 2) throw new Error('The device doesn’t fit on the base: add a cell of width, or move it to the middle');
    const padBack = frontAtBase - 0.4;
    const lipTop = H + padH + sin * p.deviceThickness + p.lip;
    const add = [];
    for (const s of [-1, 1]) {
        const x = off + s * padX;
        add.push(section([roundedRectPoints(padW, padBack - lipFront, 2.5, x, (padBack + lipFront) / 2)]).extrude(padH + 0.3).translate([0, 0, H - 0.3]));
        add.push(section([roundedRectPoints(padW, lipT, 1.6, x, (lipFront + lipBack) / 2)]).extrude(lipTop - H + 0.3).translate([0, 0, H - 0.3]));
    }

    // The backrest: a plate with rounded top corners, cut flat at the base's top, and a tongue below it that goes into
    // the slot. The tongue is narrower than the plate, and away from the corners' holes. Its back face is the plate's back face:
    // that is the face down on the print bed, and a tongue set back from it would hang 0.6 mm above the bed and need support.
    const restW = Math.min(p.restWidth, W - 4);
    const tongueW = Math.min(restW - 16, W - 2 * (SPEC.hole.inset + SPEC.hole.chamber + 4));
    const tongueL = 8;
    const plate = section([roundedRectPoints(restW, p.restHeight + 10, Math.min(10, restW / 4), 0, (p.restHeight + 10) / 2 - 10)]).extrude(t);
    let above = place(plate).intersect(box(-W, -D, H, W, D, H + p.restHeight + 50));
    const relief = backrestDecor(p, restW, dockLayout(p, ctx).v0);
    if (p.restHoneycomb) {
        const holes = backrestHoles(p, restW, relief);
        if (holes) above = above.subtract(place(holes));
    }
    const tongue = boardBox(-tongueW / 2, -tongueL, 0, tongueW / 2, 1, t - 0.6, place);
    let backrest = above.add(tongue);
    if (relief) backrest = backrest.add(place(onFace(relief, t, p.decoDepth)).intersect(box(-W, -D, H + 0.5, W, D, H + p.restHeight + 50)));

    // The slot: the tongue with clearance, open along the slope (so the backrest slides in), cut into the base
    const c = p.fit;
    const slot = boardBox(-tongueW / 2 - c, -tongueL - c, -c, tongueW / 2 + c, 40, t - 0.6 + c, place);
    const cut = [slot];
    if (p.channel > 0) cut.push(box(off - p.channel / 2, -D / 2 - 1, H - p.channelDepth, off + p.channel / 2, frontAtBase - 1.5, H + 1));

    return {
        add: unionAll(add),
        cut: unionAll(cut),
        extras: [{ key: 'backrest', name: 'Backrest', solid: backrest, print: [p.lean - 90, 0, 0] }],
    };
}

/**
 * Hexagonal holes through the backrest, in its frame (u across, v up, w through it), as a solid to subtract. They keep
 * `border` away from the plate's edge and from the base (where the tongue is), and 2 mm away from the decoration, so
 * the relief and its frame stay whole. Printed flat, the holes are vertical: nothing to support.
 */
function backrestHoles(p, restW, relief) {
    const outline = section([roundedRectPoints(restW, p.restHeight + 10, Math.min(10, restW / 4), 0, (p.restHeight + 10) / 2 - 10)]);
    const inner = outline.offset(-p.border, 'Round');
    const rings = hexagons({ u0: -restW / 2, v0: p.border, u1: restW / 2, v1: p.restHeight, cell: p.cell, rib: p.rib });
    const guard = relief ? relief.offset(2, 'Round') : null;
    const kept = rings.filter((ring) => {
        const hole = section([ring]);
        return hole.subtract(inner).area() < 1e-6 && (!guard || hole.intersect(guard).area() <= 1e-6);
    });
    return kept.length ? section(kept).extrude(p.restThickness + 2).translate([0, 0, -1]) : null;
}

/**
 * The backrest's decoration, in its frame (u across, v up): kept off the part the device covers. The motif goes in
 * the biggest free strip beside or above the device; the frame runs around the whole backrest, behind nothing.
 */
function backrestDecor(p, restW, v0) {
    if (p.deco === 'none' && !p.decoFrame) return null;
    const m = 3.5;
    const board = { x0: -restW / 2 + m, x1: restW / 2 - m, y0: m, y1: p.restHeight - m };
    const device = { x0: p.deviceOffset - p.deviceWidth / 2 - 1.5, x1: p.deviceOffset + p.deviceWidth / 2 + 1.5, y0: -20, y1: v0 + p.deviceHeight + 1.5 };
    const region = rectRegion(board, 8).subtract(rectRegion(device));
    const strips = [
        { x0: board.x0, x1: device.x0 - 1.5, y0: board.y0, y1: board.y1 },
        { x0: device.x1 + 1.5, x1: board.x1, y0: board.y0, y1: board.y1 },
        { x0: board.x0, x1: board.x1, y0: device.y1 + 1.5, y1: board.y1 },
    ].filter((r) => r.x1 - r.x0 >= 10 && r.y1 - r.y0 >= 10);
    strips.sort((a, b) => (b.x1 - b.x0) * (b.y1 - b.y0) - (a.x1 - a.x0) * (a.y1 - a.y0));
    const parts = [];
    if (strips.length && p.deco !== 'none') parts.push(patternShape({ ...p, decoFrame: false }, inset(strips[0], p.decoFrame ? 2.5 : 0), region));
    if (p.decoFrame) parts.push(frameShape(board, 1.4, 8)?.intersect(region));
    const list = parts.filter((x) => x && !x.isEmpty());
    if (!list.length) return null;
    return list.length > 1 ? list[0].add(list[1]) : list[0];
}

const inset = ({ x0, y0, x1, y1 }, d) => ({ x0: x0 + d, y0: y0 + d, x1: x1 - d, y1: y1 - d });

/** The card holder: a block with a slot leaning back, for business cards or sticky notes. */
export function cardContent(p, ctx) {
    const { area } = ctx;
    const lean = rad(p.lean);
    const width = p.itemWidth + 2 * p.wall + 2;
    if (width > area.x1 - area.x0) throw new Error('The cards are wider than the base: add a cell of width');
    const depth = Math.min(area.y1 - area.y0, p.slot + 2 * p.wall + p.blockHeight * Math.tan(lean) + 6);
    const y0 = (area.y0 + area.y1) / 2 - depth / 2;
    const top = H + p.blockHeight;
    const block = section([roundedRectPoints(width, depth, 3, 0, y0 + depth / 2)]).extrude(p.blockHeight + 0.3).translate([0, 0, H - 0.3]);
    // The slot, leaning back: a box turned about its front-bottom edge
    const bottom = H + p.floor;
    const slotFront = y0 + p.wall + 2;
    const slot = box(-p.itemWidth / 2 - 1, 0, 0, p.itemWidth / 2 + 1, p.slot, p.blockHeight * 3)
        .rotate([-p.lean, 0, 0])
        .translate([0, slotFront, bottom]);
    // A finger notch in the front, to pull the last card out
    const notch = section([roundedRectPoints(Math.min(30, p.itemWidth / 2), 40, 10, 0, y0)]).extrude(p.blockHeight).translate([0, 0, top - Math.min(p.blockHeight - p.floor - 2, 12)]);
    const notchDepth = Math.min(p.blockHeight - p.floor - 2, 12);
    const decor = frontDecor(p, ctx, { faceY: y0, faceWidth: width, radius: 3, z0: H + 2.5, z1: top - notchDepth - 2 });
    const holder = block.subtract(slot).subtract(notch);
    return decor ? holder.add(decor) : holder;
}
