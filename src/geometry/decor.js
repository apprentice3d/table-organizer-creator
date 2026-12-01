// Decorations: raised patterns on a module's front, or on a dock's backrest. A pattern is a 2D shape (a
// CrossSection) drawn in a panel's rectangle, then raised by `depth` on a surface:
//
//   knot     two strands weaving over and under each other, along the panel
//   ogham    an inscription in Ogham, the early medieval Irish alphabet: groups of strokes on a stem line, read from
//            the bottom up (or left to right), between two feather marks. Type the text, it's spelled out
//   text     your text in a simple stroke font (font.js): along a wide panel, or one letter per row down a tall,
//            narrow one (a backrest's side strip), whichever gives the bigger letters
//   dots     a honeycomb of round studs
//   chevrons rows of zigzags
//   frame    (with any of them, or alone) a border around the panel
//   svg      your own artwork (see svg.js)
//
// Everything here is 2D until the end: onFront() and onFace() turn a shape into a solid on a surface.

import { kernel, keep } from './kernel.js';
import { roundedRectPoints, circlePoints, section } from './shapes.js';
import { CAP_HEIGHT, textGlyphs } from './font.js';

export const DECOR_STYLES = [['none', 'None'], ['knot', 'Knotwork'], ['ogham', 'Ogham'], ['text', 'Text'], ['dots', 'Dots'], ['chevrons', 'Chevrons'], ['svg', 'Your SVG']];

/** A ribbon along a path: the strip `width` wide around it, with round ends. */
export function ribbon(points, width) {
    const { CrossSection } = kernel();
    const h = width / 2;
    const left = [], right = [];
    for (let i = 0; i < points.length; i++) {
        const [x0, y0] = points[Math.max(0, i - 1)];
        const [x1, y1] = points[Math.min(points.length - 1, i + 1)];
        const len = Math.hypot(x1 - x0, y1 - y0) || 1;
        const [nx, ny] = [-(y1 - y0) / len, (x1 - x0) / len];
        left.push([points[i][0] + nx * h, points[i][1] + ny * h]);
        right.push([points[i][0] - nx * h, points[i][1] - ny * h]);
    }
    // Counter-clockwise, whichever way the path runs (the 'Positive' fill rule drops clockwise rings)
    let ring = [...left, ...right.reverse()];
    if (signedArea(ring) < 0) ring = ring.reverse();
    const strip = section([ring]);
    const ends = [points[0], points[points.length - 1]].map(([x, y]) => section([circlePoints(width, x, y, 16)]));
    return CrossSection.union([strip, ...ends]);
}

const bar = (p0, p1, width) => ribbon([p0, p1], width);

function signedArea(ring) {
    let a = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += (ring[j][0] - ring[i][0]) * (ring[j][1] + ring[i][1]);
    return a / 2;
}
const rectShape = ({ x0, y0, x1, y1 }, radius = 0.01) => section([roundedRectPoints(x1 - x0, y1 - y0, radius, (x0 + x1) / 2, (y0 + y1) / 2, 6)]);
const inset = ({ x0, y0, x1, y1 }, d) => ({ x0: x0 + d, y0: y0 + d, x1: x1 - d, y1: y1 - d });
const sizeOf = (r) => [r.x1 - r.x0, r.y1 - r.y0];

/** A border just inside the rectangle. */
export function frameShape(rect, width = 1.4, radius = 3) {
    const [w, h] = sizeOf(rect);
    if (w < 3 * width || h < 3 * width) return null;
    return rectShape(rect, radius).subtract(rectShape(inset(rect, width), Math.max(0.5, radius - width)));
}

/**
 * Draw a motif made along a line (x from 0 to `length`, y across, from -`across`/2 to +`across`/2) into a
 * rectangle: along its long side, scaled to fit (but not more than `grow` times its own size), centred.
 */
function alongPanel(rect, make, { grow = 1 } = {}) {
    const [w, h] = sizeOf(rect);
    const upright = h > w; // a tall panel: the motif goes up it
    const [long, short] = upright ? [h, w] : [w, h];
    const { shape, length, across } = make(long, short);
    if (!shape) return null;
    const scale = Math.min(grow, long / length, short / across);
    let out = shape.translate([-length / 2, 0]).scale([scale, scale]);
    if (upright) out = out.rotate(90); // reading upwards, like Ogham on a standing stone
    return out.translate([(rect.x0 + rect.x1) / 2, (rect.y0 + rect.y1) / 2]);
}

