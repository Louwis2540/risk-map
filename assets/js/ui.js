/* =============================================================================
 * ui.js — แผงควบคุม: ค้นหา, ตัวกรอง, ป้ายสถิติ, การเลือกจุด, การแจ้งเตือน
 * ===========================================================================*/
window.APP = window.APP || {};

(function (APP) {
  const CFG = window.CONFIG, CATS = window.CATEGORIES;
  APP.filters = { categories: new Set(Object.keys(CATS)), provinces: new Set(CFG.provinces) };
  APP.selectedId = null;
  let placeMarkers = {};

  /* ---------- แจ้งเตือนมุมขวาบน ---------- */
  let toastTimer = null;
  APP.toast = function (msg, type) {
    const el = document.getElementById('toast');
    const colors = { ok: '#43a047', error: '#e53935', info: '#1e88e5' };
    el.style.background = colors[type] || colors.info;
    el.innerHTML = `<i class="fa-solid ${type === 'error' ? 'fa-circle-exclamation' : type === 'ok' ? 'fa-circle-check' : 'fa-circle-info'}"></i> <span>${msg}</span>`;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), type === "error" ? 9000 : 4200);
  };

  /* ---------- สร้างตัวกรอง (ประเภท + จังหวัด) และ legend ---------- */
  APP.buildControls = function () {
    const catBox = document.getElementById('catFilters');
    catBox.innerHTML = Object.entries(CATS).map(([key, c]) => `
      <label class="chk-row">
        <input type="checkbox" data-cat="${key}" checked>
        <span class="dot" style="background:${c.color}"></span>
        <i class="fa-solid ${c.icon}" style="color:${c.color};width:16px;text-align:center"></i>
        <span class="lbl">${c.label}</span>
        <span class="cnt" id="cnt-${key}">0</span>
      </label>`).join('');
    catBox.querySelectorAll('input[data-cat]').forEach(cb =>
      cb.addEventListener('change', () => {
        cb.checked ? APP.filters.categories.add(cb.dataset.cat) : APP.filters.categories.delete(cb.dataset.cat);
        APP.render();
      }));

    const provBox = document.getElementById('provFilters');
    provBox.innerHTML = CFG.provinces.map(p => `
      <label class="chk-row">
        <input type="checkbox" data-prov="${p}" checked>
        <span class="dot" style="background:${CFG.provinceColors[p]}"></span>
        <span class="lbl">${p}</span>
      </label>`).join('');
    provBox.querySelectorAll('input[data-prov]').forEach(cb =>
      cb.addEventListener('change', () => {
        cb.checked ? APP.filters.provinces.add(cb.dataset.prov) : APP.filters.provinces.delete(cb.dataset.prov);
        APP.render();
      }));

    document.getElementById('searchInput').addEventListener('input', updateSearchList);
    document.getElementById('chkPOI').addEventListener('change', () => {
      const on = document.getElementById('chkPOI').checked;
      if (!on) { APP.cancelPOI(); return; }
      const p = current();
      if (!p) { APP.toast('เลือกหมุดสถานประกอบการบนแผนที่ก่อน แล้วจะแสดง รพ./รร. รอบพื้นที่', 'info'); return; }
      APP.showPOI(p.lat, p.lon);
    });
    document.getElementById('chkWind').addEventListener('change', () => {
      const p = current();
      if (p && p.source === 'factory' && document.getElementById('chkWind').checked) APP.drawWind(p.lat, p.lon);
      else APP.layers.wind.clearLayers();
    });
    document.getElementById('resetBtn').addEventListener('click', resetView);

    // สลับแผงบนมือถือ
    document.getElementById('panelToggle').addEventListener('click', () =>
      document.getElementById('panel').classList.toggle('open'));
  };

  function current() { return APP.places.find(p => p.id === APP.selectedId); }

  function visiblePlaces() {
    return APP.places.filter(p =>
      APP.filters.categories.has(p.category) &&
      (APP.filters.provinces.has(p.province) || !CFG.provinces.includes(p.province)));
  }

  /* ---------- ไอคอน + popup ของแต่ละจุด ---------- */
  function iconFor(p) {
    const c = CATS[p.category];
    return L.divIcon({ className: '', iconSize: [34, 34], iconAnchor: [17, 17],
      html: `<div class="place-icon" style="color:${c.color}"><i class="fa-solid ${c.icon}"></i></div>` });
  }
  function popupFor(p) {
    const c = CATS[p.category];
    let body = `<span class="tag" style="background:${c.color}"><i class="fa-solid ${c.icon}"></i> ${c.label}</span>`;
    if (p.source === 'factory') {
      if (p.businessType) body += `<div class="row"><i class="fa-solid fa-briefcase"></i> ${p.businessType}</div>`;
      body += `<div class="row"><i class="fa-solid fa-users"></i> คนงาน: ${p.workers || '-'} คน</div>`;
    } else {
      if (p.address) body += `<div class="row"><i class="fa-solid fa-map-signs"></i> ${p.address}</div>`;
      body += `<div class="row"><i class="fa-solid fa-map-marker-alt"></i> หมู่บ้าน: ${p.village || '-'}</div>`;
      body += `<div class="row"><i class="fa-solid fa-users"></i> แรงงาน: ${p.workers || '-'} คน</div>`;
      body += `<div class="row groups"><i class="fa-solid fa-child"></i> เด็ก ${p.kids || 0} · <i class="fa-solid fa-person-pregnant"></i> ตั้งครรภ์ ${p.pregnant || 0} · <i class="fa-solid fa-person-cane"></i> ผู้สูงอายุ ${p.elders || 0}</div>`;
    }
    return `<div class="popup">
      <b class="ptitle">${p.name}</b>
      ${body}
      <div class="row"><i class="fa-solid fa-location-dot"></i> อ.${p.district || '-'} จ.${p.province || '-'}</div>
      <a class="gmap" target="_blank" href="https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lon}"><i class="fa-solid fa-earth-asia"></i> ดูบน Google Maps</a>
    </div>`;
  }

  /* ---------- วาดจุดทั้งหมด + อัปเดตสถิติ ---------- */
  APP.render = function () {
    APP.layers.place.clearLayers();
    placeMarkers = {};
    const counts = {}; Object.keys(CATS).forEach(k => counts[k] = 0);
    const vis = visiblePlaces();

    vis.forEach(p => {
      counts[p.category]++;
      const m = L.marker([p.lat, p.lon], { icon: iconFor(p) }).bindPopup(popupFor(p));
      m.on('click', () => APP.selectPlace(p.id));
      m.addTo(APP.layers.place);
      placeMarkers[p.id] = m;
    });

    let total = 0;
    Object.keys(CATS).forEach(k => { document.getElementById('cnt-' + k).textContent = counts[k]; total += counts[k]; });
    document.getElementById('countAll').textContent = total;
    // สรุปกลุ่มเปราะบาง (จากร้านคัดแยกขยะที่มองเห็น)
    const ew = vis.filter(p => p.source === 'ewaste');
    const sum = (f) => ew.reduce((a, b) => a + (b[f] || 0), 0);
    document.getElementById('sumKids').textContent = sum('kids');
    document.getElementById('sumPregnant').textContent = sum('pregnant');
    document.getElementById('sumElders').textContent = sum('elders');
    document.getElementById('riskSummary').style.display = ew.length ? 'block' : 'none';

    updateSearchList();
  };

  /* ---------- รายการผลค้นหา (คลิกเพื่อบินไป) ---------- */
  function updateSearchList() {
    const q = (document.getElementById('searchInput').value || '').trim().toLowerCase();
    const box = document.getElementById('searchResults');
    let list = visiblePlaces();
    if (q) list = list.filter(p => (p.name + ' ' + p.province + ' ' + p.district + ' ' + (p.village || '')).toLowerCase().includes(q));
    list.sort((a, b) => (a.province + a.name).localeCompare(b.province + b.name, 'th'));
    document.getElementById('searchCount').textContent = list.length;
    box.innerHTML = list.slice(0, 300).map(p => {
      const c = CATS[p.category];
      return `<div class="res-item ${p.id === APP.selectedId ? 'active' : ''}" data-id="${p.id}">
        <i class="fa-solid ${c.icon}" style="color:${c.color}"></i>
        <div class="res-text"><b>${p.name}</b><span>${p.province}${p.district ? ' · อ.' + p.district : ''}</span></div>
      </div>`;
    }).join('') || '<div class="res-empty">ไม่พบข้อมูลตรงคำค้น</div>';
    box.querySelectorAll('.res-item').forEach(it =>
      it.addEventListener('click', () => APP.selectPlace(it.dataset.id)));
  }

  /* ---------- เลือกจุด: บินไป + วาดบริบท ---------- */
  APP.selectPlace = function (id) {
    const p = APP.places.find(x => x.id === id); if (!p) return;
    APP.selectedId = id;
    APP.clearContext();
    APP.map.flyTo([p.lat, p.lon], p.source === 'ewaste' ? 17 : 13, { duration: 1.2 });
    const c = window.CATEGORIES[p.category];

    if (p.source === 'factory') {
      APP.drawRings(p.lat, p.lon);
      if (document.getElementById('chkWind').checked) APP.drawWind(p.lat, p.lon);
    } else {
      APP.drawEwasteRadius(p.lat, p.lon, c.color);
    }
    if (document.getElementById('chkPOI').checked) APP.showPOI(p.lat, p.lon);

    const m = placeMarkers[id];
    if (m) setTimeout(() => m.openPopup(), 400);
    updateSearchList();
    if (window.innerWidth <= 820) document.getElementById('panel').classList.remove('open');
  };

  function resetView() {
    APP.selectedId = null;
    APP.clearContext();
    if (APP.bounds) APP.map.fitBounds(APP.bounds, { padding: [20, 20] });
    document.getElementById('searchInput').value = '';
    updateSearchList();
  }

})(window.APP);
