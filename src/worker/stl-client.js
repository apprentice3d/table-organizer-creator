// The page's side of the STL reader: bodies = await readStl(arrayBuffer), biggest first (see geometry/stl.js).
export function readStl(buffer) {
    const worker = new Worker(new URL('./stl.worker.js', import.meta.url), { type: 'module' });
    return new Promise((resolve, reject) => {
        worker.onmessage = ({ data }) => {
            worker.terminate();
            if (data.error) reject(new Error(data.error));
            else resolve(data.bodies);
        };
        worker.onerror = (e) => { worker.terminate(); reject(new Error(e.message || 'Could not read the file')); };
        worker.postMessage({ buffer }, [buffer]);
    });
}
