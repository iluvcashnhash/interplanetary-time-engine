import { DEFAULT_WORLDS, EARTH_DAY } from '../src/index.js';
import type { LinkConfig, Perspective, Preset, SimulationView, WorldId } from '../src/index.js';
import { DemoController } from './controller.js';
import type { Speed } from './controller.js';
import type { Language, TextKey } from './i18n.js';
import { byId, presentation, renderDashboard } from './render.js';
import { missionTime } from './telemetry.js';
import { renderTelemetry } from './telemetry-render.js';

const presets = ['daily-life', 'round-trip', 'blackout', 'sol-drift'] as const;
const modes = ['fixed', 'orbital'] as const;
const button = (id: string) => byId<HTMLButtonElement>(id);
const select = (id: string) => byId<HTMLSelectElement>(id);
const requestText = byId<HTMLTextAreaElement>('request-text');
const fileInput = byId<HTMLInputElement>('import-file');

function savedLanguage(): Language {
  try { return localStorage.getItem('ite-language') === 'ru' ? 'ru' : 'en'; }
  catch { return 'en'; }
}

let language: Language = savedLanguage();
let display = presentation(language);
let perspective: Perspective = 'observer';
let fileNotice: 'imported' | 'downloaded' | null = null;
let requestNotice = false;
const helpDialog = byId<HTMLDialogElement>('help-dialog');
const scenarioDescriptions: Record<Preset, TextKey> = {
  'daily-life': 'dailyDescription',
  'round-trip': 'roundTripDescription',
  blackout: 'blackoutDescription',
  'sol-drift': 'solDriftDescription',
};

const controller = new DemoController({
  now: () => performance.now(),
  schedule(callback, delayMs) {
    const timer = window.setTimeout(callback, delayMs);
    return () => window.clearTimeout(timer);
  },
}, render);

interface SelectOption { value: string; label: string }
function updateSelect(id: string, options: SelectOption[], preferred: string): void {
  const control = select(id);
  const current = [...control.options];
  if (current.length !== options.length ||
      options.some(({ value, label }, index) => current[index]?.value !== value || current[index]?.text !== label)) {
    control.replaceChildren(...options.map(({ value, label }) => new Option(label, value)));
  }
  const selected = options.some(option => option.value === preferred) ? preferred : options[0]?.value ?? '';
  if (control.value !== selected) control.value = selected;
}

function text(id: string, value: string): void {
  const node = byId(id);
  if (node.textContent !== value) node.textContent = value;
}

function earthMarsLink(view: SimulationView) {
  return view.links.find(({ from, to }) =>
    (from === 'earth' && to === 'mars') || (from === 'mars' && to === 'earth'));
}

function render(): void {
  const { t } = display;
  const { activity, issue, preset, speed } = controller.status;
  const busy = activity === 'advancing' || activity === 'importing';
  const playing = activity === 'playing';
  const view = controller.view(perspective);
  perspective = view.perspective;

  const status = byId('activity');
  status.dataset.activity = activity;
  status.className = `badge ${playing ? 'good' : busy ? 'warm' : 'quiet'}`;
  text('activity', t(activity));
  text('elapsed', display.seconds(view.nowUs));
  text('mission-time', missionTime(view.nowUs));
  byId('elapsed').dataset.microseconds = String(view.nowUs);
  button('play').dataset.playing = String(playing);
  text('play-label', t(playing ? 'pause' : 'play'));
  select('speed').value = String(speed);
  for (const id of ['play', 'next', 'day', 'year', 'snapshot', 'replay']) button(id).disabled = busy;
  select('speed').disabled = busy;
  select('mode').disabled = busy;

  const worldOptions = view.worlds.map(world => ({
    value: world.profile.id, label: display.worldName(world),
  }));
  updateSelect('preset', presets.map(value => ({ value, label: t(value) })), preset);
  updateSelect('perspective', [{ value: 'observer', label: t('observer') }, ...worldOptions], perspective);
  updateSelect('mode', modes.map(value => ({ value, label: t(value) })), view.mode);
  text('scenario-description', t(scenarioDescriptions[preset]));
  for (const control of document.querySelectorAll<HTMLButtonElement>('[data-scenario]')) {
    control.setAttribute('aria-pressed', String(control.dataset.scenario === preset));
  }
  updateSelect('from', perspective === 'observer' ? worldOptions : worldOptions.filter(o => o.value === perspective),
    select('from').value || 'earth');
  const destinations = worldOptions.filter(o => o.value !== select('from').value);
  updateSelect('to', destinations, select('to').value || 'mars');
  select('from').disabled = busy || perspective !== 'observer' || destinations.length === 0;
  select('to').disabled = busy || destinations.length === 0;
  requestText.disabled = busy || destinations.length === 0;
  button('send').disabled = busy || destinations.length === 0;

  const earthMars = earthMarsLink(view);
  button('link-toggle').disabled = busy || !earthMars;
  text('link-toggle', t(earthMars ? earthMars.available ? 'disconnect' : 'reconnect' : 'linkHidden'));
  text('link-note', earthMars ? t('outageExplanation') : '');

  const alert = byId('issue');
  alert.hidden = issue === null;
  text('issue', issue === null ? '' : t(issue.code) + (issue.detail ? ` ${issue.detail.slice(0, 500)}` : ''));
  text('file-status', fileNotice === null ? '' : t(fileNotice));
  text('request-feedback', requestNotice ? t('requestSent') : '');
  renderTelemetry(view, language);
  renderDashboard(view, display);
}

