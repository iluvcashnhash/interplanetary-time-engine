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
  const completedRequests = id => world(id).locator('.facts dd').first().textContent();
  const setPerspective = value => byId('perspective').selectOption(value);
  const mapWorld = id => page.locator(`[data-view-world="${id}"]`);
  const scenario = id => page.locator(`[data-scenario="${id}"]`);
  const waitForPause = () => page.locator('[data-activity="paused"]').waitFor();
  const noOverflow = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  const focusBody = () => page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });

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

  assert.equal(await page.locator('[data-scenario]').count(), 4, 'Four selectable mission scenarios are available');
  assert.equal(await scenario('daily-life').getAttribute('aria-pressed'), 'true');
  assert.equal(await byId('mission-time').textContent(), '000:00:00:00');
  let previousDescription = await byId('scenario-description').textContent();
  for (const preset of ['round-trip', 'blackout', 'sol-drift', 'daily-life']) {
    await scenario(preset).click();
    assert.equal(await byId('preset').inputValue(), preset, 'Scenario cards update the preset control');
    assert.equal(await time(), 0n, 'Selecting a scenario starts its paused timeline at zero');
    await waitForPause();
    assert.equal(await scenario(preset).getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('[data-scenario][aria-pressed="true"]').count(), 1);
    const description = (await byId('scenario-description').textContent()).trim();
    assert.ok(description.length > 0, 'Each scenario explains the experiment');
    assert.notEqual(description, previousDescription, 'Scenario explanations follow the selected preset');
    previousDescription = description;
    await click('next');
    assert.ok(await time() > 0n, 'Scenario next action advances to a real event');
  }
  await scenario('daily-life').click();

  for (const id of ['earth', 'moon', 'mars']) {
    await mapWorld(id).click();
    assert.equal(await byId('perspective').inputValue(), id, 'Map planets select the same perspective as the form');
    assert.equal(await mapWorld(id).getAttribute('aria-pressed'), 'true');
    await byId('next').dispatchEvent('click');
    assert.equal(await mapWorld(id).evaluate(node => node === document.activeElement), true,
      'Rendering the next event preserves the focused map control');
  }
  await click('observer-view');
  assert.equal(await byId('perspective').inputValue(), 'observer');
  assert.equal(await byId('observer-view').getAttribute('aria-pressed'), 'true');
  await click('reset');

  await byId('speed').selectOption('60');
  await focusBody();
  await page.keyboard.press('Space');
  await page.waitForFunction(() => BigInt(document.querySelector('#elapsed').dataset.microseconds) > 0n);
  await page.keyboard.press('Space');
  await waitForPause();
  const shortcutPaused = await time();
  await page.waitForTimeout(100);
  assert.equal(await time(), shortcutPaused, 'Space pauses playback when focus is on the page');
  await page.keyboard.press('n');
  assert.ok(await time() > shortcutPaused, 'N advances to the next event when focus is on the page');

  const beforeTyping = await time();
  await byId('request-text').focus();
  await page.keyboard.type('n ? ');
  assert.equal(await time(), beforeTyping, 'Typing shortcut characters in a request does not change time');
  assert.equal(await byId('help-dialog').evaluate(node => node.open), false);
  await byId('request-text').fill('');
  for (const id of ['speed', 'next']) {
    await byId(id).focus();
    await page.keyboard.press('n');
    await page.keyboard.press('?');
    assert.equal(await time(), beforeTyping, 'Shortcuts do not consume keys on interactive controls');
    assert.equal(await byId('help-dialog').evaluate(node => node.open), false);
  }
  await page.evaluate(() => {
    const targets = document.createElement('div');
    targets.id = 'shortcut-focus-targets';
    const input = document.createElement('input');
    input.id = 'shortcut-input';
    const link = document.createElement('a');
    link.id = 'shortcut-link';
    link.href = '#request-heading';
    link.textContent = 'Keyboard target';
    const editable = document.createElement('div');
    editable.id = 'shortcut-editable';
    editable.contentEditable = 'true';
    targets.append(input, link, editable);
    document.body.append(targets);
  });
  for (const id of ['shortcut-input', 'shortcut-link', 'shortcut-editable']) {
    await byId(id).focus();
    await page.keyboard.press('n');
    await page.keyboard.press('?');
    await page.keyboard.press('Space');
    assert.equal(await time(), beforeTyping, 'Editable elements and links retain their normal keyboard behavior');
    assert.equal(await byId('help-dialog').evaluate(node => node.open), false);
  }
  await byId('shortcut-focus-targets').evaluate(node => node.remove());
  await focusBody();
  await page.keyboard.press('Control+n');
  await page.keyboard.press('Alt+n');
  await page.keyboard.press('Meta+n');
  await page.locator('body').dispatchEvent('keydown', { key: 'n', repeat: true, bubbles: true });
  await page.locator('body').dispatchEvent('keydown', { key: 'n', isComposing: true, bubbles: true });
  assert.equal(await time(), beforeTyping, 'Modified, repeated and composing shortcuts do not advance time');

  const beforePageScroll = await page.evaluate(() => {
    window.scrollTo({ top: 600, behavior: 'instant' });
    return window.scrollY;
  });
  assert.ok(beforePageScroll > 0, 'The page can scroll before testing Shift+Space');
  await page.keyboard.press('Shift+Space');
  assert.equal(await byId('activity').getAttribute('data-activity'), 'paused', 'Shift+Space keeps native page scrolling');
  await page.waitForFunction(previous => window.scrollY < previous, beforePageScroll);
  assert.equal(await time(), beforeTyping);
  await page.keyboard.press('Shift+N');
  assert.equal(await time(), beforeTyping, 'Shift+N does not activate the unmodified next-event shortcut');

  await page.keyboard.press('Shift+?');
  assert.equal(await byId('help-dialog').isVisible(), true, 'Question mark opens the help dialog');
  assert.equal(await byId('help-dialog').evaluate(node => node.open), true);
  await byId('help-dialog').dispatchEvent('keydown', { key: 'n', bubbles: true });
  await byId('help-dialog').dispatchEvent('keydown', { key: ' ', code: 'Space', bubbles: true });
  assert.equal(await time(), beforeTyping, 'Dialog interactions cannot advance simulation time');
  assert.equal(await byId('help-dialog').evaluate(node => node.open), true);
  await page.keyboard.press('Escape');
  assert.equal(await byId('help-dialog').isVisible(), false, 'Escape closes the help dialog');
  assert.equal(await time(), beforeTyping);
  await click('help');
  assert.equal(await byId('help-dialog').isVisible(), true);
  await click('help-close');
  assert.equal(await byId('help-dialog').isVisible(), false);
  await click('reset');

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
  const beforeListScroll = await time();
  for (const id of ['history', 'signals']) {
    await byId(id).scrollIntoViewIfNeeded();
    await byId(id).focus();
    await byId(id).evaluate(node => { node.scrollTop = 0; });
    assert.equal(await byId(id).evaluate(node => node.scrollHeight > node.clientHeight), true,
      `${id} contains enough real entries to exercise native scrolling`);
    await page.keyboard.press('Space');
    assert.equal(await byId('activity').getAttribute('data-activity'), 'paused',
      `Space in the focused ${id} scroll region does not start playback`);
    await page.waitForFunction(id => document.getElementById(id).scrollTop > 0, id);
    assert.equal(await time(), beforeListScroll, `Scrolling ${id} does not advance simulation time`);
  }

  await byId('preset').selectOption('sol-drift');
  assert.equal(await time(), 0n);
  assert.equal(await scenario('sol-drift').getAttribute('aria-pressed'), 'true', 'The preset selector also updates scenario cards');
  assert.equal(await byId('mode').inputValue(), 'orbital');
  assert.match(await byId('mode-note').textContent(), /circular, coplanar/i);
  await byId('mode').selectOption('fixed');
  assert.match(await byId('mode-note').textContent(), /fixed physical/i);
  await byId('preset').selectOption('blackout');
  assert.equal(await page.locator('[data-signal-status="queued"]').count(), 1);
  assert.equal(await byId('network-routes').locator('.network-route.is-down').count(), 1,
    'Blackout disconnects the corresponding route on the map');
  assert.equal(await byId('network-routes').locator('[data-route="earth:mars"].is-down').count(), 1);
  assert.equal(await byId('network-routes').locator('[data-route]').count(), await byId('links').locator('li:not(.empty)').count(),
    'The map and link list show the same projected routes');
  assert.equal(await byId('links').locator('.badge.warm').count(), 1);
  assert.equal(await byId('links').locator('li').filter({ hasText: /Earth.*Mars/ }).locator('.badge.warm').count(), 1,
    'The Earth–Mars link row and map both identify the same disconnected route');
  assert.equal(await byId('network-signals').locator('[data-signal-id]').count(), 0,
    'Queued signals have no flight marker');
  assert.match(await byId('link-toggle').textContent(), /Reconnect/);
  await click('link-toggle');
  assert.equal(await page.locator('[data-signal-status="inflight"]').count(), 1);
  assert.equal(await byId('network-routes').locator('.network-route.is-down').count(), 0);
  assert.equal(await byId('links').locator('.badge.warm').count(), 0);
  assert.equal(await byId('network-signals').locator('[data-signal-id]').count(), 1,
    'Observers see the launched signal on the map');

  const request = 'Check antenna alignment';
  await byId('from').selectOption('earth');
  await byId('to').selectOption('mars');
  await byId('request-text').fill(request);
  await click('send');
  assert.equal(await page.locator('[data-signal-status="inflight"]').count(), 2);
  assert.ok((await byId('signals').textContent()).includes(request));
  assert.equal(await byId('request-text').inputValue(), '');
  assert.ok((await byId('request-feedback').textContent()).trim().length > 0, 'Sending a request provides visible feedback');
  assert.equal(await byId('request-feedback').getAttribute('role'), 'status');

  await setPerspective('mars');
  assert.equal(await byId('from').inputValue(), 'mars');
  assert.equal(await byId('from').isDisabled(), true);
  assert.equal(await knowledge('earth'), 'unknown');
  assert.equal(await byId('signals').locator('.entry').count(), 0);
  await click('next');
  assert.equal(await time(), 600_000_000n);
  assert.equal(await byId('mission-time').textContent(), '000:00:10:00');
  assert.equal(await knowledge('earth'), 'report');
  assert.equal(await knowledge('moon'), 'unknown');
  assert.match(await world('earth').textContent(), /Age since observation600\s*s/);

  await setPerspective('earth');
  assert.equal(await knowledge('mars'), 'unknown');
  assert.equal(await page.locator('[data-signal-status="sent"]').count(), 2);
  assert.doesNotMatch(await byId('signals').textContent(), /Time to arrival/);
  assert.equal(await byId('network-signals').locator('[data-signal-id]').count(), 0,
    'Earth cannot see the real flight progress of its unconfirmed outgoing requests');
  for (let i = 0; i < 3; ++i) await click('next');
  assert.equal(await time(), 720_000_000n);
  assert.equal(await knowledge('mars'), 'unknown');
  assert.equal(await byId('network-signals').locator('[data-signal-id]').count(), 0,
    'Remote work finishing cannot reveal return flight progress to Earth');
  await setPerspective('observer');
  assert.equal(await completedRequests('mars'), '2', 'The observer confirms work really finished at the remote boundary');
  assert.equal(await byId('network-signals').locator('[data-signal-id]').count(), 2);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const animatedUnderReducedMotion = await page.locator('.signal-dot, .network-route, [data-view-world], .play-icon').evaluateAll(nodes =>
    nodes.flatMap(node => {
      const style = getComputedStyle(node);
      const durations = `${style.animationDuration},${style.transitionDuration}`.split(',').map(Number.parseFloat);
      return durations.some(value => value > 0.01) ? [{ className: node.getAttribute('class'), durations }] : [];
    }));
  assert.deepEqual(animatedUnderReducedMotion, [], 'Reduced motion removes decorative animation and transitions');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await setPerspective('earth');
  assert.equal(await knowledge('mars'), 'unknown');
  assert.equal(await byId('network-signals').locator('[data-signal-id]').count(), 0);
  await click('next');
  assert.equal(await time(), 1320_000_000n);
  assert.equal(await knowledge('mars'), 'report');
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
  assert.equal(await byId('network-routes').locator('[data-route]').count(), await byId('links').locator('li:not(.empty)').count(),
    'Changing perspective also filters map routes');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Русский' }).click();
  assert.equal(await page.locator('html').getAttribute('lang'), 'ru');
  assert.equal(await page.evaluate(() => localStorage.getItem('ite-language')), 'ru');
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

  await page.getByRole('button', { name: 'Русский' }).click();
  await page.reload();
  await waitForPause();
  assert.equal(await page.locator('html').getAttribute('lang'), 'ru', 'Reload restores the language preference');
  assert.equal(await page.getByRole('heading', { name: 'Поселения' }).count(), 1);
  for (const [width, height] of [[320, 900], [390, 844], [768, 1024], [1440, 1000]]) {
    await page.setViewportSize({ width, height });
    assert.equal(await noOverflow(), true, `Russian interface fits a ${width}px viewport`);
    assert.equal(await byId('play').isVisible(), true);
    assert.equal(await mapWorld('earth').isVisible(), true);
    if (width === 320) await screenshot('mobile-320-ru.png');
  }
  await page.setViewportSize({ width: 320, height: 900 });
  await click('help');
  assert.equal(await byId('help-dialog').isVisible(), true);
  assert.match(await byId('help-dialog').textContent(), /[А-Яа-яЁё]{3,}/, 'Help is available in Russian');
  const closeLabel = await byId('help-close').getAttribute('aria-label') ?? await byId('help-close').textContent();
  assert.match(closeLabel, /[А-Яа-яЁё]{3,}/, 'The dialog close control is localized');
  assert.equal(await byId('help-close').isVisible(), true);
  assert.equal(await noOverflow(), true, 'Russian help remains usable at 320px');
  await screenshot('mobile-320-ru-help.png');
  await page.keyboard.press('Escape');
  assert.equal(await byId('help-dialog').isVisible(), false);

  await page.getByRole('button', { name: 'English' }).click();
  assert.equal(await page.evaluate(() => localStorage.getItem('ite-language')), 'en');
  await page.reload();
  await waitForPause();
  assert.equal(await page.locator('html').getAttribute('lang'), 'en', 'English preference also survives reload');
  for (const [width, height] of [[320, 900], [390, 844], [720, 500], [768, 1024], [1440, 1000]]) {
    await page.setViewportSize({ width, height });
    assert.equal(await noOverflow(), true, `English interface fits a ${width}px viewport`);
    assert.equal(await byId('next').isVisible(), true);
    assert.equal(await scenario('round-trip').isVisible(), true);
    if (width === 768) await screenshot('tablet-768-en.png');
  }

  const { Simulation, createScenario } = await import('../dist/src/index.js');
  const importedScenario = createScenario();
  const customName = '<img src=x onerror=window.smokeXss=1> ' + 'LunarResearchStation'.repeat(5);
  importedScenario.worlds = importedScenario.worlds.filter(world => world.id === 'moon')
    .map(world => ({ ...world, name: customName }));
  importedScenario.agents = importedScenario.agents.filter(agent => agent.world === 'moon');
  const customSnapshot = JSON.stringify(new Simulation(importedScenario).snapshot());
  await byId('import-file').setInputFiles({
    name: 'single-world.json', mimeType: 'application/json', buffer: Buffer.from(customSnapshot),
  });
  await page.getByText('Simulation restored.', { exact: true }).waitFor();
  assert.equal(await page.locator('.world').count(), 1);
  assert.equal(await mapWorld('earth').isVisible(), false, 'Absent imported worlds cannot be selected on the map');
  assert.equal(await mapWorld('mars').isVisible(), false);
  assert.equal(await mapWorld('moon').isVisible(), true);
  assert.ok((await mapWorld('moon').textContent()).includes(customName), 'Custom world names render literally on the map');
  assert.ok((await world('moon').textContent()).includes(customName));
  assert.equal(await page.locator('img').count(), 0);
  assert.equal(await page.evaluate(() => window.smokeXss), undefined);
  assert.equal(await byId('network-routes').locator('[data-route]').count(), 0);
  assert.equal(await byId('send').isDisabled(), true);
  await page.setViewportSize({ width: 320, height: 900 });
  assert.equal(await noOverflow(), true, 'Long custom names and a subset-world import fit narrow screens');
  const mapLabelOverflow = await mapWorld('moon').evaluate(button => {
    const map = button.closest('.network-map').getBoundingClientRect();
    return [...button.querySelectorAll('.network-name, .network-knowledge')].flatMap(label => {
      const bounds = label.getBoundingClientRect();
      const contained = bounds.top >= map.top - 1 && bounds.bottom <= map.bottom + 1 &&
        bounds.left >= map.left - 1 && bounds.right <= map.right + 1;
      return contained ? [] : [{ label: label.className, map: map.toJSON(), bounds: bounds.toJSON() }];
    });
  });
  assert.deepEqual(mapLabelOverflow, [], 'Custom world labels stay inside the map and cannot overlap its statistics');
  const accessibleCustomName = await page.getByRole('button', { name: customName, exact: false }).count() === 1;
  const customNameTitle = (await mapWorld('moon').getAttribute('title') ?? '').includes(customName);
  assert.equal(accessibleCustomName || customNameTitle, true, 'The complete custom name remains accessible when the visual label is bounded');
  await screenshot('mobile-320-custom-world.png');
  assert.deepEqual(errors, []);
  console.log('Browser smoke passed at 320/390/720/768/1440px: scenarios, map projections, playback, shortcuts/help, reduced motion, causality, files, custom worlds and persisted EN/RU.');
} finally {
  try {
    await browser?.close();
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}