/** Knotwork: two strands, crossing at every half wave, over and under in turn. */
export function knotShape(rect) {
    return alongPanel(rect, (long, short) => {
        const band = Math.min(short, 18);
        const width = Math.max(1.2, Math.min(2.2, band * 0.12));
        const amp = band / 2 - width / 2 - 0.2;
        const wave = Math.max(8, band * 1.6);
        const halves = Math.max(2, Math.round((2 * long) / wave));
        const length = (halves * wave) / 2;
        const n = halves * 24;
        const track = (sign) => Array.from({ length: n + 1 }, (_, i) => {
            const x = (length * i) / n;
            return [x, sign * amp * Math.sin((2 * Math.PI * x) / wave)];
        });
        const { CrossSection } = kernel();
        let [a, b] = [ribbon(track(1), width), ribbon(track(-1), width)];
        // At each crossing, the strand that goes under is cut either side of the other
        for (let k = 1; k < halves; k++) {
            const gap = section([circlePoints(width * 2.3 + 0.6, (k * wave) / 2, 0, 24)]);
            if (k % 2) a = a.subtract(gap); else b = b.subtract(gap);
        }
        return { shape: CrossSection.union([a, b]), length, across: band };
    });
}

// The Ogham letters: [kind, strokes]. r: strokes on one side of the stem; l: on the other side; d: across it,
// slanted; v: short notches across it (the vowels). Letters Ogham doesn't have are spelled with the nearest.
const OGHAM = {
    B: ['r', 1], L: ['r', 2], F: ['r', 3], V: ['r', 3], S: ['r', 4], N: ['r', 5], P: ['r', 1],
    H: ['l', 1], D: ['l', 2], T: ['l', 3], C: ['l', 4], K: ['l', 4], Q: ['l', 5],
    M: ['d', 1], G: ['d', 2], Z: ['d', 4], R: ['d', 5],
    A: ['v', 1], O: ['v', 2], U: ['v', 3], W: ['v', 3], E: ['v', 4], I: ['v', 5], J: ['v', 5], Y: ['v', 5],
};

/** The letters of a text, as Ogham: [[kind, strokes] | 'space'], with NG as one letter and X as C S. */
export function oghamLetters(text) {
    const out = [];
    const s = String(text ?? '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    for (let i = 0; i < s.length; i++) {
        if (s[i] === 'N' && s[i + 1] === 'G') { out.push(['d', 3]); i++; continue; }
        if (s[i] === 'X') { out.push(OGHAM.C, OGHAM.S); continue; }
        if (/\s/.test(s[i])) { if (out.length && out[out.length - 1] !== 'space') out.push('space'); continue; }
        if (OGHAM[s[i]]) out.push(OGHAM[s[i]]);
    }
    while (out[out.length - 1] === 'space') out.pop();
    return out;
}

/** An Ogham inscription: the stem, the letters' strokes, and a feather mark at each end. */
export function oghamShape(rect, text) {
    const letters = oghamLetters(text);
    if (!letters.length) return null;
    return alongPanel(rect, () => {
        const len = 5.5, gap = 2.6, letterGap = 4.4, wordGap = 7, stem = 1.3, w = 1.1;
        const strokes = [];
        let x = 6; // after the first feather mark
        for (const letter of letters) {
            if (letter === 'space') { x += wordGap - letterGap; continue; }
            const [kind, count] = letter;
            for (let i = 0; i < count; i++) {
                const at = x + i * gap;
                if (kind === 'r') strokes.push(bar([at, 0], [at, len], w));
                else if (kind === 'l') strokes.push(bar([at, -len], [at, 0], w));
                else if (kind === 'd') strokes.push(bar([at - 1.8, -len], [at + 1.8, len], w));
                else strokes.push(bar([at, -2.2], [at, 2.2], w * 1.25));
            }
            x += (count - 1) * gap + letterGap;
        }
        const length = x + 2;
        // The feather marks: a chevron at the start, pointing along the stem, and its mirror at the end
        const feather = (x0, dir) => [bar([x0, 0], [x0 - dir * 3, 3.2], w), bar([x0, 0], [x0 - dir * 3, -3.2], w)];
        const { CrossSection } = kernel();
        const shape = CrossSection.union([bar([0, 0], [length, 0], stem), ...strokes, ...feather(3.2, -1), ...feather(length - 3.2, 1)]);
        return { shape, length, across: 2 * len + 2 };
    }, { grow: 2.2 }); // a short word on a big panel: bigger strokes, up to 2.2 times
}

