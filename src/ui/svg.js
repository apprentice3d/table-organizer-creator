// Your own artwork: an SVG file, turned into outlines the geometry can raise. This runs on the page (the worker has no
// DOM): the SVG goes into a hidden <svg>, and the browser measures every filled shape (paths, rectangles, circles,
// ellipses, polygons), with its transforms. A path's data is read here and its curves flattened, one ring per subpath;
// the simple shapes are sampled along their outline. Strokes are ignored: in your editor, turn them into shapes first
// ("Object to path", "Outline stroke").
//
// The result is plain data, kept with the settings: { id, name, polygons: [[[x, y], ...]], box: [x0, y0, x1, y1] },
// y up, filled with the even-odd rule (inner rings are holes).

const SHAPES = 'path, rect, circle, ellipse, polygon, polyline';
const MAX_POINTS = 20000;

export function readSvg(text, name = 'artwork.svg') {
    const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
    const source = doc.documentElement;
    if (source.nodeName.toLowerCase() !== 'svg' || doc.querySelector('parsererror')) throw new Error('That isn’t an SVG file');
    // Measure it in the page, out of sight
    const host = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    host.setAttribute('style', 'position:absolute;left:-10000px;top:0;width:1000px;height:1000px;visibility:hidden');
    host.append(document.importNode(source, true));
    document.body.append(host);
    try {
        const svg = host.firstElementChild;
        const elements = [...svg.querySelectorAll(SHAPES)].filter((el) => {
            const style = getComputedStyle(el);
            return style.fill !== 'none' && style.display !== 'none' && typeof el.getTotalLength === 'function';
        });
        if (!elements.length) throw new Error('No filled shapes in that SVG (strokes are ignored: turn them into shapes first)');
        const rings = [];
        const root = svg.getScreenCTM().inverse();
        // Paths: their data read here, every curve flattened. (Asking the browser for points along a long path costs
        // a walk from its start for every point: a detailed drawing would take minutes.)
        for (const el of elements.filter((e) => e.localName === 'path')) {
            const matrix = root.multiply(el.getScreenCTM());
            const box = el.getBBox();
            const tolerance = Math.max(box.width, box.height, 1e-6) / 400;
            for (const ring of flattenPath(el.getAttribute('d') ?? '', tolerance)) {
                if (ring.length > 2) rings.push(ring.map(([x, y]) => {
                    const p = new DOMPoint(x, y).matrixTransform(matrix);
                    return [p.x, -p.y]; // y up
                }));
            }
        }
        // The simple shapes: sampled along their outline, cheap for these
        const simple = elements.filter((e) => e.localName !== 'path');
        const total = simple.reduce((n, el) => n + el.getTotalLength(), 0);
        for (const el of simple) {
            const length = el.getTotalLength();
            if (!(length > 0)) continue;
            const n = Math.max(24, Math.round((MAX_POINTS * length) / total));
            const step = length / n;
            const matrix = root.multiply(el.getScreenCTM());
            let ring = [];
            let last = null;
            for (let i = 0; i <= n; i++) {
                const p = el.getPointAtLength(Math.min(length, i * step)).matrixTransform(matrix);
                if (last && Math.hypot(p.x - last.x, p.y - last.y) > step * 3 * Math.max(1, Math.abs(matrix.a) + Math.abs(matrix.b))) {
                    if (ring.length > 2) rings.push(ring);
                    ring = [];
                }
                ring.push([p.x, -p.y]); // y up
                last = p;
            }
            if (ring.length > 2) rings.push(ring);
        }
        const polygons = rings.map(simplify).filter((r) => r.length > 2);
        if (!polygons.length) throw new Error('No shapes found in that SVG');
        const xs = polygons.flat().map((p) => p[0]), ys = polygons.flat().map((p) => p[1]);
        const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
        const id = hash(JSON.stringify(polygons));
        return { id, name, polygons, box };
    } finally {
        host.remove();
    }
}

/**
 * A path's data as rings of points, one per subpath, every curve and arc cut into straight pieces no longer than
 * about `tolerance` from it. All the commands, absolute and relative: M L H V C S Q T A Z. Plain JS, no DOM.
 */
