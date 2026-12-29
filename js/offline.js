// Stores the app on the phone, and says whether that worked.
export async function storeOffline(container) {
  if (!container) return false;
  try {
    const found = await container.register("sw.js");
    if (found.active) return true;
    const worker = found.installing ?? found.waiting;
    return await new Promise(done => {
      const check = () => { if (worker.state === "activated") done(true); if (worker.state === "redundant") done(false); };
      worker.addEventListener("statechange", check);
      check();
    });
  } catch {
    return Boolean((await container.getRegistration().catch(() => null))?.active); // no signal, but it may be stored already
  }
}
