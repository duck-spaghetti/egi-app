/* Moderation: pick a location's point on a map. The latitude and longitude fields
   work without it; the map only fills them in and follows what is typed. */
(function () {
  "use strict";
  document.querySelectorAll("[data-civic-lookup]").forEach(function (button) {
    const form = button.closest("form");
    const status = button.nextElementSibling;
    const field = (name) => form.elements.namedItem(name);
    const address = () => JSON.stringify({
      country: "IT", municipality: field("location_locality").value, line1: field("location_street").value,
    });
    const source = field("location_point_source");
    const proposal = field("location_geocoder_proposal");
    for (const name of ["location_street","location_locality","location_latitude","location_longitude"]) {
      field(name).addEventListener("input", () => { if (source) source.value = ""; if (proposal) proposal.value = ""; });
      field(name).addEventListener("change", () => { if (source) source.value = ""; if (proposal) proposal.value = ""; });
    }
    button.addEventListener("click", async function () {
      const query = address();
      const pins = ["location_latitude", "location_longitude", "location_precision"];
      const before = pins.map((name) => field(name).value);
      button.disabled = true;
      try {
        const response = await fetch("/api/geocoder/v1/resolve", {
          method: "POST", headers: {
            "Content-Type": "application/json", "X-EGI-Form-Token": field("form_token").value,
          }, body: JSON.stringify({address: JSON.parse(query)}),
        });
        if (!response.ok) throw new Error("lookup");
        const {positionView} = await import("../features/geocoder.js");
        const result = positionView(await response.json());
        if (address() !== query || pins.some((name, i) => field(name).value !== before[i])) {
          status.textContent = button.dataset.changed;
          return;
        }
        status.textContent = [button.dataset[result.status], result.attribution].filter(Boolean).join(" · ");
        if (result.status === "verified" || result.status === "candidate") {
          const point = result.point;
          field("location_latitude").value = point.latitude;
          field("location_longitude").value = point.longitude;
          field("location_precision").value = result.status === "verified" ? "civic" : "approximate";
          field("location_latitude").dispatchEvent(new Event("change"));
          if (source) source.value = result.origin;
          if (proposal) proposal.value = result.proposal;
        }
      } catch {
        status.textContent = button.dataset.failed;
      } finally {
        button.disabled = false;
      }
    });
  });
  if (typeof L === "undefined") return;
  const ROME = [41.9, 12.5];
  document.querySelectorAll("[data-place-picker]").forEach(function (box) {
    const form = box.closest("form");
    const latitude = form.querySelector('[name="location_latitude"]');
    const longitude = form.querySelector('[name="location_longitude"]');
    if (!latitude || !longitude) return;
    box.hidden = false;
    const read = function () {
      const lat = parseFloat(latitude.value.replace(",", "."));
      const lon = parseFloat(longitude.value.replace(",", "."));
      return Number.isFinite(lat) && Number.isFinite(lon) ? [lat, lon] : null;
    };
    const start = read();
    const map = L.map(box).setView(start || ROME, start ? 17 : 12);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      maxZoom: 19,
      referrerPolicy: "strict-origin",
    }).addTo(map);
    let marker = start ? L.circleMarker(start, { radius: 8 }).addTo(map) : null;
    const place = function (point) {
      if (marker) marker.setLatLng(point);
      else marker = L.circleMarker(point, { radius: 8 }).addTo(map);
    };
    map.on("click", function (event) {
      latitude.value = event.latlng.lat.toFixed(6);
      longitude.value = event.latlng.lng.toFixed(6);
      place(event.latlng);
    });
    [latitude, longitude].forEach(function (input) {
      input.addEventListener("change", function () {
        const point = read();
        if (point) { place(point); map.setView(point, Math.max(map.getZoom(), 16)); }
      });
    });
    const details = box.closest("details");
    if (details) details.addEventListener("toggle", function () { map.invalidateSize(); });
  });
})();
