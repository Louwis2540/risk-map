/* =============================================================================
 * config.js — ตั้งค่าทั้งหมดของเว็บไซต์ (แก้ตรงนี้ที่เดียว)
 * ระบบ: ฐานข้อมูลแผนที่ความเสี่ยงสิ่งแวดล้อม–อาชีวอนามัย เขต 7
 * ===========================================================================*/
window.CONFIG = {
  siteName: 'ฐานข้อมูลแผนที่ความเสี่ยงสิ่งแวดล้อม–อาชีวอนามัย เขต 7',
  siteSub: 'เขตสุขภาพที่ 7 (ขอนแก่น · ร้อยเอ็ด · มหาสารคาม · กาฬสินธุ์)',

  // มุมมองแผนที่เริ่มต้น
  center: [16.35, 103.3],
  zoom: 8,

  // จังหวัดในพื้นที่ + สีประจำจังหวัด
  provinces: ['ขอนแก่น', 'ร้อยเอ็ด', 'มหาสารคาม', 'กาฬสินธุ์'],
  provinceColors: {
    'กาฬสินธุ์': '#2196f3',
    'ขอนแก่น':  '#ffeb3b',
    'มหาสารคาม': '#4caf50',
    'ร้อยเอ็ด':  '#f06292'
  },

  /* ---------------------------------------------------------------------------
   * แหล่งข้อมูล = Google Sheets (เผยแพร่เป็น CSV)
   * วิธีเติม URL: ไฟล์ > แชร์ > เผยแพร่ไปยังเว็บ > เลือกชีต > รูปแบบ CSV
   * ถ้าปล่อยว่าง ('') ระบบจะใช้ไฟล์สำรอง fallback ในโปรเจกต์แทน (แผนที่ยังทำงานได้)
   * ------------------------------------------------------------------------- */
  sheets: {
    // สถานประกอบการเสี่ยง 4 จังหวัด — นำ data/factories.csv ไปนำเข้า Google Sheet ก่อน แล้ววาง URL ที่นี่
    factories: '',
    // ร้านคัดแยกขยะอิเล็กทรอนิกส์ ต.หนองซอน — ชีตเดิมของ lead-risk-map (ใช้งานได้เลย)
    ewaste: 'https://docs.google.com/spreadsheets/d/e/2PACX-1vTQfZu_hz_OBUlxybl638n9KuY7qA3Pq17_B72waIU84f2HJaEDRPOp-Qou9nT9bb_dFrydPF6T7OA4/pub?output=csv'
  },

  // ไฟล์สำรอง (ใช้เมื่อยังไม่ได้ตั้ง URL ชีต หรือโหลดชีตไม่สำเร็จ)
  fallback: {
    factories: 'data/factories.json'
  },

  // ดึงจุด รพ./รร. จริงจาก OpenStreetMap (Overpass API)
  overpass: {
    enabled: true,
    endpoints: [
      'https://overpass-api.de/api/interpreter',
      'https://overpass.kumi.systems/api/interpreter',
      'https://overpass.private.coffee/api/interpreter',
      'https://lz4.overpass-api.de/api/interpreter',
      'https://overpass.openstreetmap.fr/api/interpreter'
    ],
    radius: 5000,     // เมตร รอบสถานประกอบการที่เลือก (เท่ากับวงรัศมีนอกสุด)
    timeoutMs: 20000, // รอแต่ละเซิร์ฟเวอร์ไม่เกินเท่านี้
    staggerMs: 1200   // ยิงเซิร์ฟเวอร์ถัดไปทุกกี่ มิลลิวินาที (ตัวไหนตอบก่อนใช้ตัวนั้น)
  },

  // ทิศทางลมแบบ real-time (Open-Meteo)
  wind: { enabled: true, plumeLength: 5000 },

  // วงแหวนรัศมีเฝ้าระวังรอบสถานประกอบการ (เมตร)
  rings: [
    { r: 500,  c: '#b71c1c' },
    { r: 1000, c: '#d32f2f' },
    { r: 3000, c: '#f57c00' },
    { r: 5000, c: '#fbc02d' }
  ],
  ewasteRadius: 100, // รัศมีเฝ้าระวังของร้านคัดแยกขยะ (เมตร) — เท่าเดิมของ lead-risk-map

  // ขอบเขตจังหวัด/อำเภอ (GeoJSON)
  geojson: {
    provinces: 'https://raw.githubusercontent.com/chingchai/OpenGISData-Thailand/master/provinces.geojson',
    districts: 'https://raw.githubusercontent.com/chingchai/OpenGISData-Thailand/master/districts.geojson'
  }
};

/* ประเภทความเสี่ยง (category) — ใช้ทำ legend / ตัวกรอง / ป้ายสถิติ / ไอคอน */
window.CATEGORIES = {
  biomass:    { label: 'โรงไฟฟ้าชีวมวล',       color: '#1565c0', icon: 'fa-bolt',    source: 'factory' },
  sugar:      { label: 'โรงงานน้ำตาล',          color: '#f57c00', icon: 'fa-industry',source: 'factory' },
  lead:       { label: 'ตะกั่ว (Lead)',         color: '#9c27b0', icon: 'fa-vial',    source: 'factory' },
  silicosis:  { label: 'ซิลิโคสิส (Silicosis)', color: '#795548', icon: 'fa-lungs',   source: 'factory' },
  sili_asbes: { label: 'ซิลิโคสิส & แร่ใยหิน',   color: '#d84315', icon: 'fa-smog',    source: 'factory' },
  ewaste:     { label: 'คัดแยกขยะอิเล็กทรอนิกส์', color: '#00897b', icon: 'fa-recycle', source: 'ewaste'  }
};
