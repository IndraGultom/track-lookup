import { startApp } from "./ui.js";
import { loadPack } from "./store.js";
import { validatePack } from "./pack.js";
import { storeOffline } from "./offline.js";

const offline = storeOffline(navigator.serviceWorker); // first, so nothing below can stop it

let pack = null, message = null;
try {
  pack = await loadPack();
  if (pack && validatePack(pack).length) { pack = null; message = "The saved rule pack cannot be read by this version of the app. Load it again."; }
} catch { message = "This device would not open the saved rule pack. Load it again."; }
startApp(document.getElementById("app"), {
  pack, message, offline, needsInstall: navigator.standalone === false, // only iPhone and iPad Safari say false
});
