// The saved models, in the browser's IndexedDB (a mesh is megabytes: too big for localStorage). The list of
// { id, name, size } is kept in memory too, for the forms; `libraryReady` resolves once it is loaded.

const open = () => new Promise((resolve, reject) => {
    const request = indexedDB.open('table-organizer-creator', 1);
    request.onupgradeneeded = () => {
        request.result.createObjectStore('meta', { keyPath: 'id' });
        request.result.createObjectStore('mesh');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
});
const done = (tx) => new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error); });
const result = (request) => new Promise((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });

/** The saved models, newest first: [{ id, name, size, saved }]. Kept up to date by saveModel() and deleteModel(). */
export const models = [];

export const libraryReady = (async () => {
    try {
        const db = await open();
        models.push(...(await result(db.transaction('meta').objectStore('meta').getAll())).sort((a, b) => b.saved - a.saved));
    } catch { /* private browsing: the library just stays empty */ }
})();

export async function saveModel(meta, mesh) {
    const db = await open();
    const saved = { id: meta.id, name: meta.name, size: meta.size, saved: Date.now() };
    const tx = db.transaction(['meta', 'mesh'], 'readwrite');
    tx.objectStore('meta').put(saved);
    tx.objectStore('mesh').put({ positions: mesh.positions, indices: mesh.indices }, meta.id);
    await done(tx);
    const at = models.findIndex((m) => m.id === meta.id);
    if (at >= 0) models.splice(at, 1);
    models.unshift(saved);
}

export async function loadMesh(id) {
    const db = await open();
    return (await result(db.transaction('mesh').objectStore('mesh').get(id))) ?? null;
}

export async function deleteModel(id) {
    const db = await open();
    const tx = db.transaction(['meta', 'mesh'], 'readwrite');
    tx.objectStore('meta').delete(id);
    tx.objectStore('mesh').delete(id);
    await done(tx);
    const at = models.findIndex((m) => m.id === id);
    if (at >= 0) models.splice(at, 1);
}
