import L from "leaflet";

export class GeoMap {
  private map: L.Map;
  private markers = new Map<string, L.Marker>();

  constructor(el: HTMLElement) {
    this.map = L.map(el, { center: [20, 0], zoom: 2, worldCopyJump: true });
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap contributors", maxZoom: 19,
    }).addTo(this.map);
    setTimeout(() => this.map.invalidateSize(), 100);
  }

  set(id: string, lat: number, lng: number, label: string, live = false) {
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    let m = this.markers.get(id);
    if (m) m.setLatLng([lat, lng]);
    else { m = L.marker([lat, lng]).addTo(this.map); this.markers.set(id, m); }
    m.bindPopup(`${live ? "LIVE " : ""}${label}<br>${lat.toFixed(4)}, ${lng.toFixed(4)}`);
    if (live) m.openPopup();
  }

  clear() { this.markers.forEach((m) => m.remove()); this.markers.clear(); }
  fit() {
    const pts = [...this.markers.values()].map((m) => m.getLatLng());
    if (pts.length) this.map.fitBounds(L.latLngBounds(pts).pad(0.3));
  }
  invalidate() { this.map.invalidateSize(); }
}
