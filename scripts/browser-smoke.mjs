import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { serveDemo } from './serve.mjs';

const { PLAYWRIGHT_MODULE, PLAYWRIGHT_EXECUTABLE_PATH, PLAYWRIGHT_NO_SANDBOX, PLAYWRIGHT_SCREENSHOT_DIR } = process.env;
let chromium;
try {
  ({ chromium } = await import(PLAYWRIGHT_MODULE ?? 'playwright'));
} catch (error) {
  if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error;
  throw new Error('Browser smoke needs Playwright. Install it locally or set PLAYWRIGHT_MODULE to its module path.');
}

const server = await serveDemo(0);
let browser;
try {
  browser = await chromium.launch({
    headless: true,
    ...(PLAYWRIGHT_EXECUTABLE_PATH ? { executablePath: PLAYWRIGHT_EXECUTABLE_PATH } : {}),
    ...(PLAYWRIGHT_NO_SANDBOX === '1' ? { args: ['--no-sandbox'] } : {}),
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, locale: 'en-US' });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', entry => { if (entry.type() === 'error') errors.push(entry.text()); });

  const url = `http://127.0.0.1:${server.address().port}`;
  const head = await fetch(`${url}/src/index.js`, { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.match(head.headers.get('content-type'), /^text\/javascript/);
  assert.equal((await fetch(`${url}/demo/%2e%2e%2Fpackage.json`)).status, 404);
  assert.equal((await fetch(`${url}/src/index.js%2F..`)).status, 404);
  assert.equal((await fetch(`${url}/package.json`)).status, 404);
  assert.equal((await fetch(url, { method: 'POST' })).status, 405);

  const day = 86_400_000_000n;
  const year = day * 3_652_425n / 10_000n;
  const byId = id => page.locator(`#${id}`);
  const click = id => byId(id).click();
  const time = async () => BigInt(await byId('elapsed').getAttribute('data-microseconds'));
  const world = id => page.locator(`[data-world="${id}"]`);
  const knowledge = id => world(id).locator('.crew').getAttribute('data-facts');
  const setPerspective = value => byId('perspective').selectOption(value);
  const waitForPause = () => page.locator('[data-activity="paused"]').waitFor();
  const noOverflow = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

  async function screenshot(name) {
    if (PLAYWRIGHT_SCREENSHOT_DIR) {
      await mkdir(PLAYWRIGHT_SCREENSHOT_DIR, { recursive: true });
      await page.screenshot({ path: join(PLAYWRIGHT_SCREENSHOT_DIR, name), fullPage: true });
    }
  }

  await page.goto(url);
  await waitForPause();
  assert.equal(await time(), 0n);
  assert.equal(await page.locator('.world').count(), 3);
  assert.equal(await page.locator('.model').textContent(), 'Educational simulation');
  assert.equal(await noOverflow(), true);
  await screenshot('desktop-observer.png');

  await byId('speed').selectOption('60');
  await byId('play').focus();
  await page.keyboard.press('Space');
  await page.waitForFunction(() => BigInt(document.querySelector('#elapsed').dataset.microseconds) > 0n);
  await page.keyboard.press('Space');
  await waitForPause();
  const paused = await time();
  await page.waitForTimeout(150);
  assert.equal(await time(), paused);
  await byId('speed').selectOption('3600');

  await click('reset');
  assert.equal(await time(), 0n);
  await click('next');
  const afterNext = await time();
  assert.ok(afterNext > 0n);
  await click('day');
  await waitForPause();
  assert.equal(await time(), afterNext + day);
  await click('year');
  await waitForPause();
  assert.equal(await time(), afterNext + day + year);
  assert.equal(await byId('history').locator('.entry').count(), 30);

  await byId('preset').selectOption('sol-drift');
  assert.equal(await time(), 0n);
  assert.equal(await byId('mode').inputValue(), 'orbital');
  assert.match(await byId('mode-note').textContent(), /circular, coplanar/i);
  await byId('mode').selectOption('fixed');
  assert.match(await byId('mode-note').textContent(), /fixed physical/i);
  await byId('preset').selectOption('blackout');
  assert.equal(await page.locator('[data-signal-status="queued"]').count(), 1);
  assert.match(await byId('link-toggle').textContent(), /Reconnect/);
  await click('link-toggle');
  assert.equal(await page.locator('[data-signal-status="inflight"]').count(), 1);

  const request = 'Check antenna alignment';
  await byId('request-text').fill(request);
  await click('send');
  assert.equal(await page.locator('[data-signal-status="inflight"]').count(), 2);
  assert.ok((await byId('signals').textContent()).includes(request));

  await setPerspective('mars');
  assert.equal(await byId('from').inputValue(), 'mars');
  assert.equal(await byId('from').isDisabled(), true);
  assert.equal(await knowledge('earth'), 'unknown');
  assert.equal(await byId('signals').locator('.entry').count(), 0);
  await click('next');
  assert.equal(await time(), 600_000_000n);
  assert.equal(await knowledge('earth'), 'report');
  assert.equal(await knowledge('moon'), 'unknown');
  assert.match(await world('earth').textContent(), /Age since observation600\s*s/);

  await setPerspective('earth');
  assert.equal(await knowledge('mars'), 'unknown');
  assert.equal(await page.locator('[data-signal-status="sent"]').count(), 2);
  assert.doesNotMatch(await byId('signals').textContent(), /Time to arrival/);
  for (let i = 0; i < 3; ++i) await click('next');
  assert.equal(await time(), 720_000_000n);
  assert.equal(await knowledge('mars'), 'unknown');
  await click('next');
  assert.equal(await time(), 1320_000_000n);
  assert.equal(await knowledge('mars'), 'report');
  const completedRequests = id => world(id).locator('.facts dd').first().textContent();
  assert.equal(await completedRequests('mars'), '1');
  await setPerspective('observer');
  assert.equal(await completedRequests('mars'), '2');
  await setPerspective('earth');
  assert.match(await world('mars').textContent(), /Received1,320\s*s/);
  assert.equal(await noOverflow(), true);
  await screenshot('desktop-earth-report.png');

  const savedTime = await time();
  await byId('import-file').setInputFiles({
    name: 'invalid.json', mimeType: 'application/json', buffer: Buffer.from('{invalid'),
  });
  await page.getByRole('alert').waitFor();
  assert.match(await byId('issue').textContent(), /previous simulation/);
  assert.equal(await time(), savedTime);

  for (const format of ['snapshot', 'replay']) {
    const downloaded = page.waitForEvent('download');
    await click(format);
    const download = await downloaded;
    assert.equal(download.suggestedFilename(), `ite-blackout-${format}.json`);
    const buffer = await readFile(await download.path());
    assert.ok(buffer.length <= 5 * 1024 * 1024);
    assert.equal(JSON.parse(buffer.toString('utf8')).schema, `ite.${format}.v1`);
    await click('reset');
    assert.equal(await time(), 0n);
    await byId('import-file').setInputFiles({ name: download.suggestedFilename(), mimeType: 'application/json', buffer });
    await page.getByText('Simulation restored.', { exact: true }).waitFor();
    assert.equal(await time(), savedTime);
    assert.equal(await completedRequests('mars'), '1');
  }

  await setPerspective('moon');
  assert.equal(await byId('link-toggle').isDisabled(), true);
  assert.equal(await knowledge('mars'), 'unknown');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Русский' }).click();
  assert.equal(await page.locator('html').getAttribute('lang'), 'ru');
  assert.equal(await page.getByRole('heading', { name: 'Поселения' }).count(), 1);
  await setPerspective('earth');
  assert.match(await world('mars').textContent(), /Последний полученный отчёт/);
  assert.equal(await noOverflow(), true);
  await screenshot('mobile-390-ru.png');
  await page.getByRole('button', { name: 'English' }).click();
  assert.equal(await page.locator('html').getAttribute('lang'), 'en');
  assert.equal(await noOverflow(), true);

  const literalMarkup = '<img src=x onerror=window.smokeXss=1> Verify station status';
  await byId('request-text').fill(literalMarkup);
  await click('send');
  assert.ok((await byId('signals').textContent()).includes(literalMarkup));
  assert.equal(await byId('signals').locator('img').count(), 0);
  assert.equal(await noOverflow(), true);
  assert.deepEqual(errors, []);
  console.log('Browser smoke passed on desktop and 390px: playback, jumps, presets, links, causality, files and languages.');
} finally {
  try {
    await browser?.close();
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}
