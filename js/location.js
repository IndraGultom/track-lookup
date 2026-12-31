// One GPS reading. It is rough, and is never turned into a chainage.
const REASONS = { 1: "denied", 2: "unavailable", 3: "timeout" };

export const readLocation = (geolocation = navigator.geolocation) => new Promise(resolve => {
  const fail = reason => resolve({ ok: false, reason });
  if (!geolocation) return fail("unavailable");
  try {
    geolocation.getCurrentPosition(
      ({ coords, timestamp }) => resolve({ ok: true, lat: coords.latitude, lon: coords.longitude, accuracy: Math.round(coords.accuracy), time: timestamp }),
      error => fail(REASONS[error.code] ?? "unavailable"),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
  } catch { fail("unavailable"); }
});

export function describeLocation(r, onPhone = /iPhone|iPad|iPod/.test(navigator.userAgent)) {
  if (r.ok) return `Rough location: ${r.lat.toFixed(5)}, ${r.lon.toFixed(5)}, within ${r.accuracy} m`;
  if (r.reason !== "denied") return "No GPS";
  return onPhone ? "No GPS. To allow it, open Settings > Privacy & Security > Location Services." : "No location. To add it, allow location for this page in your browser.";
}