export function flattenPath(d, tolerance = 0.1) {
    let i = 0;
    const skip = () => { while (i < d.length && /[\s,]/.test(d[i])) i++; };
    const number = () => {
        skip();
        const m = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/.exec(d.slice(i, i + 40));
        if (!m) throw new Error('Unreadable path data in that SVG');
        i += m[0].length;
        return Number(m[0]);
    };
    const flag = () => { skip(); const c = d[i++]; if (c !== '0' && c !== '1') throw new Error('Unreadable arc in that SVG'); return c === '1'; };
    const more = () => { skip(); return i < d.length && /[-+.\d]/.test(d[i]); };

    const rings = [];
    let ring = null;
    let x = 0, y = 0, sx = 0, sy = 0; // the pen, the subpath's start
    let cx = 0, cy = 0, last = ''; // the last control point, for S and T
    const to = (nx, ny) => { ring.push([nx, ny]); x = nx; y = ny; };
    const pieces = (...pts) => {
        let length = 0;
        for (let k = 1; k < pts.length; k++) length += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
        return Math.min(64, Math.max(2, Math.ceil(Math.sqrt(length / tolerance) * 1.5)));
    };
    const cubic = (x1, y1, x2, y2, ex, ey) => {
        const x0 = x, y0 = y, n = pieces([x0, y0], [x1, y1], [x2, y2], [ex, ey]);
        for (let k = 1; k <= n; k++) {
            const t = k / n, u = 1 - t;
            to(u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * ex, u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * ey);
        }
        cx = x2; cy = y2;
    };
    const quad = (x1, y1, ex, ey) => {
        const x0 = x, y0 = y, n = pieces([x0, y0], [x1, y1], [ex, ey]);
        for (let k = 1; k <= n; k++) {
            const t = k / n, u = 1 - t;
            to(u * u * x0 + 2 * u * t * x1 + t * t * ex, u * u * y0 + 2 * u * t * y1 + t * t * ey);
        }
        cx = x1; cy = y1;
    };
    const arc = (rx, ry, angle, large, sweep, ex, ey) => {
        // The SVG spec's endpoint-to-centre conversion (appendix B.2.4)
        rx = Math.abs(rx); ry = Math.abs(ry);
        if (!rx || !ry || (ex === x && ey === y)) return to(ex, ey);
        const phi = (angle * Math.PI) / 180, cos = Math.cos(phi), sin = Math.sin(phi);
        const dx = (x - ex) / 2, dy = (y - ey) / 2;
        const x1 = cos * dx + sin * dy, y1 = -sin * dx + cos * dy;
        const grow = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
        if (grow > 1) { rx *= Math.sqrt(grow); ry *= Math.sqrt(grow); }
        const num = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1;
        const f = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, num / (rx * rx * y1 * y1 + ry * ry * x1 * x1)));
        const ccx = (f * rx * y1) / ry, ccy = (-f * ry * x1) / rx;
        const mx = cos * ccx - sin * ccy + (x + ex) / 2, my = sin * ccx + cos * ccy + (y + ey) / 2;
        const a0 = Math.atan2((y1 - ccy) / ry, (x1 - ccx) / rx);
        let da = Math.atan2((-y1 - ccy) / ry, (-x1 - ccx) / rx) - a0;
        if (sweep && da < 0) da += 2 * Math.PI;
        if (!sweep && da > 0) da -= 2 * Math.PI;
        const n = Math.min(64, Math.max(2, Math.ceil((Math.abs(da) * Math.sqrt(Math.max(rx, ry) / tolerance)) / 2)));
        for (let k = 1; k <= n; k++) {
            const a = a0 + (da * k) / n, px = rx * Math.cos(a), py = ry * Math.sin(a);
            to(k === n ? ex : mx + cos * px - sin * py, k === n ? ey : my + sin * px + cos * py);
        }
    };

    let command = '';
    skip();
    while (i < d.length) {
        if (/[a-zA-Z]/.test(d[i])) command = d[i++];
        else if (!command) throw new Error('Unreadable path data in that SVG');
        const rel = command === command.toLowerCase();
        const C = command.toUpperCase();
        const ox = rel ? x : 0, oy = rel ? y : 0;
        if (C === 'Z') {
            if (ring) { x = sx; y = sy; }
            ring = null;
            last = 'Z';
            skip();
            continue;
        }
        if (C === 'M') {
            const nx = number() + ox, ny = number() + oy;
            ring = [];
            rings.push(ring);
            to(nx, ny);
            sx = nx; sy = ny;
            command = rel ? 'l' : 'L'; // more pairs after a move are lines
        } else {
            if (!ring) { ring = [[x, y]]; rings.push(ring); sx = x; sy = y; } // drawing on after a Z
            if (C === 'L') to(number() + ox, number() + oy);
            else if (C === 'H') to(number() + ox, y);
            else if (C === 'V') to(x, number() + oy);
            else if (C === 'C') cubic(number() + ox, number() + oy, number() + ox, number() + oy, number() + ox, number() + oy);
            else if (C === 'S') {
                const [rx1, ry1] = last === 'C' || last === 'S' ? [2 * x - cx, 2 * y - cy] : [x, y];
                cubic(rx1, ry1, number() + ox, number() + oy, number() + ox, number() + oy);
            } else if (C === 'Q') quad(number() + ox, number() + oy, number() + ox, number() + oy);
            else if (C === 'T') {
                const [qx, qy] = last === 'Q' || last === 'T' ? [2 * x - cx, 2 * y - cy] : [x, y];
                quad(qx, qy, number() + ox, number() + oy);
            } else if (C === 'A') {
                const rx = number(), ry = number(), angle = number(), large = flag(), sweep = flag();
                arc(rx, ry, angle, large, sweep, number() + ox, number() + oy);
            } else throw new Error(`Unknown path command "${command}" in that SVG`);
        }
        last = C;
        if (!more()) skip();
    }
    // A ring that comes back to its start: drop the repeated point
    for (const r of rings) {
        const a = r[0], b = r[r.length - 1];
        if (r.length > 1 && Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-9) r.pop();
    }
    return rings;
}

// Drop the points that add nothing: closer than a hair to the line through their neighbours
function simplify(ring) {
    const out = [];
    for (let i = 0; i < ring.length; i++) {
        const a = out[out.length - 1], b = ring[i], c = ring[(i + 1) % ring.length];
        if (a) {
            const cross = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
            if (cross / (Math.hypot(c[0] - a[0], c[1] - a[1]) || 1) < 0.01) continue;
        }
        out.push([round(b[0]), round(b[1])]);
    }
    return out;
}

const round = (v) => Math.round(v * 1000) / 1000;

function hash(text) {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
    return (h >>> 0).toString(36);
}
