/* =============================================================================
 * data.js — โหลด/แปลงข้อมูลจากทุกแหล่งให้เป็นรูปแบบเดียวกัน (unified places[])
 * แหล่ง: Google Sheets (CSV) → ถ้าไม่มี/พลาด ใช้ไฟล์ JSON สำรอง
 *        + ดึง รพ./รร. จริงจาก OpenStreetMap (Overpass)
 * ===========================================================================*/
window.APP = window.APP || {};

(function (APP) {
  const CFG = window.CONFIG;

  /* หาค่าจาก row โดยไม่สนตัวพิมพ์/ช่องว่าง และรองรับหลายชื่อคอลัมน์ (ไทย/อังกฤษ) */
  function getCol(row, keys) {
    const rk = Object.keys(row);
    for (const k of keys) {
      const hit = rk.find(x => x && String(x).trim().toLowerCase() === k.toLowerCase());
      if (hit !== undefined && row[hit] !== null && row[hit] !== '') return row[hit];
    }
    for (const k of keys) {
      const hit = rk.find(x => x && String(x).trim().toLowerCase().includes(k.toLowerCase()));
      if (hit !== undefined && row[hit] !== null && row[hit] !== '') return row[hit];
    }
    return null;
  }
  const num = v => { const n = parseFloat(v); return isNaN(n) ? null : n; };
  const int = v => { const n = parseInt(v, 10); return isNaN(n) ? 0 : n; };
  const str = v => (v == null ? '' : String(v).trim());

  /* จำแนกประเภทความเสี่ยงของสถานประกอบการ (เผื่อชีตไม่มีคอลัมน์ category) */
  function categorize(catRaw, diseaseGroup, businessType) {
    const c = str(catRaw).toLowerCase();
    if (['biomass', 'sugar', 'lead', 'silicosis', 'sili_asbes'].includes(c)) return c;
    if (c.includes('ชีวมวล') || c.includes('ไฟฟ้า')) return 'biomass';
    if (c.includes('น้ำตาล')) return 'sugar';
    const dg = str(diseaseGroup).toLowerCase();
    const bt = str(businessType).toLowerCase();
    const hasLead = dg.includes('lead') || dg.includes('ตะกั่ว');
    const hasSili = dg.includes('sili') || dg.includes('ซิลิโค');
    const hasAsbes = dg.includes('asbes') || dg.includes('แอสเบส') || dg.includes('ใยหิน');
    if (hasSili || hasAsbes) return (hasAsbes ? 'sili_asbes' : 'silicosis');
    if (hasLead) return 'lead';
    if (bt.includes('หิน') || bt.includes('เหมือง') || bt.includes('ทราย')) return 'silicosis';
    if (bt.includes('วิทยุ') || bt.includes('โทรทัศน์') || bt.includes('แบตเตอรี่')) return 'lead';
    return 'silicosis';
  }

  function normFactory(row, idx) {
    const lat = num(getCol(row, ['lat', 'latitude']));
    const lon = num(getCol(row, ['lon', 'long', 'longitude']));
    if (lat === null || lon === null) return null;
    const disease = str(getCol(row, ['diseaseGroup', 'กลุ่มโรค', 'disease']));
    const btype = str(getCol(row, ['businessType', 'ประเภทกิจการ', 'ประเภทหรือชนิดของโรงงาน', 'ประเภท']));
    return {
      id: 'F' + idx,
      source: 'factory',
      category: categorize(getCol(row, ['category', 'ประเภท(category)', 'type']), disease, btype),
      name: str(getCol(row, ['name', 'ชื่อสถานประกอบการ', 'ชื่อโรงงาน'])) || 'ไม่ระบุชื่อ',
      lat, lon,
      province: str(getCol(row, ['province', 'จังหวัด'])).replace(/^จ\.|จังหวัด/g, '').trim(),
      district: str(getCol(row, ['district', 'อำเภอ'])).replace(/^อ\./g, '').trim(),
      workers: int(getCol(row, ['workers', 'จำนวนคนงาน', 'คนงานรวม'])),
      diseaseGroup: disease,
      businessType: btype
    };
  }

  function normEwaste(row, idx) {
    const lat = num(getCol(row, ['Latitude', 'lat']));
    const lon = num(getCol(row, ['Longitude', 'long', 'lon']));
    if (lat === null || lon === null) return null;
    return {
      id: 'E' + idx,
      source: 'ewaste',
      category: 'ewaste',
      name: str(getCol(row, ['Name', 'ชื่อร้าน', 'name'])) || 'ไม่ระบุชื่อร้าน',
      lat, lon,
      province: str(getCol(row, ['province', 'จังหวัด'])) || 'มหาสารคาม',
      district: str(getCol(row, ['district', 'อำเภอ'])) || 'เชียงยืน',
      village: str(getCol(row, ['Village', 'หมู่บ้าน', 'village'])) || 'ไม่ระบุหมู่',
      address: str(getCol(row, ['Address', 'ที่อยู่', 'address'])),
      workers: int(getCol(row, ['Workers', 'คนงาน', 'worker'])),
      kids: int(getCol(row, ['Kids', 'เด็ก', 'kid'])),
      pregnant: int(getCol(row, ['Pregnant', 'ครรภ์', 'pregnant'])),
      elders: int(getCol(row, ['Elders', 'สูงอายุ', 'elder']))
    };
  }

  /* โหลด CSV จาก URL ด้วย PapaParse → คืน array ของ object */
  function loadCsv(url) {
    return new Promise((resolve, reject) => {
      Papa.parse(url, {
        download: true, header: true, dynamicTyping: false, skipEmptyLines: true,
        complete: r => resolve(r.data || []),
        error: err => reject(err)
      });
    });
  }
  function loadJson(url) { return fetch(url).then(r => r.json()); }

  /* โหลดสถานประกอบการ: ลองชีตก่อน ไม่ได้ค่อยใช้ข้อมูลสำรองที่ฝังใน data/factories.js
     (ฝังเป็น JS แทนการ fetch json เพื่อให้เปิดแบบ file:// ได้ด้วย) */
  async function loadFactories() {
    if (CFG.sheets.factories) {
      try {
        const rows = await loadCsv(CFG.sheets.factories);
        const out = rows.map(normFactory).filter(Boolean);
        if (out.length) return { data: out, via: 'sheet' };
      } catch (e) { console.warn('โหลดชีตสถานประกอบการไม่สำเร็จ ใช้ข้อมูลสำรอง:', e); }
    }
    const rows = window.FALLBACK_FACTORIES || [];
    return { data: rows.map(normFactory).filter(Boolean), via: 'fallback' };
  }

  async function loadEwaste() {
    if (!CFG.sheets.ewaste) return { data: [], via: 'none' };
    try {
      const rows = await loadCsv(CFG.sheets.ewaste);
      return { data: rows.map(normEwaste).filter(Boolean), via: 'sheet' };
    } catch (e) { console.warn('โหลดชีตร้านคัดแยกขยะไม่สำเร็จ:', e); return { data: [], via: 'error' }; }
  }

  /* รวมทุกแหล่งเป็น places[] เดียว — แยกกันโหลด ถ้าแหล่งหนึ่งล้มอีกแหล่งยังแสดงได้ */
  APP.loadAll = async function () {
    const [fr, er] = await Promise.allSettled([loadFactories(), loadEwaste()]);
    const f = fr.status === 'fulfilled' ? fr.value : { data: [], via: 'error' };
    const e = er.status === 'fulfilled' ? er.value : { data: [], via: 'error' };
    if (fr.status === 'rejected') console.warn('โหลดสถานประกอบการล้มเหลว:', fr.reason);
    if (er.status === 'rejected') console.warn('โหลดร้านคัดแยกขยะล้มเหลว:', er.reason);
    const places = f.data.concat(e.data);
    return { places, meta: { factories: f.via, ewaste: e.via, count: places.length } };
  };

  /* โหลดขอบเขตจังหวัด/อำเภอ (เฉพาะ 4 จังหวัดเป้าหมาย) */
  APP.loadBoundaries = async function () {
    const [pData, dData] = await Promise.all([
      loadJson(CFG.geojson.provinces),
      loadJson(CFG.geojson.districts)
    ]);
    const T = CFG.provinces;
    return {
      provinces: { type: 'FeatureCollection', features: pData.features.filter(f => T.includes(f.properties.pro_th)) },
      districts: { type: 'FeatureCollection', features: dData.features.filter(f => T.includes(f.properties.pro_th)) }
    };
  };

  /* ดึง รพ./รร. จริงจาก OpenStreetMap รอบพิกัดที่กำหนด */
  const poiCache = new Map();
  APP.fetchPOI = function (lat, lon, radius) {
    radius = radius || CFG.overpass.radius;
    const key = lat + ',' + lon + ',' + radius;
    if (!poiCache.has(key)) {
      const pr = queryPOI(lat, lon, radius);
      pr.catch(() => poiCache.delete(key)); // ล้มเหลว -> ให้ลองใหม่ได้
      poiCache.set(key, pr);
    }
    return poiCache.get(key);
  };

  async function queryPOI(lat, lon, radius) {
    // nwr = node/way/relation ; รวมโรงเรียน อนุบาล รพ. รพ.สต. คลินิก (OSM ไทยมักติดแท็ก healthcare=*)
    const q = `[out:json][timeout:20];(` +
      `nwr["amenity"~"^(school|kindergarten|hospital|clinic)$"](around:${radius},${lat},${lon});` +
      `nwr["healthcare"~"^(hospital|clinic|centre)$"](around:${radius},${lat},${lon});` +
      `);out center tags;`;
    const body = 'data=' + encodeURIComponent(q);
    const eps = CFG.overpass.endpoints, gap = CFG.overpass.staggerMs || 1200, tmo = CFG.overpass.timeoutMs || 20000;
    const ctrls = [], reasons = [];

    // ยิงเซิร์ฟเวอร์ทีละตัวเหลื่อมกัน (ตัวแรกทันที ตัวถัดไปทุก gap มิลลิวินาที) ตัวไหนตอบก่อนใช้ตัวนั้น
    // เหมาะกับเครือข่ายมือถือที่บางเซิร์ฟเวอร์ค้างหรือจำกัดจำนวนการเรียก
    const tasks = eps.map((ep, i) => (async () => {
      const host = ep.replace(/^https?:\/\//, '').split('/')[0];
      try {
        if (i) await new Promise(r => setTimeout(r, i * gap));
        if (ctrls.some(c => c.done)) throw new Error('skipped');
        const ctrl = { ac: new AbortController(), done: false }; ctrls.push(ctrl);
        const timer = setTimeout(() => ctrl.ac.abort(), tmo);
        try {
          const res = await fetch(ep, { method: 'POST', signal: ctrl.ac.signal,
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
          if (!res.ok) throw new Error('HTTP ' + res.status);
          const json = await res.json();
          if (!Array.isArray(json.elements)) throw new Error('ข้อมูลไม่ถูกต้อง');
          ctrl.done = true;
          return toPOI(json.elements);
        } finally { clearTimeout(timer); }
      } catch (e) {
        if (e.message !== 'skipped') reasons.push(host + ': ' + (e.name === 'AbortError' ? 'หมดเวลา' : e.message));
        throw e;
      }
    })());

    try {
      const out = await Promise.any(tasks);
      ctrls.forEach(c => { if (!c.done) c.ac.abort(); }); // ยกเลิกที่เหลือ
      return out;
    } catch (e) {
      const err = new Error(reasons.join(' | ') || 'ไม่มีเซิร์ฟเวอร์ตอบกลับ');
      err.reasons = reasons;
      console.error('Overpass ล้มเหลวทุกเซิร์ฟเวอร์:', reasons);
      throw err;
    }
  }

  function toPOI(elements) {
    const out = [];
    elements.forEach(el => {
      const t = el.tags || {};
      const a = t.amenity, h = t.healthcare;
      const kind = (a === 'school' || a === 'kindergarten') ? 'school'
        : (a === 'hospital' || a === 'clinic' || h === 'hospital' || h === 'clinic' || h === 'centre') ? 'hospital' : null;
      const lat = el.lat !== undefined ? el.lat : (el.center && el.center.lat);
      const lon = el.lon !== undefined ? el.lon : (el.center && el.center.lon);
      if (!kind || lat == null || lon == null) return;
      const name = t['name:th'] || t.name || t['name:en'] ||
        (kind === 'school' ? 'โรงเรียน (ไม่ระบุชื่อ)' : 'สถานพยาบาล (ไม่ระบุชื่อ)');
      // OSM มักมีทั้งจุดและอาคารของที่เดียวกัน -> ตัดซ้ำ (ชนิด+ชื่อเดียวกัน ห่าง < 150 ม.)
      const dup = out.some(p => p.kind === kind && p.name === name && L.latLng(p.lat, p.lon).distanceTo([lat, lon]) < 150);
      if (!dup) out.push({ lat, lon, kind, name });
    });
    return out;
  }

})(window.APP);
