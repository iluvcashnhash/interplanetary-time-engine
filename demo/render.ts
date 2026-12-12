import { DEFAULT_WORLDS, SECOND } from '../src/index.js';
import type { LogEntry, SimulationView, WorldId } from '../src/index.js';
import { translator } from './i18n.js';
import type { Language, TextKey } from './i18n.js';
import { signalProgress } from './telemetry.js';

type World = SimulationView['worlds'][number];
type Signal = SimulationView['messages'][number];

const SIGNAL_ROWS = 24;
const HISTORY_ROWS = 30;

export function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function presentation(language: Language) {
  const t = translator(language);
  const integer = new Intl.NumberFormat(language);
  const percent = new Intl.NumberFormat(language, { style: 'percent', maximumFractionDigits: 1 });
  const separator = integer.formatToParts(0.1).find(part => part.type === 'decimal')!.value;

  function seconds(us: bigint): string {
    const positive = us < 0n ? -us : us;
    const fraction = String(positive % SECOND).padStart(6, '0').replace(/0+$/, '');
    return (us < 0n ? '−' : '') + integer.format(positive / SECOND) + (fraction ? separator + fraction : '');
  }

  return {
    t,
    integer: (n: number | bigint) => integer.format(n),
    phase: (n: number) => percent.format(n),
    seconds,
    duration: (us: bigint) => `${seconds(us)} ${t('secondsUnit')}`,
    worldName: ({ profile }: World) => profile.name === DEFAULT_WORLDS[profile.id].name
      ? t(profile.id) : profile.name,
  };
}

type Presentation = ReturnType<typeof presentation>;

function badge(text: string, tone: 'good' | 'warm' | 'quiet') {
  return element('span', `badge ${tone}`, text);
}

function metric(label: string, value: string) {
  const row = element('div', 'metric');
  row.append(element('dt', 'muted', label), element('dd', undefined, value));
  return row;
}

function cycle(label: string, extra: string, phase: number, p: Presentation) {
  const row = element('div', 'cycle');
  const caption = element('div', 'metric');
  caption.append(element('span', 'muted', label), element('span', undefined, extra));
  const meter = element('meter');
  meter.min = 0;
  meter.max = 1;
  meter.value = phase;
  meter.setAttribute('aria-label', label);
  meter.setAttribute('aria-valuetext', p.phase(phase));
  row.append(caption, meter);
  return row;
}

function worldCard(world: World, report: World['knowledge'][number] | undefined, p: Presentation) {
  const { profile, local, agents } = world;
  const { t } = p;
  const card = element('article', `panel world ${profile.id}`);
  card.dataset.world = profile.id;
  const title = element('div', 'world-heading');
  const portrait = element('div', 'planet');
  portrait.setAttribute('aria-hidden', 'true');
  const intro = element('div');
  intro.append(element('h3', undefined, p.worldName(world)), element('p', 'muted', t(profile.clockMode)));
  title.append(portrait, intro);
  title.append(element('span', 'world-code', ({ earth: '01', moon: '02', mars: '03' })[profile.id]));
  const clock = element('div', 'clock');
  clock.append(
    element('p', 'clock-time', [local.hour, local.minute, local.second].map(n => String(n).padStart(2, '0')).join(':')),
    element('span', 'clock-day', `${t(profile.id === 'mars' ? 'solIndex' : 'dayIndex')} ${p.integer(local.dayIndex)}`),
  );
  clock.title = t('ownClock');
  const dayCycle = cycle(t('localDay'), p.phase(local.dayFraction), local.dayFraction, p);
  dayCycle.classList.add('day-cycle');
  const ticks = element('div', 'day-labels');
  ticks.setAttribute('aria-hidden', 'true');
  for (const label of ['00:00', '06:00', '12:00', '18:00', '24:00']) ticks.append(element('span', undefined, label));
  dayCycle.append(ticks);
  card.append(title, clock, dayCycle, cycle(
    t('season'),
    `${p.integer(local.seasonYear)} · ${p.phase(local.seasonFraction)}`,
    local.seasonFraction,
    p,
  ));
  if (profile.id === 'moon') {
    card.append(cycle(t('solar'), p.phase(local.solarPhase), local.solarPhase, p));
    if (profile.solarDayLengthUs === DEFAULT_WORLDS.moon.solarDayLengthUs) {
      card.append(element('p', 'muted lunar-cycle', t('lunarCycleLength')));
    }
  }

  const duty = element('div', 'crew');
  const facts = world.facts ?? report?.facts;
  duty.dataset.facts = world.facts ? 'current' : report ? 'report' : 'unknown';
  if (!facts) {
    duty.append(badge(t('unknown'), 'quiet'), element('p', 'muted', t('noReport')));
  } else {
    duty.append(badge(t(facts.onDuty ? 'onDuty' : 'offDuty'), facts.onDuty ? 'good' : 'quiet'));
    if (report) {
      duty.append(element('p', 'muted', t('latestReport')));
    } else {
      const roles = element('ul', 'roles');
      for (const { role, onDuty } of agents) {
        const roleLabel = t(role);
        const item = element('li', onDuty ? 'on-duty' : undefined, roleLabel);
        item.title = `${roleLabel} · ${t(onDuty ? 'onDuty' : 'offDuty')}`;
        roles.append(item);
      }
      duty.append(roles);
    }
    const summary = element('dl', 'facts');
    summary.append(metric(t('requestsCompleted'), p.integer(facts.completedRequests)));
    if (report) summary.append(
      metric(t('reportAge'), p.duration(report.ageUs)),
      metric(t('reportObserved'), p.duration(report.observedAtUs)),
      metric(t('reportReceived'), p.duration(report.receivedAtUs)),
    );
    duty.append(summary);
  }
  card.append(duty);
  return card;
}

