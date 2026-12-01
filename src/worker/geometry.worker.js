// The geometry worker: builds the scenes in the background, so the page stays responsive while Manifold computes.
// The page sends { id, kind, params }, the worker answers { id, scene } or { id, error }.
import Module from 'manifold-3d';
import wasmUrl from 'manifold-3d/manifold.wasm?url'; // Vite copies the .wasm file and gives us its URL
import { initKernel } from '../geometry/kernel.js';
import { registerModel } from '../geometry/custom.js';
import { connectorScene, deskScene, moduleScene } from '../geometry/scenes.js';

const scenes = { module: moduleScene, connector: connectorScene, desk: deskScene };
const ready = Module({ locateFile: () => wasmUrl }).then(initKernel);

self.onmessage = async ({ data: { id, kind, params, register } }) => {
    if (register) { registerModel(register.id, register.mesh); return; } // a model from the library: kept for the builds that follow
    try {
        await ready;
        const started = performance.now();
        const scene = scenes[kind](params);
        scene.info.ms = Math.round(performance.now() - started);
        self.postMessage({ id, scene }); // copied, not transferred: the worker keeps the meshes in its cache
    } catch (error) {
        self.postMessage({ id, error: error?.message ?? String(error) });
    }
};
