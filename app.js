/* =============================================================================
 * app.js — จุดเริ่มทำงาน: ตั้งค่าหน้า → สร้างแผนที่ → โหลดข้อมูล → แสดงผล
 * ===========================================================================*/
(function (APP) {
  document.getElementById('siteName').textContent = window.CONFIG.siteName;
  document.getElementById('siteSub').textContent = window.CONFIG.siteSub;
  document.title = window.CONFIG.siteName;

  async function boot() {
    APP.initMap();
    APP.buildControls();

    // ขอบเขตจังหวัดก่อน (ไม่ให้ค้างถ้าล่ม)
    try { APP.drawBoundaries(await APP.loadBoundaries()); }
    catch (e) { console.warn('โหลดขอบเขตจังหวัดไม่สำเร็จ:', e); }

    // ข้อมูลสถานประกอบการ + ร้านคัดแยกขยะ
    try {
      const { places, meta } = await APP.loadAll();
      APP.places = places;
      APP.render();
      const src = meta.factories === 'sheet' ? 'Google Sheets' : 'ไฟล์สำรอง';
      APP.toast(`โหลดข้อมูล ${meta.count} แห่งสำเร็จ (สถานประกอบการจาก ${src})`, 'ok');
    } catch (e) {
      console.error(e);
      APP.toast('เกิดข้อผิดพลาดในการโหลดข้อมูล', 'error');
    }

    const ld = document.getElementById('loading');
    ld.style.opacity = '0'; setTimeout(() => ld.remove(), 500);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(window.APP);
