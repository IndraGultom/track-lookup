// Keeps the rule pack on this phone, in IndexedDB.
import { validatePack } from "./pack.js";

let database = "track-inspector";
export const useDatabase = name => { database = name; };

const result = request => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

async function withPacks(mode, work) {
  const open = indexedDB.open(database, 1);
  open.onupgradeneeded = () => open.result.createObjectStore("packs");
  const db = await result(open);
  try {
    const tx = db.transaction("packs", mode);
    const finished = new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onabort = tx.onerror = () => reject(tx.error);
    });
    finished.catch(() => {}); // the caller sees the error from the await below
    const value = await work(tx.objectStore("packs"));
    await finished;
    return value;
  } finally { db.close(); }
}

export async function readPackFile(file) {
  let pack;
  try { pack = JSON.parse(await file.text()); }
  catch { return { error: "This file is not a rule pack, or it is damaged." }; }
  const [problem] = validatePack(pack);
  return problem ? { error: `This rule pack cannot be used. ${problem}` } : { pack };
}

export async function savePack(pack) {
  try { await withPacks("readwrite", store => result(store.put(pack, "current"))); }
  catch (e) { throw new Error(e?.name === "QuotaExceededError" ? "Not enough space on this phone" : "The rule pack could not be saved"); }
}

export const loadPack = async () => await withPacks("readonly", store => result(store.get("current"))) ?? null;

export const isOlder = (next, current) => Boolean(current) && next.issued < current.issued;

/** Asks the browser not to clear our data when space is short. */
export const askToPersist = async () => { try { return Boolean(await navigator.storage?.persist?.()); } catch { return false; } };
