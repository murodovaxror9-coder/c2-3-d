import './styles.css';
import { AudioEngine } from './game/Audio.js';
import { HUD } from './game/HUD.js';
import { Game } from './game/Game.js';
import { Menu } from './ui/Menu.js';
import { Settings } from './ui/Settings.js';

const loading = document.getElementById('loading');
loading.classList.remove('hidden');

// Let the loading screen paint before the (synchronous) world build.
requestAnimationFrame(() => setTimeout(boot, 30));

function boot() {
  const audio = new AudioEngine();
  const hud = new HUD();
  let menu = null;

  const game = new Game(document.getElementById('game-container'), {
    audio,
    hud,
    onPause: () => menu.showPause(),
    onResume: () => menu.hideAll(),
    onLockFailed: () => menu.showClickToPlay(),
    onMatchEnd: (result) => menu.showEnd(result),
  });

  const settings = new Settings((values) => game.applySettings(values));
  game.applySettings(settings.values);

  menu = new Menu({
    audio,
    onStart: (config) => {
      audio.unlock();
      game.startMatch(config);
      game.requestLock();
    },
    onResume: () => game.requestLock(),
    onRestart: () => {
      game.restart();
      game.requestLock();
    },
    onQuit: () => game.quit(),
    onSettingsReset: () => settings.reset(),
  });

  document.getElementById('click-to-play').addEventListener('click', () => game.requestLock());

  // Pressing ESC in the pause menu resumes (where the browser allows re-locking).
  document.addEventListener('keydown', (e) => {
    const pauseOpen = !document.getElementById('pause-menu').classList.contains('hidden');
    if (e.code === 'Escape' && pauseOpen && performance.now() - (menu.pausedAt || 0) > 400) {
      menu.hideAll();
      game.requestLock();
    }
  });

  // Guard against accidentally closing the tab mid-match (e.g. Ctrl+W while crouch-walking).
  window.addEventListener('beforeunload', (e) => {
    if (game.running && !game.ended) {
      e.preventDefault();
      e.returnValue = '';
    }
  });

  window.__game = game; // handy for debugging from the console
  menu.showMain();
  loading.classList.add('hidden');
}
