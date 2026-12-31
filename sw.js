// Stores the whole app on the phone so it opens with no signal.
// Change APP_VERSION here and in js/ui.js for every release.
const APP_VERSION = "2";
const CACHE = `track-inspector-${APP_VERSION}`;
const FILES = ["./", "index.html", "styles.css", "manifest.webmanifest", "icons/icon-180.png", "icons/icon-512.png", "fonts/atkinson-hyperlegible-next-latin.woff2", "fonts/atkinson-hyperlegible-next-latin-ext.woff2", "fonts/OFL.txt",
  "js/main.js", "js/ui.js", "js/answer.js", "js/dom.js", "js/engine.js", "js/pack.js", "js/sleepers.js", "js/store.js", "js/location.js", "js/offline.js"];

// All files or nothing: if one fails, the version already on the phone keeps working.
// A new version waits until the app is closed, so it never changes during use.
self.addEventListener("install", event => event.waitUntil(
  caches.open(CACHE).then(cache => cache.addAll(FILES.map(f => new Request(f, { cache: "reload" }))))));

self.addEventListener("activate", event => event.waitUntil(
  caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith("track-inspector-") && k !== CACHE).map(k => caches.delete(k))))));

self.addEventListener("fetch", event => {
  if (event.request.method !== "GET" || !event.request.url.startsWith(self.registration.scope)) return;
  event.respondWith(caches.open(CACHE).then(async cache =>
    await cache.match(event.request, { ignoreSearch: true })
    ?? (event.request.mode === "navigate" ? await cache.match("index.html") : null)
    ?? fetch(event.request)));
});