function signalRow(signal: Signal, view: SimulationView, p: Presentation, name: (id: WorldId) => string) {
  const { t } = p;
  const item = element('li', 'entry');
  item.dataset.signalStatus = signal.status;
  const header = element('div', 'entry-heading');
  const route = element('strong', undefined, `${name(signal.from)} → ${name(signal.to)}`);
  const active = ['inflight', 'processing'].includes(signal.status);
  const warm = ['queued', 'waiting', 'sent'].includes(signal.status);
  const replyReceived = signal.status === 'answered' && view.perspective === signal.from;
  header.append(route, badge(t(replyReceived ? 'replyReceived' : signal.status), active ? 'good' : warm ? 'warm' : 'quiet'));
  const kind = t(signal.kind === 'request' ? 'signalRequest' : signal.kind);
  const details = element('p', 'muted', `#${p.integer(signal.id)} · ${kind}`);
  if (signal.replyId !== null) details.append(` · → #${p.integer(signal.replyId)}`);
  if (signal.status === 'inflight' && signal.arrivalUs !== null) {
    details.append(` · ${t('eta')} ${p.duration(signal.arrivalUs - view.nowUs)}`);
  }
  const content = signal.kind === 'status' ? t(signal.facts.onDuty ? 'onDuty' : 'offDuty')
    : signal.kind === 'response' ? t('logAnswered') : signal.text;
  item.append(header, details, element('p', 'signal-text', content));
  const progress = signalProgress(signal, view.nowUs);
  if (progress !== null) {
    const meter = element('progress', 'signal-progress');
    meter.max = 1;
    meter.value = progress;
    meter.setAttribute('aria-label', t('signalProgress'));
    meter.setAttribute('aria-valuetext', p.phase(progress));
    item.append(meter);
  }
  return item;
}

const logLabels: Record<LogEntry['event'], TextKey> = {
  'shift-start': 'shift-start',
  'shift-end': 'shift-end',
  'status-dropped': 'status-dropped',
  received: 'received',
  queued: 'logQueued',
  sent: 'logSent',
  answered: 'logAnswered',
};

function logRow(entry: LogEntry, p: Presentation, name: (id: WorldId) => string) {
  const item = element('li', 'entry log-entry');
  const time = element('span', 'log-time muted', p.duration(entry.timeUs));
  const description = element('span');
  description.append(element('strong', undefined, name(entry.world)), ` · ${p.t(logLabels[entry.event])}`);
  if (entry.messageId !== null) description.append(` · #${p.integer(entry.messageId)}`);
  item.append(time, description);
  return item;
}

function renderRows(id: string, rows: HTMLElement[], empty: string, hint?: string) {
  const list = byId(id);
  const scrollTop = list.scrollTop;
  if (rows.length) list.replaceChildren(...rows);
  else {
    const message = element('li', 'empty muted');
    message.append(element('strong', undefined, empty));
    if (hint) message.append(element('p', undefined, hint));
    list.replaceChildren(message);
  }
  list.scrollTop = scrollTop;
}

export function renderDashboard(view: SimulationView, p: Presentation): void {
  const { t } = p;
  const name = (id: WorldId) => {
    const world = view.worlds.find(world => world.profile.id === id);
    return world ? p.worldName(world) : t(id);
  };
  const ownReports = view.worlds.find(world => world.profile.id === view.perspective)?.knowledge ?? [];
  byId('worlds').replaceChildren(...view.worlds.map(
    world => worldCard(world, ownReports.find(report => report.from === world.profile.id), p),
  ));

  const links = view.links.map(link => {
    const row = element('li');
    const route = element('span', 'link-route', `${name(link.from)} ↔ ${name(link.to)}`);
    row.append(
      route,
      element('span', 'link-delay', p.duration(link.delayUs)),
      badge(t(link.available ? 'available' : 'unavailable'), link.available ? 'good' : 'warm'),
    );
    return row;
  });
  renderRows('links', links, t('noLinks'));
  byId('mode-note').textContent = t(view.mode === 'fixed' ? 'fixedNote' : 'orbitalNote');

  const activeSignals: Signal[] = [];
  const otherSignals: Signal[] = [];
  let unconfirmed = 0;
  for (const signal of view.messages) {
    switch (signal.status) {
      case 'queued':
      case 'inflight':
      case 'waiting':
      case 'processing':
        activeSignals.push(signal);
        break;
      default:
        if (signal.status === 'sent') unconfirmed++;
        otherSignals.push(signal);
    }
  }
  const shownSignals = activeSignals.slice(-SIGNAL_ROWS).reverse();
  shownSignals.push(...otherSignals.slice(Math.max(0, otherSignals.length - (SIGNAL_ROWS - shownSignals.length))).reverse());
  const signalSummary = [`${p.integer(activeSignals.length)} ${t('active')}`];
  if (unconfirmed > 0) signalSummary.push(`${p.integer(unconfirmed)} ${t('unconfirmed')}`);
  if (view.messages.length > shownSignals.length) {
    signalSummary.push(`${p.integer(shownSignals.length)}/${p.integer(view.messages.length)} ${t('shown')}`);
  }
  byId('signal-count').textContent = signalSummary.join(' · ');
  renderRows('signals', shownSignals.map(signal => signalRow(signal, view, p, name)), t('noSignals'), t('emptySignalsHint'));

  const recent = view.logs.slice(-HISTORY_ROWS).reverse();
  const logTotal = view.counters?.logs ?? view.logs.length;
  byId('log-count').textContent = `${p.integer(recent.length)}/${p.integer(logTotal)} ${t('shown')}`;
  renderRows('history', recent.map(entry => logRow(entry, p, name)), t('noHistory'), t('emptyHistoryHint'));
}
