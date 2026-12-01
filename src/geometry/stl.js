// Reading an STL file (binary or ASCII) into separate solid bodies, for the "Custom model" module.
//
// An STL is a soup of triangles. Many files hold several objects on one plate (a range of holders, say), so the soup is
// welded (corners that coincide become one vertex) and split into bodies: the groups of triangles that touch. Each body
// is an indexed mesh, which is what Manifold wants. Pure data and maths, no geometry kernel, so it runs in a worker.

const STEP = 0.02; // mm: corners closer than this are the same corner (identical float32 corners always are)

/** The triangle corners of an STL, as a Float32Array of 9 numbers per triangle. */
export function parseStl(buffer) {
    const bytes = buffer instanceof ArrayBuffer ? buffer : buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
    if (bytes.byteLength >= 84) {
        const count = new DataView(bytes).getUint32(80, true);
        if (84 + count * 50 === bytes.byteLength) return binaryTriangles(new DataView(bytes), count);
    }
    const text = new TextDecoder().decode(bytes);
    if (!/^\s*solid/i.test(text) || !/facet/i.test(text)) throw new Error('This is not an STL file');
    const numbers = [];
    for (const m of text.matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/gi)) numbers.push(+m[1], +m[2], +m[3]);
    if (!numbers.length || numbers.length % 9 || numbers.some((x) => !Number.isFinite(x))) throw new Error('This STL file is damaged');
    return Float32Array.from(numbers);
}

function binaryTriangles(view, count) {
    const out = new Float32Array(count * 9);
    for (let t = 0; t < count; t++) {
        const o = 84 + t * 50 + 12;
        for (let k = 0; k < 9; k++) out[t * 9 + k] = view.getFloat32(o + k * 4, true);
    }
    return out;
}

/**
 * Weld the triangles and split them into bodies, biggest first:
 * [{ positions: Float32Array, indices: Uint32Array, size: [x, y, z], min: [x, y, z], triangles, volume }].
 * `volume` is the signed volume of the triangles (a closed outward-facing body has a positive one).
 */
export function splitBodies(soup) {
    const count = soup.length / 9;
    const ids = new Map();
    const coords = [];
    const tris = new Uint32Array(count * 3);
    let kept = 0;
    const key = (x, y, z) => ((Math.round(x / STEP) + 262144) * 524288 + (Math.round(y / STEP) + 262144)) * 524288 + (Math.round(z / STEP) + 262144);
    for (let t = 0; t < count; t++) {
        const ix = [0, 0, 0];
        for (let v = 0; v < 3; v++) {
            const x = soup[t * 9 + v * 3], y = soup[t * 9 + v * 3 + 1], z = soup[t * 9 + v * 3 + 2];
            const k = key(x, y, z);
            let id = ids.get(k);
            if (id === undefined) { id = coords.length / 3; ids.set(k, id); coords.push(x, y, z); }
            ix[v] = id;
        }
        if (ix[0] === ix[1] || ix[1] === ix[2] || ix[0] === ix[2]) continue; // a collapsed triangle
        tris.set(ix, kept * 3);
        kept++;
    }
    const vertices = coords.length / 3;
    const parent = new Int32Array(vertices);
    for (let i = 0; i < vertices; i++) parent[i] = i;
    const find = (a) => { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; };
    for (let t = 0; t < kept; t++) {
        const a = find(tris[t * 3]);
        for (let v = 1; v < 3; v++) { const b = find(tris[t * 3 + v]); if (a !== b) parent[b] = a; }
    }
    const groups = new Map();
    for (let t = 0; t < kept; t++) {
        const root = find(tris[t * 3]);
        if (!groups.has(root)) groups.set(root, []);
        groups.get(root).push(t);
    }
    const bodies = [];
    for (const list of groups.values()) {
        const remap = new Map();
        const positions = [];
        const indices = new Uint32Array(list.length * 3);
        const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
        list.forEach((t, n) => {
            for (let v = 0; v < 3; v++) {
                const old = tris[t * 3 + v];
                let id = remap.get(old);
                if (id === undefined) {
                    id = positions.length / 3;
                    remap.set(old, id);
                    for (let a = 0; a < 3; a++) {
                        const c = coords[old * 3 + a];
                        positions.push(c);
                        if (c < min[a]) min[a] = c;
                        if (c > max[a]) max[a] = c;
                    }
                }
                indices[n * 3 + v] = id;
            }
        });
        let volume = 0;
        for (let n = 0; n < list.length; n++) {
            const [a, b, c] = [0, 1, 2].map((v) => indices[n * 3 + v] * 3);
            volume += (positions[a] * (positions[b + 1] * positions[c + 2] - positions[b + 2] * positions[c + 1])
                - positions[a + 1] * (positions[b] * positions[c + 2] - positions[b + 2] * positions[c])
                + positions[a + 2] * (positions[b] * positions[c + 1] - positions[b + 1] * positions[c])) / 6;
        }
        bodies.push({ positions: Float32Array.from(positions), indices, min, size: max.map((m, a) => m - min[a]), triangles: list.length, volume });
    }
    return bodies.sort((p, q) => q.triangles - p.triangles);
}