function applyLanguage(): void {
  document.documentElement.lang = language;
  display = presentation(language);
  for (const node of document.querySelectorAll<HTMLElement>('[data-i18n]')) {
    node.textContent = display.t(node.dataset.i18n as TextKey);
  }
  for (const node of document.querySelectorAll<HTMLElement>('[data-i18n-label]')) {
    node.setAttribute('aria-label', display.t(node.dataset.i18nLabel as TextKey));
  }
  for (const node of document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('[data-i18n-placeholder]')) {
    node.placeholder = display.t(node.dataset.i18nPlaceholder as TextKey);
  }
  for (const control of document.querySelectorAll<HTMLButtonElement>('[data-language]')) {
    control.setAttribute('aria-pressed', String(control.dataset.language === language));
  }
  render();
}

button('play').addEventListener('click', () => {
  if (controller.status.activity === 'playing') controller.pause();
  else controller.play();
});
button('next').addEventListener('click', () => controller.nextEvent());
button('day').addEventListener('click', () => controller.jump(EARTH_DAY));
button('year').addEventListener('click', () => controller.jump(DEFAULT_WORLDS.earth.seasonalYearUs));
button('reset').addEventListener('click', () => {
  fileNotice = null;
  requestNotice = false;
  controller.reset();
});
select('speed').addEventListener('change', () => controller.setSpeed(Number(select('speed').value) as Speed));
function chooseScenario(preset: Preset): void {
  fileNotice = null;
  requestNotice = false;
  controller.reset(preset);
}
select('preset').addEventListener('change', () => chooseScenario(select('preset').value as Preset));
for (const control of document.querySelectorAll<HTMLButtonElement>('[data-scenario]')) {
  control.addEventListener('click', () => chooseScenario(control.dataset.scenario as Preset));
}
for (const control of document.querySelectorAll<HTMLButtonElement>('[data-view-world]')) {
  control.addEventListener('click', () => {
    const target = control.dataset.viewWorld as WorldId;
    if (controller.view().worlds.some(world => world.profile.id === target)) {
      perspective = target;
      render();
    }
  });
}
button('observer-view').addEventListener('click', () => { perspective = 'observer'; render(); });
select('perspective').addEventListener('change', () => {
  perspective = select('perspective').value as Perspective;
  render();
});
select('mode').addEventListener('change', () => {
  controller.execute({ type: 'mode', mode: select('mode').value as LinkConfig['mode'] });
});
button('link-toggle').addEventListener('click', () => {
  const link = earthMarsLink(controller.view(perspective));
  if (link) controller.execute({ type: 'link', from: 'earth', to: 'mars', available: !link.available });
});
select('from').addEventListener('change', render);
byId('request-form').addEventListener('submit', event => {
  event.preventDefault();
  const success = controller.execute({
    type: 'send', kind: 'request',
    from: select('from').value as WorldId,
    to: select('to').value as WorldId,
    text: requestText.value,
  });
  if (success) {
    requestText.value = '';
    requestNotice = true;
    text('request-feedback', display.t('requestSent'));
  }
});
requestText.addEventListener('input', () => {
  if (!requestNotice) return;
  requestNotice = false;
  text('request-feedback', '');
});

for (const format of ['snapshot', 'replay'] as const) {
  button(format).addEventListener('click', () => {
    fileNotice = null;
    const download = controller.exportFile(format);
    if (!download) return;
    const url = URL.createObjectURL(new Blob([download.text], { type: 'application/json' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = download.filename;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    fileNotice = 'downloaded';
    text('file-status', display.t(fileNotice));
  });
}
button('import').addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', async () => {
  const file = fileInput.files?.[0];
  fileInput.value = '';
  if (!file) return;
  fileNotice = null;
  requestNotice = false;
  if (await controller.importFile(file)) {
    fileNotice = 'imported';
    text('file-status', display.t(fileNotice));
  }
});

for (const control of document.querySelectorAll<HTMLButtonElement>('[data-language]')) {
  control.addEventListener('click', () => {
    language = control.dataset.language as Language;
    try { localStorage.setItem('ite-language', language); } catch { /* Storage may be unavailable. */ }
    applyLanguage();
  });
}

function openHelp(): void {
  if (helpDialog.open) return;
  controller.pause();
  helpDialog.showModal();
}
button('help').addEventListener('click', openHelp);
button('help-close').addEventListener('click', () => helpDialog.close());

document.addEventListener('keydown', event => {
  if (event.defaultPrevented || event.repeat || event.isComposing || event.ctrlKey || event.metaKey || event.altKey || helpDialog.open) return;
  if (event.shiftKey && event.key !== '?') return;
  const target = event.target;
  if (target instanceof Element && target.closest('input, textarea, select, button, a, summary, [contenteditable], [role="button"], [tabindex]:not([tabindex="-1"])')) return;
  if (event.key === '?') {
    event.preventDefault();
    openHelp();
  } else if (event.code === 'Space') {
    event.preventDefault();
    button('play').click();
  } else if (event.key.toLowerCase() === 'n') {
    event.preventDefault();
    button('next').click();
  }
});

applyLanguage();
