/**
 * DOM UI: loading screen, main menu with live 3D preview behind it, HUD,
 * pause/settings/controls/results modals and toasts. Implements GameUI so
 * the game never touches the DOM directly.
 */
import { formatDelta, formatTime } from '../core/math';
import { DEFAULT_SETTINGS, loadBest, type Settings } from '../core/storage';
import type { FinishResult, GameState, GameUI, HudData } from '../game/Game';
import { MAPS } from '../game/maps';
import type { MapDef } from '../game/maps/types';
import { buildPacenotes } from '../game/track/Pacenotes';
import { TrackPath } from '../game/track/TrackPath';
import { ICONS } from './icons';

export interface UIActions {
  selectMap(id: string): void;
  start(): void;
  resume(): void;
  restart(): void;
  quit(): void;
  applySettings(s: Settings): void;
  resetRecords(): void;
  uiSound(): void;
}

interface MapMeta {
  map: MapDef;
  svgPath: string;
  lengthKm: number;
  corners: number;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', html = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html) e.innerHTML = html;
  return e;
};

const SURFACE_LABEL: Record<string, string> = { tarmac: 'Tarmac', gravel: 'Gravel', snow: 'Snow & Ice', dirt: 'Red Dirt', asphalt: 'Asphalt' };

/** SVG path of a track outline normalised to a 100×100 box. */
function trackSvgPath(t: TrackPath): string {
  const b = t.bounds;
  const s = 84 / Math.max(b.maxX - b.minX, b.maxZ - b.minZ);
  const ox = 50 - ((b.minX + b.maxX) / 2) * s;
  const oz = 50 - ((b.minZ + b.maxZ) / 2) * s;
  let d = '';
  for (let i = 0; i < t.n; i += 4) d += `${i ? 'L' : 'M'}${(t.xs[i] * s + ox).toFixed(1)} ${(t.zs[i] * s + oz).toFixed(1)}`;
  return d + 'Z';
}

/** Curved arrow glyph for a pacenote: sharper bend = lower severity. */
function noteArrow(dir: 'left' | 'right', severity: number): string {
  const angle = [180, 140, 115, 90, 65, 45, 25][Math.max(0, Math.min(6, severity))] * (Math.PI / 180);
  const sign = dir === 'right' ? 1 : -1;
  let x = 24 - sign * (severity === 0 ? 7 : 4);
  let y = 44;
  let h = -Math.PI / 2;
  const pts: string[] = [`M${x.toFixed(1)} ${y.toFixed(1)}`];
  y -= 12;
  pts.push(`L${x.toFixed(1)} ${y.toFixed(1)}`);
  const steps = 16;
  const len = severity === 0 ? 30 : 24;
  for (let i = 0; i < steps; i++) {
    h += (sign * angle) / steps;
    x += Math.cos(h) * (len / steps);
    y += Math.sin(h) * (len / steps);
    pts.push(`L${x.toFixed(1)} ${y.toFixed(1)}`);
  }
  const ah = 7;
  const a1 = `${(x - Math.cos(h - 0.5) * ah).toFixed(1)} ${(y - Math.sin(h - 0.5) * ah).toFixed(1)}`;
  const a2 = `${(x - Math.cos(h + 0.5) * ah).toFixed(1)} ${(y - Math.sin(h + 0.5) * ah).toFixed(1)}`;
  return `<svg viewBox="0 0 48 48" fill="none" stroke="url(#ng)" stroke-width="5" stroke-linecap="round" stroke-linejoin="round">
    <defs><linearGradient id="ng" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="var(--a1)"/><stop offset="1" stop-color="var(--a2)"/></linearGradient></defs>
    <path d="${pts.join('')}"/><path d="M${a1} L${x.toFixed(1)} ${y.toFixed(1)} L${a2}"/></svg>`;
}

