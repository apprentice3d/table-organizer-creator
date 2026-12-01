// Reads an STL file off the page's thread: a big file (a whole plate of parts) takes a second or two to weld and split.
import { parseStl, splitBodies } from '../geometry/stl.js';

self.onmessage = ({ data: { buffer } }) => {
    try {
        const bodies = splitBodies(parseStl(buffer));
        self.postMessage({ bodies }, bodies.flatMap((b) => [b.positions.buffer, b.indices.buffer]));
    } catch (error) {
        self.postMessage({ error: error?.message ?? String(error) });
    }
};
