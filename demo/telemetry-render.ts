import { DEFAULT_WORLDS } from '../src/index.js';
import type { SimulationView, WorldId } from '../src/index.js';
import type { Language } from './i18n.js';
import { networkSummary, signalProgress } from './telemetry.js';

type Point = { x: number; y: number };
type Curve = { from: WorldId; start: Point; control: Point; end: Point };

const SVG_NS = 'http://www.w3.org/2000/svg';
const SIGNAL_MARKERS = 24;
const positions: Record<WorldId, Point> = {
  earth: { x: 135, y: 175 },
  moon: { x: 325, y: 70 },
  mars: { x: 665, y: 190 },
};

const labels = {
  en: {
    earth: 'Earth', moon: 'Moon', mars: 'Mars',
    observer: 'System observer',
    current: 'Current state', report: 'Report received', unknown: 'Unknown',
    observerNote: 'All settlement states and signals are visible. Select a world to see what it knows.',
    localNote: 'Local clocks are calculated for every settlement. Remote state is known only through received reports.',
  },
  ru: {
    earth: 'Земля', moon: 'Луна', mars: 'Марс',
    observer: 'Общий наблюдатель',
    current: 'Текущее состояние', report: 'Отчёт получен', unknown: 'Неизвестно',
    observerNote: 'Видны состояния всех поселений и все сигналы. Выберите мир, чтобы увидеть доступные ему сведения.',
    localNote: 'Местные часы рассчитываются для каждого поселения. Состояние других миров известно только из полученных отчётов.',
  },
};

function routeKey(from: WorldId, to: WorldId): string {
  return from < to ? `${from}:${to}` : `${to}:${from}`;
}

function curveFor(from: WorldId, to: WorldId): Curve {
  const start = positions[from];
  const end = positions[to];
  return {
    from, start, end,
    control: { x: (start.x + end.x) / 2, y: Math.min(start.y, end.y) - 40 },
  };
}

function pointOnCurve({ start, control, end }: Curve, progress: number): Point {
  const remaining = 1 - progress;
  return {
    x: remaining ** 2 * start.x + 2 * remaining * progress * control.x + progress ** 2 * end.x,
    y: remaining ** 2 * start.y + 2 * remaining * progress * control.y + progress ** 2 * end.y,
  };
}

function setText(id: string, value: string): void {
  const node = document.getElementById(id);
  if (node) node.textContent = value;
}

/** Render only facts and timing already admitted by the selected projection. */
export function renderTelemetry(view: SimulationView, language: Language): void {
  const text = labels[language];
  const integer = new Intl.NumberFormat(language);
  const summary = networkSummary(view);
  const worlds = new Map(view.worlds.map(world => [world.profile.id, world]));
  const name = (world: SimulationView['worlds'][number]) =>
    world.profile.name === DEFAULT_WORLDS[world.profile.id].name
      ? text[world.profile.id] : world.profile.name;
  const selected = view.perspective === 'observer' ? undefined : worlds.get(view.perspective);
  const reports = selected?.knowledge ?? [];

  setText('visible-pending', integer.format(summary.pendingSignals));
  setText('visible-links', `${integer.format(summary.connectedLinks)} / ${integer.format(summary.visibleLinks)}`);
  setText('observer-label', selected ? name(selected) : text.observer);
  setText('perspective-note', view.perspective === 'observer' ? text.observerNote : text.localNote);
  document.getElementById('observer-view')?.setAttribute('aria-pressed', String(view.perspective === 'observer'));

  // Keep the static buttons intact so updates preserve focus and event handlers.
  for (const button of document.querySelectorAll<HTMLButtonElement>('button[data-view-world]')) {
    const id = button.dataset.viewWorld as WorldId;
    const world = worlds.get(id);
    button.hidden = !world;
    button.setAttribute('aria-pressed', String(Boolean(world) && view.perspective === id));
    if (!world) continue;
    const knowledge = world.facts ? 'current' : reports.some(report => report.from === id) ? 'report' : 'unknown';
    button.dataset.knowledge = knowledge;
    button.title = name(world);
    const title = button.querySelector('.network-name');
    const status = button.querySelector('.network-knowledge');
    if (title) title.textContent = name(world);
    if (status) status.textContent = text[knowledge];
  }

  const curves = new Map<string, Curve>();
  const paths: SVGPathElement[] = [];
  for (const link of view.links) {
    if (!worlds.has(link.from) || !worlds.has(link.to)) continue;
    const key = routeKey(link.from, link.to);
    const curve = curveFor(link.from, link.to);
    curves.set(key, curve);
    const { start, control, end } = curve;
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', `M ${start.x} ${start.y} Q ${control.x} ${control.y} ${end.x} ${end.y}`);
    path.setAttribute('class', `network-route${link.available ? '' : ' is-down'}`);
    path.setAttribute('vector-effect', 'non-scaling-stroke');
    path.dataset.route = key;
    paths.push(path);
  }
  document.getElementById('network-routes')?.replaceChildren(...paths);

  const markers: SVGCircleElement[] = [];
  let shown = 0;
  for (let index = view.messages.length - 1; index >= 0 && shown < SIGNAL_MARKERS; index--) {
    const signal = view.messages[index]!;
    const progress = signalProgress(signal, view.nowUs);
    if (progress === null) continue;
    const key = routeKey(signal.from, signal.to);
    const curve = curves.get(key);
    if (!curve) continue;
    const point = pointOnCurve(curve, signal.from === curve.from ? progress : 1 - progress);
    for (const [className, radius] of [['signal-halo', 8], ['signal-dot', 3.5]] as const) {
      const marker = document.createElementNS(SVG_NS, 'circle');
      marker.setAttribute('class', className);
      marker.setAttribute('cx', String(point.x));
      marker.setAttribute('cy', String(point.y));
      marker.setAttribute('r', String(radius));
      if (className === 'signal-dot') {
        marker.dataset.signalId = String(signal.id);
        marker.dataset.route = key;
      }
      markers.push(marker);
    }
    shown++;
  }
  document.getElementById('network-signals')?.replaceChildren(...markers);
}