const LETTER_GAP = 2, SPACE = 3, ROW_GAP = 3; // in font units (the capitals are CAP_HEIGHT = 6 tall)
const MAX_SCALE = 4;   // a letter is never bigger than 24 mm
const MIN_SCALE = 0.75; // ...nor smaller than 4.5 mm: a longer text than the panel holds is left out, not squeezed

/**
 * The ways to set a text, each laid out in a block of font units (x across, y up, from 0) with the scale that fits it
 * in a w x h panel: along (the letters side by side) or stacked (one per row, the first on top).
 */
function textLayouts(glyphs, w, h) {
    const letters = glyphs.filter((g) => g !== 'space');
    const room = 1; // for the stroke's width, in font units
    const fit = (width, height) => Math.min(MAX_SCALE, w / (width + room), h / (height + room));
    // Along
    let x = 0;
    const along = [];
    for (const g of glyphs) {
        if (g === 'space') { x += SPACE; continue; }
        along.push({ g, x, y: 0 });
        x += g.w + LETTER_GAP;
    }
    const lengthAlong = x - LETTER_GAP;
    const layouts = [{ name: 'along', items: along, width: lengthAlong, height: CAP_HEIGHT, scale: fit(lengthAlong, CAP_HEIGHT) }];
    // Stacked: measured down from the top, each letter centred on the column
    if (letters.length > 1) {
        let down = 0;
        const rows = [];
        for (const g of glyphs) {
            if (g === 'space') { down += (CAP_HEIGHT + ROW_GAP) / 2; continue; }
            rows.push({ g, down });
            down += CAP_HEIGHT + ROW_GAP;
        }
        const height = down - ROW_GAP;
        const width = Math.max(...letters.map((g) => g.w));
        layouts.push({
            name: 'stacked', width, height, scale: fit(width, height),
            items: rows.map(({ g, down: d }) => ({ g, x: (width - g.w) / 2, y: height - d - CAP_HEIGHT })),
        });
    }
    return layouts;
}

/**
 * A text, in the stroke font, fitted into the rectangle and centred: the letters side by side, or (in a tall, narrow
 * panel, where that makes clearly bigger letters) one per row from top to bottom. Strokes 1.2 to 2.4 mm wide. A text
 * too long for the panel (letters under 4.5 mm) gives nothing.
 */
export function textShape(rect, text) {
    const glyphs = textGlyphs(text);
    if (!glyphs.length) return null;
    const [w, h] = sizeOf(rect);
    const layouts = textLayouts(glyphs, w, h);
    const best = layouts.length > 1 && layouts[1].scale > layouts[0].scale * 1.05 ? layouts[1] : layouts[0];
    if (best.scale < MIN_SCALE) return null;
    const { CrossSection } = kernel();
    const stroke = Math.min(2.4, Math.max(1.2, 0.9 * best.scale)) / best.scale; // in font units
    // Each segment of each stroke is its own rounded bar: the joints come out round, even at a sharp corner (a ribbon
    // along the whole polyline folds over there)
    const strokes = [];
    for (const { g, x, y } of best.items) {
        for (const line of g.strokes) {
            for (let i = 1; i < line.length; i++) strokes.push(bar([line[i - 1][0] + x, line[i - 1][1] + y], [line[i][0] + x, line[i][1] + y], stroke));
        }
    }
    return CrossSection.union(strokes)
        .translate([-best.width / 2, -best.height / 2])
        .scale([best.scale, best.scale])
        .translate([(rect.x0 + rect.x1) / 2, (rect.y0 + rect.y1) / 2]);
}

/** Round studs on a honeycomb grid, inside the rectangle. */
export function dotsShape(rect, { spacing = 6.5, radius = 1.6 } = {}) {
    const { CrossSection } = kernel();
    const r = inset(rect, radius + 0.8);
    const dots = [];
    const rowH = (spacing * Math.sqrt(3)) / 2;
    const rows = Math.floor((r.y1 - r.y0) / rowH) + 1;
    const y0 = (r.y0 + r.y1) / 2 - ((rows - 1) * rowH) / 2;
    for (let j = 0; j < rows; j++) {
        const shift = j % 2 ? spacing / 2 : 0;
        const cols = Math.floor((r.x1 - r.x0 - shift) / spacing) + 1;
        const x0 = (r.x0 + r.x1) / 2 - ((cols - 1) * spacing) / 2;
        for (let i = 0; i < cols; i++) dots.push(section([circlePoints(2 * radius, x0 + i * spacing, y0 + j * rowH, 16)]));
    }
    return dots.length ? CrossSection.union(dots) : null;
}