export class UI implements GameUI {
  actions!: UIActions;
  settings: Settings;
  private root: HTMLElement;
  private metas: MapMeta[];
  private selected = 0;
  private loadingEl: HTMLElement;
  private menuEl: HTMLElement;
  private hudEl: HTMLElement;
  private countdownEl: HTMLElement;
  private toastsEl: HTMLElement;
  private touchEl: HTMLElement | null = null;
  private modalEl: HTMLElement | null = null;
  private state: GameState = 'loading';
  private installEvt: (Event & { prompt: () => Promise<void> }) | null = null;
  // HUD refs
  private h!: {
    lap: HTMLElement; time: HTMLElement; total: HTMLElement; delta: HTMLElement; sectors: HTMLElement[];
    note: HTMLElement; noteArrow: HTMLElement; noteText: HTMLElement; noteDist: HTMLElement; noteBar: HTMLElement;
    speed: HTMLElement; unit: HTMLElement; gear: HTMLElement; rpm: SVGCircleElement;
    progress: HTMLElement; progBest: HTMLElement; wrong: HTMLElement; offroad: HTMLElement;
    mini: HTMLCanvasElement;
  };
  private miniPath: Path2D | null = null;
  private miniStart = { x: 0, z: 0, heading: 0 };
  private lastNoteKey = '';
  private hudTick = 0;

