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
  APP.fetchPOI = async function (lat, lon, radius) {
    radius = radius || CFG.overpass.radius;
    const q = `[out:json][timeout:25];(` +
      `node["amenity"~"^(hospital|clinic)$"](around:${radius},${lat},${lon});` +
      `way["amenity"~"^(hospital|clinic)$"](around:${radius},${lat},${lon});` +
      `node["amenity"="school"](around:${radius},${lat},${lon});` +
      `way["amenity"="school"](around:${radius},${lat},${lon});` +
      `);out center tags;`;
    for (const ep of CFG.overpass.endpoints) {
      try {
        const res = await fetch(ep, { method: 'POST', body: 'data=' + encodeURIComponent(q) });
        if (!res.ok) continue;
        const json = await res.json();
        return (json.elements || []).map(el => {
          const c = el.type === 'node' ? { lat: el.lat, lon: el.lon } : (el.center || {});
          if (c.lat == null) return null;
          const am = (el.tags && el.tags.amenity) || '';
          return {
            lat: c.lat, lon: c.lon,
            kind: am === 'school' ? 'school' : 'hospital',
            name: (el.tags && (el.tags['name:th'] || el.tags.name)) || (am === 'school' ? 'โรงเรียน (ไม่ระบุชื่อ)' : 'สถานพยาบาล (ไม่ระบุชื่อ)')
          };
        }).filter(Boolean);
      } catch (e) { /* ลอง endpoint ถัดไป */ }
    }
    throw new Error('ดึงข้อมูล OpenStreetMap ไม่สำเร็จ');
  };

})(window.APP);
