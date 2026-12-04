/* =============================================================================
 * map.js — สร้างแผนที่ Leaflet, เลเยอร์, ขอบเขตจังหวัด, วงรัศมี, ทิศลม, จุด รพ./รร.
 * ===========================================================================*/
window.APP = window.APP || {};

(function (APP) {
  const CFG = window.CONFIG;

  APP.initMap = function () {
    const map = L.map('map', { zoomControl: false }).setView(CFG.center, CFG.zoom);
    L.control.zoom({ position: 'bottomright' }).addTo(map);

    // ชั้น (pane) เพื่อจัดลำดับการซ้อน
    [['maskPane', 350, true], ['districtPane', 450, false],
     ['provinceBorderPane', 460, true], ['radiusPane', 480, false]
    ].forEach(([n, z, noPtr]) => {
      map.createPane(n);
      map.getPane(n).style.zIndex = z;
      if (noPtr) map.getPane(n).style.pointerEvents = 'none';
    });

    // แผนที่ฐาน: OSM (ค่าเริ่มต้น) + ภาพดาวเทียม/ถนนของ Google
    const osm = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
      { attribution: '© OpenStreetMap', maxZoom: 19 }).addTo(map);
    const gSat = L.tileLayer('https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}', { maxZoom: 20, attribution: '© Google' });
    const gStreet = L.tileLayer('https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}', { maxZoom: 20, attribution: '© Google' });
    L.control.layers({ 'แผนที่ถนน (OSM)': osm, 'ภาพดาวเทียม (Google)': gSat, 'แผนที่ถนน (Google)': gStreet },
      null, { position: 'topright' }).addTo(map);

    APP.map = map;
    APP.layers = {
      mask: L.layerGroup().addTo(map),
      boundary: L.layerGroup().addTo(map),
      district: L.layerGroup().addTo(map),
      radius: L.layerGroup().addTo(map),
      poi: L.layerGroup().addTo(map),
      place: L.layerGroup().addTo(map),
      wind: L.layerGroup().addTo(map)
    };
    return map;
  };

  /* -------- ขอบเขตจังหวัด/อำเภอ + มาสก์ขาวคลุมนอกพื้นที่ -------- */
  APP.drawBoundaries = function (geo) {
    const L_ = APP.layers, map = APP.map;
    const prov = geo.provinces, dist = geo.districts;

    // มาสก์: โพลิกอนคลุมทั้งโลกแล้วเจาะรูเฉพาะ 4 จังหวัด
    const outer = [[90, -180], [90, 180], [-90, 180], [-90, -180]];
    const holes = [];
    prov.features.forEach(f => {
      const g = f.geometry;
      if (g.type === 'Polygon') holes.push(g.coordinates[0].map(c => [c[1], c[0]]));
      else if (g.type === 'MultiPolygon') g.coordinates.forEach(p => holes.push(p[0].map(c => [c[1], c[0]])));
    });
    if (holes.length) L.polygon([outer, ...holes],
      { color: 'transparent', fillColor: '#fff', fillOpacity: 1, pane: 'maskPane' }).addTo(L_.mask);

    // เส้นอำเภอ (hover ได้)
    L.geoJSON(dist, {
      style: { color: '#fff', weight: 2, opacity: 1, fillOpacity: 0 }, pane: 'districtPane',
      onEachFeature: (ft, layer) => {
        layer.bindTooltip(ft.properties.amp_th, { direction: 'center', sticky: true });
        layer.on('mouseover', function () { this.setStyle({ weight: 3, color: '#666' }); });
        layer.on('mouseout', function () { this.setStyle({ weight: 2, color: '#fff' }); });
      }
    }).addTo(L_.district);

    // สีพื้นจังหวัด + เส้นขอบ + ป้ายชื่อจังหวัด
    L.geoJSON(prov, { interactive: false,
      style: f => ({ stroke: false, fillColor: CFG.provinceColors[f.properties.pro_th] || '#fff', fillOpacity: 0.55 }) }).addTo(L_.boundary);
    L.geoJSON(prov, { interactive: false, pane: 'provinceBorderPane',
      style: f => ({ color: CFG.provinceColors[f.properties.pro_th] || '#ccc', weight: 1.5, opacity: 1, fill: false }) }).addTo(L_.boundary);
    L.geoJSON(prov, { interactive: false, style: { opacity: 0, fillOpacity: 0 },
      onEachFeature: (ft, layer) => {
        if (!layer.getBounds) return;
        L.marker(layer.getBounds().getCenter(), { interactive: false, icon: L.divIcon({
          className: '', html: `<span class="province-label-badge">${ft.properties.pro_th}</span>`,
          iconSize: [110, 30], iconAnchor: [55, 15] }) }).addTo(L_.boundary);
      } }).addTo(L_.boundary);

    APP.bounds = L.geoJSON(prov).getBounds();
    map.fitBounds(APP.bounds, { padding: [20, 20] });
  };

  /* -------- คำนวณพิกัดปลายทางจากทิศ+ระยะ (ใช้วาดกรวยลม) -------- */
  function destination(lat, lon, dist, bearing) {
    const R = 6378137, br = bearing * Math.PI / 180, la1 = lat * Math.PI / 180, lo1 = lon * Math.PI / 180;
    const la2 = Math.asin(Math.sin(la1) * Math.cos(dist / R) + Math.cos(la1) * Math.sin(dist / R) * Math.cos(br));
    const lo2 = lo1 + Math.atan2(Math.sin(br) * Math.sin(dist / R) * Math.cos(la1), Math.cos(dist / R) - Math.sin(la1) * Math.sin(la2));
    return [la2 * 180 / Math.PI, lo2 * 180 / Math.PI];
  }

  /* -------- ทิศทางลม real-time จาก Open-Meteo -------- */
  APP.drawWind = async function (lat, lon) {
    APP.layers.wind.clearLayers();
    if (!CFG.wind.enabled) return;
    let dir = 0, spd = 0, real = false, t = '';
    try {
      const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current_weather=true&timezone=Asia/Bangkok`);
      const d = await r.json();
      if (d.current_weather) {
        dir = d.current_weather.winddirection; spd = d.current_weather.windspeed; real = true;
        t = new Date(d.current_weather.time).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' }) + ' น.';
      }
    } catch (e) { dir = Math.floor(Math.random() * 360); spd = Math.floor(Math.random() * 15) + 5; }

    const to = (dir + 180) % 360, len = CFG.wind.plumeLength;
    const plume = L.polygon([[lat, lon], destination(lat, lon, len, to - 20), destination(lat, lon, len, to + 20)],
      { color: '#b0bec5', weight: 1, fillColor: '#607d8b', fillOpacity: 0.45, pane: 'radiusPane' }).addTo(APP.layers.wind);
    const dirs = ['เหนือ', 'ตะวันออกเฉียงเหนือ', 'ตะวันออก', 'ตะวันออกเฉียงใต้', 'ใต้', 'ตะวันตกเฉียงใต้', 'ตะวันตก', 'ตะวันตกเฉียงเหนือ'];
    const status = real
      ? `<span style="color:#2e7d32;font-size:10px;display:block;margin-top:4px;"><i class="fa-solid fa-circle-check"></i> ลม Real-time: ${t}</span>`
      : `<span style="color:#d32f2f;font-size:10px;display:block;margin-top:4px;"><i class="fa-solid fa-triangle-exclamation"></i> ข้อมูลลมจำลอง</span>`;
    plume.bindTooltip(`<div style="font-family:Sarabun"><b><i class="fa-solid fa-wind"></i> พื้นที่เฝ้าระวังท้ายลม</b><br>พัดจากทิศ: <b>${dirs[Math.round(dir / 45) % 8]}</b> (${dir}°)<br>ความเร็ว: <b>${spd} กม./ชม.</b>${status}</div>`, { sticky: true });
  };

  /* -------- วงแหวนรัศมีเฝ้าระวังรอบสถานประกอบการ -------- */
  let ringLabels = []; // { marker, lat, lon } เรียงจากวงในไปวงนอก

  function fmtDist(r) { return r >= 1000 ? (r / 1000) + ' กม.' : r + ' ม.'; }

  // ป้ายบอกระยะ วางที่ขอบวง (ทิศเหนือของวง)
  function addRadiusLabel(lat, lon, r, color) {
    const [la, lo] = destination(lat, lon, r, 0);
    const m = L.marker([la, lo], { interactive: false, keyboard: false, zIndexOffset: -500,
      icon: L.divIcon({ className: 'ring-label-wrap', iconSize: [0, 0],
        html: `<span class="ring-label" style="border-color:${color}">${fmtDist(r)}</span>` }) })
      .addTo(APP.layers.radius);
    return { marker: m, lat: la, lon: lo };
  }

  // ซ่อนป้ายที่ชิดกันเกินไปตอนซูมออก (วงใกล้กันเกินอ่านไม่ออก)
  function updateRingLabels() {
    if (!APP.map || !ringLabels.length) return;
    let lastY = null;
    ringLabels.forEach(l => {
      const y = APP.map.latLngToContainerPoint([l.lat, l.lon]).y;
      const el = l.marker.getElement();
      const show = lastY === null || Math.abs(lastY - y) >= 20;
      if (el) el.style.display = show ? '' : 'none';
      if (show) lastY = y;
    });
  }

  APP.drawRings = function (lat, lon, radii) {
    const center = L.latLng(lat, lon), list = radii || CFG.rings;
    ringLabels = [];
    list.slice().reverse().forEach(ring => {
      L.circle(center, { radius: ring.r, color: ring.c, weight: 1.5, fillColor: ring.c,
        fillOpacity: 0.1, dashArray: '5, 5', pane: 'radiusPane' }).addTo(APP.layers.radius);
    });
    list.forEach(ring => ringLabels.push(addRadiusLabel(lat, lon, ring.r, ring.c)));
    APP.map.off('zoomend', updateRingLabels).on('zoomend', updateRingLabels);
    updateRingLabels();
  };
  APP.drawEwasteRadius = function (lat, lon, color) {
    ringLabels = [];
    L.circle([lat, lon], { radius: CFG.ewasteRadius, color: color, fillColor: color,
      fillOpacity: 0.3, weight: 3, dashArray: '5,5', pane: 'radiusPane' })
      .bindTooltip(`รัศมีเฝ้าระวัง ${CFG.ewasteRadius} เมตร`, { sticky: true }).addTo(APP.layers.radius);
    addRadiusLabel(lat, lon, CFG.ewasteRadius, color);
  };

  APP.clearContext = function () {
    APP.layers.radius.clearLayers();
    ringLabels = [];
    APP.layers.wind.clearLayers();
    APP.layers.poi.clearLayers();
    poiToken++;
  };

  /* -------- แสดงจุด รพ./รร. จริงจาก OSM รอบพิกัดที่เลือก -------- */
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let poiToken = 0;
  APP.showPOI = async function (lat, lon) {
    const token = ++poiToken;
    APP.layers.poi.clearLayers();
    if (!CFG.overpass.enabled) return;
    APP.toast('กำลังค้นหา รพ./รร. จริงจาก OpenStreetMap ...', 'info');
    let pts;
    try { pts = await APP.fetchPOI(lat, lon); }
    catch (e) {
      if (token === poiToken) APP.toast('ดึงข้อมูล รพ./รร. ไม่สำเร็จ — กดหมุดเดิมอีกครั้งเพื่อลองใหม่<br><small>สาเหตุ: ' + esc(e.message) + '</small>', 'error');
      return;
    }
    if (token !== poiToken) return; // ผู้ใช้เปลี่ยนจุด/ปิดการแสดงผลระหว่างรอ
    const c = L.latLng(lat, lon);
    let ns = 0, nh = 0;
    pts.map(p => ({ p, d: c.distanceTo([p.lat, p.lon]) }))
      .filter(x => x.d <= CFG.overpass.radius)
      .sort((x, y) => x.d - y.d)
      .forEach(({ p, d }) => {
        const isSchool = p.kind === 'school';
        isSchool ? ns++ : nh++;
        L.marker([p.lat, p.lon], { zIndexOffset: 500, icon: L.divIcon({ className: '',
          html: `<div class="risk-marker ${isSchool ? 'risk-school' : 'risk-hospital'}"><i class="fa-solid ${isSchool ? 'fa-school' : 'fa-hospital'}"></i></div>`,
          iconSize: [26, 26], iconAnchor: [13, 13] }) })
          .bindPopup(`<b>${esc(p.name)}</b><br>${isSchool ? 'โรงเรียน' : 'สถานพยาบาล'} · ระยะ ${(d / 1000).toFixed(2)} กม.<br><a href="https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lon}" target="_blank" rel="noopener">ดูใน Google Maps</a>`)
          .addTo(APP.layers.poi);
      });
    APP.toast((ns + nh) ? `พบในรัศมี ${CFG.overpass.radius / 1000} กม.: โรงเรียน ${ns} แห่ง · สถานพยาบาล ${nh} แห่ง` : 'ไม่พบ รพ./รร. ในรัศมีนี้ (ตามข้อมูล OpenStreetMap)', (ns + nh) ? 'ok' : 'info');
  };
  APP.cancelPOI = function () { poiToken++; APP.layers.poi.clearLayers(); };

})(window.APP);