  constructor(root: HTMLElement, settings: Settings) {
    this.root = root;
    this.settings = settings;
    this.metas = MAPS.map((map) => {
      const t = TrackPath.generate(map.track, map.seed);
      return { map, svgPath: trackSvgPath(t), lengthKm: t.length / 1000, corners: buildPacenotes(t).length };
    });
    this.selected = Math.max(0, MAPS.findIndex((m) => m.id === settings.lastMap));

    this.loadingEl = el('div', '', `<div class="box"><div class="logo"><span class="grad-text">DRIFTLINE</span> RALLY</div><div class="bar"><i></i></div><div class="eyebrow" id="load-label">Loading</div></div>`);
    this.loadingEl.id = 'loading';
    this.menuEl = this.buildMenu();
    this.hudEl = this.buildHud();
    this.countdownEl = el('div');
    this.countdownEl.id = 'countdown';
    this.toastsEl = el('div');
    this.toastsEl.id = 'toasts';
    root.append(this.menuEl, this.hudEl, this.countdownEl, this.toastsEl, this.loadingEl);
    this.menuEl.classList.add('hidden');
    this.hudEl.classList.add('hidden');
    this.applyAccent(MAPS[this.selected]);
    this.renderStageInfo();

    window.addEventListener('keydown', (e) => this.onKey(e));
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      this.installEvt = e as Event & { prompt: () => Promise<void> };
      this.menuEl.querySelector('#btn-install')?.classList.remove('hidden');
    });
    if (matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window) this.enableTouch();
  }

  get selectedMapId(): string {
    return MAPS[this.selected].id;
  }

  // ------------------------------------------------------------- menu

  private buildMenu(): HTMLElement {
    const m = el('div', 'interactive');
    m.id = 'menu';
    m.innerHTML = `
      <div class="topbar">
        <div class="brand"><div class="mark">${ICONS.logo}</div><div class="name">DRIFTLINE<small>RALLY · ${__APP_VERSION__}</small></div></div>
        <div class="top-actions">
          <button class="icon-btn hidden" id="btn-install" title="Install app" aria-label="Install app">${ICONS.install}</button>
          <button class="icon-btn" id="btn-controls" title="Controls" aria-label="Controls">${ICONS.gamepad}</button>
          <button class="icon-btn" id="btn-full" title="Fullscreen" aria-label="Fullscreen">${ICONS.fullscreen}</button>
          <button class="icon-btn" id="btn-settings" title="Settings" aria-label="Settings">${ICONS.settings}</button>
        </div>
      </div>
      <div class="stage-info" id="stage-info"></div>
      <div class="menu-bottom">
        <div class="cards" id="cards" role="listbox" aria-label="Stages"></div>
        <div class="start-wrap">
          <button class="btn primary" id="btn-start">Start stage <span class="key">ENTER</span></button>
          <div class="hint">← → choose stage · C camera · Esc pause</div>
        </div>
      </div>`;
    const cards = m.querySelector('#cards')!;
    this.metas.forEach((meta, i) => {
      const c = el('button', 'card');
      c.setAttribute('role', 'option');
      c.style.setProperty('--c1', meta.map.accent[0]);
      c.style.setProperty('--c2', meta.map.accent[1]);
      c.innerHTML = `<span class="idx">0${i + 1}</span>
        <svg viewBox="0 0 100 100"><defs><linearGradient id="cg${i}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${meta.map.accent[0]}"/><stop offset="1" stop-color="${meta.map.accent[1]}"/></linearGradient></defs>
        <path d="${meta.svgPath}" fill="none" stroke="url(#cg${i})" stroke-width="5" stroke-linejoin="round"/></svg>
        <div class="cn"><b>${meta.map.name}</b><span>${SURFACE_LABEL[meta.map.surface.kind]}</span></div>`;
      c.addEventListener('click', () => this.select(i));
      cards.append(c);
    });
    m.querySelector('#btn-start')!.addEventListener('click', () => this.actions.start());
    m.querySelector('#btn-settings')!.addEventListener('click', () => this.openSettings());
    m.querySelector('#btn-controls')!.addEventListener('click', () => this.openControls());
    m.querySelector('#btn-full')!.addEventListener('click', () => this.toggleFullscreen());
    m.querySelector('#btn-install')!.addEventListener('click', async () => {
      if (!this.installEvt) return;
      await this.installEvt.prompt();
      this.installEvt = null;
      m.querySelector('#btn-install')!.classList.add('hidden');
    });
    return m;
  }

  private select(i: number): void {
    const n = this.metas.length;
    this.selected = ((i % n) + n) % n;
    this.actions.uiSound();
    this.applyAccent(MAPS[this.selected]);
    this.renderStageInfo();
    this.actions.selectMap(MAPS[this.selected].id);
  }

  private applyAccent(map: MapDef): void {
    document.documentElement.style.setProperty('--a1', map.accent[0]);
    document.documentElement.style.setProperty('--a2', map.accent[1]);
  }

  private renderStageInfo(): void {
    const meta = this.metas[this.selected];
    const map = meta.map;
    const best = loadBest(map.id);
    const info = this.menuEl.querySelector('#stage-info')!;
    const diff = Array.from({ length: 5 }, (_, i) => `<i class="${i < map.difficulty ? 'on' : ''}"></i>`).join('');
    info.innerHTML = `
      <span class="eyebrow">${map.region}</span>
      <h1><span class="grad-text">${map.name.split(' ')[0]}</span><br/>${map.name.split(' ').slice(1).join(' ') || '&nbsp;'}</h1>
      <p class="tag">${map.tagline}</p>
      <div class="stats">
        <div class="stat"><span>Surface</span><b>${SURFACE_LABEL[map.surface.kind]}</b></div>
        <div class="stat"><span>Length</span><b class="tnum">${meta.lengthKm.toFixed(2)} km</b></div>
        <div class="stat"><span>Corners</span><b class="tnum">${meta.corners}</b></div>
        <div class="stat"><span>Laps</span><b class="tnum">${map.laps}</b></div>
        <div class="stat"><span>Difficulty</span><div class="diff">${diff}</div></div>
      </div>
      <div class="records">
        <div>Best lap<b class="tnum">${best ? formatTime(best.lapTime) : '—'}</b></div>
        <div>Best stage<b class="tnum">${best?.stageTime ? formatTime(best.stageTime) : '—'}</b></div>
      </div>`;
    info.classList.remove('stage-info');
    void (info as HTMLElement).offsetWidth; // restart entrance animation
    info.classList.add('stage-info');
    this.menuEl.querySelectorAll('.card').forEach((c, i) => {
      c.classList.toggle('active', i === this.selected);
      c.setAttribute('aria-selected', String(i === this.selected));
      if (i === this.selected) (c as HTMLElement).scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
    });
  }

  private onKey(e: KeyboardEvent): void {
    if (this.modalEl) {
      if (e.code === 'Escape' && this.state !== 'paused' && this.state !== 'finished') this.closeModal();
      return;
    }
    if (this.state !== 'menu') return;
    if (e.code === 'ArrowRight' || e.code === 'KeyD') this.select(this.selected + 1);
    else if (e.code === 'ArrowLeft' || e.code === 'KeyA') this.select(this.selected - 1);
    else if (e.code === 'Enter' || e.code === 'Space') {
      e.preventDefault();
      this.actions.start();
    }
  }

  private async toggleFullscreen(): Promise<void> {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
        await (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('landscape').catch(() => {});
      } else await document.exitFullscreen();
    } catch {
      /* not supported (iOS Safari) */
    }
  }

  // ------------------------------------------------------------- HUD

  private buildHud(): HTMLElement {
    const hud = el('div');
    hud.id = 'hud';
    hud.innerHTML = `
      <div class="note glass hidden" id="h-note"><div class="arrow" id="h-arrow"></div><div class="txt"><b id="h-note-t"></b><span id="h-note-d"></span><div class="dist"><i id="h-note-bar"></i></div></div></div>
      <div class="timer glass">
        <div class="lap">LAP <b id="h-lap">1/2</b></div>
        <div class="t tnum" id="h-time">0:00.000</div>
        <div class="sub"><span>STAGE <b class="tnum" id="h-total">0:00.000</b></span></div>
        <div class="delta tnum hidden" id="h-delta"></div>
        <div class="sectors"><i></i><i></i><i></i></div>
      </div>
      <div class="minimap glass"><canvas id="h-mini" width="352" height="352"></canvas></div>
      <div class="progress glass"><div class="best"><span>STAGE PROGRESS</span><span>BEST <b class="tnum" id="h-best">—</b></span></div><div class="bar"><i id="h-prog"></i><em style="left:33.3%"></em><em style="left:66.6%"></em></div></div>
      <div class="speedo">
        <svg viewBox="0 0 230 230">
          <defs><linearGradient id="sg" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="var(--a1)"/><stop offset="1" stop-color="var(--a2)"/></linearGradient></defs>
          <circle cx="115" cy="115" r="104" fill="rgba(10,12,18,0.55)" stroke="rgba(255,255,255,0.08)"/>
          <circle cx="115" cy="115" r="92" fill="none" stroke="rgba(255,255,255,0.1)" stroke-width="10" stroke-dasharray="433.5 578" transform="rotate(135 115 115)" stroke-linecap="round"/>
          <circle cx="115" cy="115" r="92" fill="none" stroke="#fb7185" stroke-width="10" stroke-dasharray="52 578" stroke-dashoffset="-381.5" transform="rotate(135 115 115)" opacity="0.7"/>
          <circle id="h-rpm" cx="115" cy="115" r="92" fill="none" stroke="url(#sg)" stroke-width="10" stroke-dasharray="0 578" transform="rotate(135 115 115)" stroke-linecap="round"/>
        </svg>
        <div class="read"><div><div class="v" id="h-speed">0</div><div class="u" id="h-unit">KM/H</div></div></div>
        <div class="gear tnum" id="h-gear">N</div>
      </div>
      <div class="warn hidden" id="h-wrong">Wrong way</div>
      <div class="offroad chip hidden" id="h-off">Off road</div>`;
    const q = <T extends Element = HTMLElement>(id: string) => hud.querySelector(`#${id}`) as unknown as T;
    this.h = {
      lap: q('h-lap'), time: q('h-time'), total: q('h-total'), delta: q('h-delta'),
      sectors: Array.from(hud.querySelectorAll('.sectors i')) as HTMLElement[],
      note: q('h-note'), noteArrow: q('h-arrow'), noteText: q('h-note-t'), noteDist: q('h-note-d'), noteBar: q('h-note-bar'),
      speed: q('h-speed'), unit: q('h-unit'), gear: q('h-gear'), rpm: q<SVGCircleElement>('h-rpm'),
      progress: q('h-prog'), progBest: q('h-best'), wrong: q('h-wrong'), offroad: q('h-off'),
      mini: q<HTMLCanvasElement>('h-mini'),
    };
    return hud;
  }

  setTrack(track: TrackPath, map: MapDef): void {
    const p = new Path2D();
    for (let i = 0; i <= track.n; i += 2) {
      const k = i % track.n;
      if (i === 0) p.moveTo(track.xs[k], track.zs[k]);
      else p.lineTo(track.xs[k], track.zs[k]);
    }
    p.closePath();
    this.miniPath = p;
    const s = track.pointAt(0);
    this.miniStart = { x: s.x, z: s.z, heading: s.heading };
    this.applyAccent(map);
    const idx = MAPS.findIndex((m) => m.id === map.id);
    if (idx >= 0 && idx !== this.selected) {
      this.selected = idx;
      this.renderStageInfo();
    }
  }

  hud(d: HudData): void {
    const h = this.h;
    h.speed.textContent = String(Math.round(d.speed));
    h.unit.textContent = d.units;
    h.gear.textContent = d.gear < 0 ? 'R' : d.speed < 1 && d.gear === 1 ? 'N' : String(d.gear);
    h.rpm.setAttribute('stroke-dasharray', `${(433.5 * d.rpm01).toFixed(1)} 578`);
    h.time.textContent = formatTime(d.lapTime);
    h.total.textContent = formatTime(d.totalTime);
    h.lap.textContent = `${d.lap}/${d.laps}`;
    h.sectors.forEach((s, i) => {
      s.className = i + 1 < d.sector ? 'done' : i + 1 === d.sector ? 'cur' : '';
    });
    if (d.delta != null && Number.isFinite(d.delta)) {
      h.delta.classList.remove('hidden');
      h.delta.textContent = formatDelta(d.delta);
      h.delta.className = `delta tnum ${d.delta <= 0 ? 'good' : 'bad'}`;
    } else h.delta.classList.add('hidden');
    h.progBest.textContent = d.bestLap ? formatTime(d.bestLap) : '—';
    h.wrong.classList.toggle('hidden', !d.wrongWay);
    h.offroad.classList.toggle('hidden', !d.offroad || d.wrongWay);

    if (d.note) {
      const { note, distance } = d.note;
      const key = `${note.at}`;
      if (key !== this.lastNoteKey) {
        this.lastNoteKey = key;
        h.noteArrow.innerHTML = noteArrow(note.dir, note.severity);
        h.noteText.textContent = note.text;
        h.note.classList.remove('hidden');
      }
      h.noteDist.textContent = distance > 5 ? `${Math.round(distance)} m` : 'NOW';
      h.noteBar.style.width = `${Math.max(0, 100 - (distance / 200) * 100)}%`;
      h.note.classList.toggle('near', distance < 60);
    }

    // Minimap at ~30 fps.
    if (++this.hudTick % 2 === 0) this.drawMinimap(d);
    const prog = (d.lap - 1 + Math.min(1, Math.max(0, d.progress))) / d.laps;
    h.progress.style.width = `${(prog * 100).toFixed(1)}%`;
  }

  private drawMinimap(d: HudData): void {
    const c = this.h.mini;
    const g = c.getContext('2d')!;
    const W = c.width;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, W, W);
    if (!this.miniPath) return;
    const s = (W / 2) / 320; // px per metre (shows ~320 m radius)
    const hd = d.car.heading;
    const a = -s * Math.cos(hd);
    const c2 = s * Math.sin(hd);
    const b = -s * Math.sin(hd);
    const dd = -s * Math.cos(hd);
    const cx = W / 2;
    const cy = W * 0.6;
    g.setTransform(a, b, c2, dd, cx - (a * d.car.x + c2 * d.car.z), cy - (b * d.car.x + dd * d.car.z));
    g.lineJoin = 'round';
    g.strokeStyle = 'rgba(255,255,255,0.14)';
    g.lineWidth = 34;
    g.stroke(this.miniPath);
    const css = getComputedStyle(document.documentElement);
    const grad = g.createLinearGradient(d.car.x - 300, d.car.z - 300, d.car.x + 300, d.car.z + 300);
    grad.addColorStop(0, css.getPropertyValue('--a1').trim() || '#38bdf8');
    grad.addColorStop(1, css.getPropertyValue('--a2').trim() || '#a78bfa');
    g.strokeStyle = grad;
    g.lineWidth = 12;
    g.stroke(this.miniPath);
    // Start line
    g.fillStyle = '#fff';
    g.beginPath();
    g.arc(this.miniStart.x, this.miniStart.z, 9, 0, Math.PI * 2);
    g.fill();
    if (d.ghost) {
      g.fillStyle = 'rgba(255,255,255,0.55)';
      g.beginPath();
      g.arc(d.ghost.x, d.ghost.z, 10, 0, Math.PI * 2);
      g.fill();
    }
    // Player arrow (screen space)
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.translate(cx, cy);
    g.fillStyle = '#fff';
    g.shadowColor = 'rgba(0,0,0,0.6)';
    g.shadowBlur = 8;
    g.beginPath();
    g.moveTo(0, -16);
    g.lineTo(11, 12);
    g.lineTo(0, 6);
    g.lineTo(-11, 12);
    g.closePath();
    g.fill();
    g.shadowBlur = 0;
  }

  countdown(value: string | null): void {
    this.countdownEl.innerHTML = value ? `<span class="${value === 'GO' ? 'go' : ''}">${value}</span>` : '';
  }

  toast(text: string, kind: 'good' | 'bad' | 'info' = 'info'): void {
    const t = el('div', `toast ${kind}`, text);
    this.toastsEl.append(t);
    while (this.toastsEl.children.length > 3) this.toastsEl.firstElementChild?.remove();
    setTimeout(() => t.remove(), 2600);
  }

  setLoading(on: boolean, label = 'Loading'): void {
    const l = this.loadingEl.querySelector('#load-label');
    if (l) l.textContent = label;
    if (on) {
      this.loadingEl.classList.remove('hidden', 'fade');
    } else {
      this.loadingEl.classList.add('fade');
      setTimeout(() => this.loadingEl.classList.add('hidden'), 400);
    }
  }

  stateChanged(state: GameState): void {
    this.state = state;
    const inMenu = state === 'menu';
    this.menuEl.classList.toggle('hidden', !inMenu);
    const racing = state === 'countdown' || state === 'racing' || state === 'paused' || state === 'finished';
    this.hudEl.classList.toggle('hidden', !racing);
    this.touchEl?.classList.toggle('hidden', !(state === 'racing' || state === 'countdown'));
    if (inMenu) {
      this.closeModal();
      this.renderStageInfo();
      this.h.note.classList.add('hidden');
      this.lastNoteKey = '';
    }
  }

  // ------------------------------------------------------------- modals

  private openModal(html: string, cls = ''): HTMLElement {
    this.closeModal();
    const wrap = el('div', 'modal-wrap interactive');
    const m = el('div', `modal ${cls}`, html);
    wrap.append(m);
    wrap.addEventListener('pointerdown', (e) => {
      if (e.target === wrap && this.state === 'menu') this.closeModal();
    });
    this.root.append(wrap);
    this.modalEl = wrap;
    (m.querySelector('button') as HTMLElement | null)?.focus({ preventScroll: true });
    return m;
  }

  closeModal(): void {
    this.modalEl?.remove();
    this.modalEl = null;
  }

  paused(on: boolean): void {
    if (!on) {
      this.closeModal();
      return;
    }
    const m = this.openModal(`
      <span class="eyebrow">${MAPS[this.selected].name}</span>
      <h2>Paused</h2>
      <div class="actions" style="justify-content:stretch;flex-direction:column">
        <button class="btn primary" data-a="resume">Resume</button>
        <button class="btn" data-a="restart">Restart stage</button>
        <button class="btn" data-a="settings">Settings</button>
        <button class="btn" data-a="quit">Quit to menu</button>
      </div>`);
    m.querySelector('[data-a=resume]')!.addEventListener('click', () => this.actions.resume());
    m.querySelector('[data-a=restart]')!.addEventListener('click', () => this.actions.restart());
    m.querySelector('[data-a=settings]')!.addEventListener('click', () => this.openSettings(() => this.paused(true)));
    m.querySelector('[data-a=quit]')!.addEventListener('click', () => this.actions.quit());
  }

  finished(r: FinishResult): void {
    const bestIdx = r.laps.indexOf(Math.min(...r.laps));
    const badges = [r.newBestStage ? 'New stage record' : '', r.newBestLap ? 'New lap record' : ''].filter(Boolean).map((b) => `<span class="chip">${b}</span>`).join('');
    setTimeout(() => {
      const m = this.openModal(`
        <span class="eyebrow">${r.map.region}</span>
        <h2>Stage complete</h2>
        <div class="total tnum grad-text">${formatTime(r.total)}</div>
        <div class="badges">${badges}</div>
        <ul class="laps">${r.laps.map((t, i) => `<li class="${i === bestIdx ? 'best' : ''}"><span>Lap ${i + 1}</span><b class="tnum">${formatTime(t)}</b></li>`).join('')}
          <li><span>Stage record</span><b class="tnum">${r.bestStage ? formatTime(r.bestStage) : '—'}</b></li></ul>
        <div class="actions">
          <button class="btn" data-a="menu">Menu</button>
          <button class="btn" data-a="next">Next stage</button>
          <button class="btn primary" data-a="retry">Retry</button>
        </div>`, 'results');
      m.querySelector('[data-a=retry]')!.addEventListener('click', () => {
        this.closeModal();
        this.actions.restart();
      });
      m.querySelector('[data-a=menu]')!.addEventListener('click', () => this.actions.quit());
      m.querySelector('[data-a=next]')!.addEventListener('click', () => {
        this.actions.quit();
        this.select(this.selected + 1);
      });
    }, 1200);
  }

  openSettings(onClose?: () => void): void {
    const s = { ...this.settings };
    const seg = (key: keyof Settings, opts: [string, string][]) =>
      `<div class="seg" data-k="${key}">${opts.map(([v, l]) => `<button data-v="${v}" class="${String(s[key]) === v ? 'on' : ''}">${l}</button>`).join('')}</div>`;
    const tog = (key: keyof Settings) => `<button class="toggle ${s[key] ? 'on' : ''}" data-t="${key}" role="switch" aria-checked="${!!s[key]}"></button>`;
    const m = this.openModal(`
      <span class="eyebrow">Options</span>
      <h2>Settings</h2>
      <div class="row"><label>Graphics quality</label>${seg('quality', [['low', 'Low'], ['medium', 'Med'], ['high', 'High'], ['ultra', 'Ultra']])}</div>
      <div class="row"><label>Camera</label>${seg('camera', [['chase', 'Chase'], ['far', 'Far'], ['hood', 'Hood']])}</div>
      <div class="row"><label>Units</label>${seg('units', [['kmh', 'km/h'], ['mph', 'mph']])}</div>
      <div class="row"><label>Steering sensitivity <small style="color:var(--muted);font-weight:500">(keys)</small></label><span style="display:flex;align-items:center;gap:10px"><input type="range" min="0.1" max="1" step="0.05" value="${s.steerSensitivity}" id="steer"/><b class="tnum" id="steer-v" style="width:38px;text-align:right">${Math.round(s.steerSensitivity * 100)}%</b></span></div>
      <div class="row"><label>Master volume</label><input type="range" min="0" max="1" step="0.05" value="${s.volume}" id="vol"/></div>
      <div class="row"><label>Menu music</label>${tog('music')}</div>
      <div class="row"><label>Co-driver voice</label>${tog('codriverVoice')}</div>
      <div class="row"><label>Ghost car (best lap)</label>${tog('ghost')}</div>
      <div class="actions">
        <button class="btn" data-a="reset">Reset records</button>
        <button class="btn" data-a="defaults">Defaults</button>
        <button class="btn primary" data-a="done">Done</button>
      </div>`);
    m.querySelectorAll<HTMLElement>('.seg').forEach((sg) => {
      sg.addEventListener('click', (e) => {
        const b = (e.target as HTMLElement).closest('button');
        if (!b) return;
        (s as unknown as Record<string, string>)[sg.dataset.k!] = b.dataset.v!;
        sg.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
        this.actions.uiSound();
      });
    });
    m.querySelectorAll<HTMLElement>('[data-t]').forEach((t) => {
      t.addEventListener('click', () => {
        const k = t.dataset.t as keyof Settings;
        (s as unknown as Record<string, boolean>)[k] = !s[k];
        t.classList.toggle('on', !!s[k]);
        t.setAttribute('aria-checked', String(!!s[k]));
        this.actions.uiSound();
      });
    });
    m.querySelector<HTMLInputElement>('#steer')!.addEventListener('input', (e) => {
      s.steerSensitivity = Number((e.target as HTMLInputElement).value);
      m.querySelector('#steer-v')!.textContent = `${Math.round(s.steerSensitivity * 100)}%`;
    });
    m.querySelector<HTMLInputElement>('#vol')!.addEventListener('input', (e) => {
      s.volume = Number((e.target as HTMLInputElement).value);
    });
    m.querySelector('[data-a=reset]')!.addEventListener('click', () => {
      if (confirm('Delete all best times and ghosts?')) {
        this.actions.resetRecords();
        this.toast('Records cleared', 'info');
        this.renderStageInfo();
      }
    });
    m.querySelector('[data-a=defaults]')!.addEventListener('click', () => {
      this.settings = { ...DEFAULT_SETTINGS, lastMap: this.settings.lastMap };
      this.actions.applySettings(this.settings);
      this.openSettings(onClose);
    });
    m.querySelector('[data-a=done]')!.addEventListener('click', () => {
      this.settings = s;
      this.actions.applySettings(s);
      this.closeModal();
      onClose?.();
    });
  }

  openControls(): void {
    const m = this.openModal(`
      <span class="eyebrow">How to drive</span>
      <h2>Controls</h2>
      <div class="keys">
        <span class="k"><kbd>W</kbd><kbd>↑</kbd></span><span>Throttle</span>
        <span class="k"><kbd>S</kbd><kbd>↓</kbd></span><span>Brake / reverse</span>
        <span class="k"><kbd>A</kbd><kbd>D</kbd></span><span>Steer</span>
        <span class="k"><kbd>Space</kbd></span><span>Handbrake — flick it to rotate into hairpins</span>
        <span class="k"><kbd>R</kbd></span><span>Reset car to the road</span>
        <span class="k"><kbd>C</kbd></span><span>Cycle camera</span>
        <span class="k"><kbd>Esc</kbd><kbd>P</kbd></span><span>Pause</span>
      </div>
      <div class="eyebrow keys-title">Gamepad</div>
      <div class="keys">
        <span class="k"><kbd>LS</kbd></span><span>Steer</span>
        <span class="k"><kbd>RT</kbd><kbd>LT</kbd></span><span>Throttle / brake</span>
        <span class="k"><kbd>A</kbd><kbd>B</kbd></span><span>Handbrake</span>
        <span class="k"><kbd>Y</kbd><kbd>X</kbd></span><span>Reset · camera</span>
      </div>
      <div class="eyebrow keys-title">Tips</div>
      <p style="color:var(--muted);line-height:1.5;margin:0">Follow the co-driver's pacenotes: <b>6</b> is nearly flat-out, <b>1</b> is very slow, hairpins need the handbrake. Loose surfaces reward early braking and a little throttle through the slide.</p>
      <div class="actions"><button class="btn primary" data-a="done">Got it</button></div>`);
    m.querySelector('[data-a=done]')!.addEventListener('click', () => this.closeModal());
  }

  // ------------------------------------------------------------- touch

  private enableTouch(): void {
    document.body.classList.add('touch');
    const t = el('div', 'interactive hidden');
    t.id = 'touch';
    t.innerHTML = `
      <button class="tbtn left" data-c="left" aria-label="Steer left">${ICONS.left}</button>
      <button class="tbtn right" data-c="right" aria-label="Steer right">${ICONS.right}</button>
      <button class="tbtn brake" data-c="brake">BRAKE</button>
      <button class="tbtn hb" data-c="hb">HAND</button>
      <button class="tbtn gas" data-c="gas">GAS</button>
      <button class="tbtn pz" data-c="pause" aria-label="Pause">${ICONS.pause}</button>`;
    this.root.append(t);
    this.touchEl = t;
    const active = new Map<number, string>();
    const apply = () => {
      const set = new Set(active.values());
      const ti = this.touchInput;
      ti.active = true;
      ti.steer = (set.has('right') ? 1 : 0) - (set.has('left') ? 1 : 0);
      ti.throttle = set.has('gas') ? 1 : 0;
      ti.brake = set.has('brake') ? 1 : 0;
      ti.handbrake = set.has('hb');
      t.querySelectorAll<HTMLElement>('.tbtn').forEach((b) => b.classList.toggle('on', set.has(b.dataset.c!)));
    };
    t.addEventListener('pointerdown', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('.tbtn');
      if (!b) return;
      e.preventDefault();
      if (b.dataset.c === 'pause') {
        this.onTouchPause?.();
        return;
      }
      b.setPointerCapture(e.pointerId);
      active.set(e.pointerId, b.dataset.c!);
      apply();
    });
    const up = (e: PointerEvent) => {
      active.delete(e.pointerId);
      apply();
    };
    t.addEventListener('pointerup', up);
    t.addEventListener('pointercancel', up);
  }

  /** Shared with Input (assigned in main.ts). */
  touchInput = { steer: 0, throttle: 0, brake: 0, handbrake: false, active: false };
  onTouchPause: (() => void) | null = null;
}