/** Rows of zigzags across the rectangle. */
export function chevronsShape(rect, { period = 8, amp = 2.4, row = 7, width = 1.3 } = {}) {
    const { CrossSection } = kernel();
    const r = inset(rect, width);
    const rows = Math.max(1, Math.floor((r.y1 - r.y0 - 2 * amp) / row) + 1);
    const yMid = (r.y0 + r.y1) / 2;
    const lines = [];
    for (let j = 0; j < rows; j++) {
        const y = yMid + (j - (rows - 1) / 2) * row;
        const points = [];
        for (let x = r.x0, k = 0; x <= r.x1 + 1e-6; x += period / 2, k++) points.push([x, y + (k % 2 ? amp : -amp)]);
        if (points.length > 1) lines.push(ribbon(points, width));
    }
    return lines.length ? CrossSection.union(lines).intersect(rectShape(rect)) : null;
}

/**
 * The pattern of a decoration's settings, in a panel: { style, text, frame, svg }, drawn in `rect`, kept inside
 * `region` (a CrossSection: where it may go). Returns a CrossSection, or null for nothing.
 */
export function patternShape(p, rect, region = null) {
    const { CrossSection } = kernel();
    const [w, h] = sizeOf(rect);
    if (w < 8 || h < 8) return null;
    const parts = [];
    const motifRect = p.decoFrame ? inset(rect, 3.4) : rect;
    switch (p.deco) {
        case 'knot': parts.push(knotShape(motifRect)); break;
        case 'ogham': parts.push(oghamShape(motifRect, p.decoText)); break;
        case 'text': parts.push(textShape(motifRect, p.decoText)); break;
        case 'dots': parts.push(dotsShape(motifRect)); break;
        case 'chevrons': parts.push(chevronsShape(motifRect)); break;
        case 'svg': parts.push(svgShape(motifRect, p.decoSvg)); break;
        default: break;
    }
    if (p.decoFrame) parts.push(frameShape(rect));
    const list = parts.filter((s) => s && !s.isEmpty());
    if (!list.length) return null;
    let shape = list.length > 1 ? CrossSection.union(list) : list[0];
    if (region) shape = shape.intersect(region);
    return shape.isEmpty() ? null : shape;
}

/**
 * Your artwork: `svg` is { polygons: [[[x, y], ...], ...], box: [x0, y0, x1, y1] } (from svg.js: the SVG's filled
 * outlines, y up), fitted into the rectangle, keeping its proportions. The even-odd rule makes holes of inner rings.
 */
export function svgShape(rect, svg) {
    if (!svg?.polygons?.length) return null;
    const { CrossSection } = kernel();
    const [bx0, by0, bx1, by1] = svg.box;
    const [w, h] = sizeOf(rect);
    const scale = Math.min(w / (bx1 - bx0), h / (by1 - by0));
    const cx = (rect.x0 + rect.x1) / 2, cy = (rect.y0 + rect.y1) / 2;
    const mx = (bx0 + bx1) / 2, my = (by0 + by1) / 2;
    const contours = svg.polygons.map((ring) => ring.map(([x, y]) => [cx + (x - mx) * scale, cy + (y - my) * scale]));
    const shape = new CrossSection(contours, 'EvenOdd');
    return keepShape(shape);
}

// (CrossSections made with `new` aren't tracked by build(): remember them, like shapes.js does)
const keepShape = (s) => keep(s);

/**
 * Raise a pattern on a module's front wall: the wall's face at y = yFront (facing -y), the pattern's 2D (x, y) being
 * (x, z) on it. Returns a solid, `depth` proud of the face.
 */
export function onFront(shape, yFront, depth) {
    return shape.extrude(depth + 0.05).rotate([90, 0, 0]).translate([0, yFront + 0.05, 0]);
}

/** Raise a pattern on a face lying at z = top (a backrest, in its own frame, before it's put in place). */
export function onFace(shape, top, depth) {
    return shape.extrude(depth + 0.05).translate([0, 0, top - 0.05]);
}

export const rectRegion = rectShape;
