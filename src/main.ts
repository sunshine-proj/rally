/**
 * Entry point: wires settings, UI and Game together and registers the
 * service worker. Keep this file thin — logic lives in game/ and ui/.
 */
import './ui/styles.css';
import { loadSettings, saveSettings } from './core/storage';
import { Game } from './game/Game';
import { MAPS } from './game/maps';
import { UI } from './ui/UI';
import { registerServiceWorker } from './pwa/registerSW';

function hasWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

function boot(): void {
  const root = document.getElementById('ui')!;
  if (!hasWebGL()) {
    root.innerHTML = '<div style="position:fixed;inset:0;display:grid;place-items:center;padding:24px;text-align:center;pointer-events:auto">Driftline Rally needs WebGL. Please enable hardware acceleration or try another browser.</div>';
    return;
  }
  const settings = loadSettings();
  const ui = new UI(root, settings);
  const canvas = document.getElementById('scene') as HTMLCanvasElement;
  const game = new Game(canvas, ui, settings);
  game.input.touch = ui.touchInput;
  ui.onTouchPause = () => game.input.push('pause');

  const persist = () => saveSettings({ ...game.settings, lastMap: ui.selectedMapId });

  ui.actions = {
    selectMap: (id) => {
      void game.loadMap(id);
      persist();
    },
    start: () => {
      if (game.currentState !== 'menu') return;
      game.startRace();
    },
    resume: () => game.pause(false),
    restart: () => {
      ui.closeModal();
      game.startRace();
    },
    quit: () => game.toMenu(),
    applySettings: (s) => {
      game.updateSettings({ ...s });
      ui.settings = game.settings;
      persist();
    },
    resetRecords: () => {
      for (const m of MAPS) {
        localStorage.removeItem(`driftline.v1.best.${m.id}`);
        localStorage.removeItem(`driftline.v1.ghost.${m.id}`);
      }
    },
    uiSound: () => {
      game.audio.unlock();
      game.audio.tick();
    },
  };

  // Browsers require a gesture before audio can start.
  const unlock = () => {
    game.audio.unlock();
    if (game.settings.music && game.currentState === 'menu') game.audio.setMusic(true);
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('keydown', unlock);
  };
  window.addEventListener('pointerdown', unlock);
  window.addEventListener('keydown', unlock);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) game.pause(true);
  });

  void game.loadMap(ui.selectedMapId);
  window.addEventListener('beforeunload', persist);

  // Debug handle for agents / devtools (see docs/AGENT_TESTING.md).
  (window as unknown as { __driftline: unknown }).__driftline = { game, ui };
}

boot();
registerServiceWorker((msg) => console.info(msg));
