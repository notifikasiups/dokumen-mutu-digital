import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import puppeteer from 'puppeteer';

const base = new URL(process.env.TEST_BASE_URL || 'http://127.0.0.1:3100');
assert(['localhost', '127.0.0.1'].includes(base.hostname));
const browser = await puppeteer.launch({headless: true, args: ['--no-sandbox']});
try {
  const page = await browser.newPage();
  await page.setRequestInterception(true);
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.origin !== base.origin) return request.abort();
    if (!url.pathname.startsWith('/api/v2/')) return request.continue();
    const data = url.pathname.endsWith('/me')
      ? {user: {role: 'Viewer', fullName: 'Pengguna Uji', bidang: 'PMA'}}
      : {folders: [], documents: [], searchResults: [], recent: [], breadcrumb: []};
    return request.respond({contentType: 'application/json', body: JSON.stringify(data)});
  });
  await page.goto(base.origin + '/?view=masterDashboard');
  const banners = 'section[aria-label="Kelompok Master Dokumen"] button';
  await page.waitForSelector(banners);
  assert.deepEqual(await page.$$eval(banners, buttons => buttons.map(b => b.innerText.trim().replace(/\s+/g, ' '))),
    ['Sertifikasi', 'Asesmen COMING SOON', 'Konsultasi Sistem Manajemen COMING SOON']);
  assert.deepEqual(await page.$$eval(banners, buttons => buttons.map(b => b.disabled)), [false, true, true]);
  await fs.mkdir('tests/output', {recursive: true});
  for (const width of [1440, 390, 320]) {
    await page.setViewport({width, height: 880});
    await page.evaluate(() => document.fonts.ready);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    if (width !== 320) await page.screenshot({path: 'tests/output/master-banners-' + width + '.png'});
  }
  const button = await page.$(banners);
  const bounds = await button.boundingBox();
  await button.click({offset: {x: bounds.width - 8, y: bounds.height / 2}});
  await page.waitForFunction(() => new URL(location.href).searchParams.get('category') === 'Sertifikasi');
  console.log('PASS master service banners, mobile layout and full-width activation');
} finally {
  await browser.close();
}
