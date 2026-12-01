import './styles.css';
import { AudioEngine } from './game/Audio.js';
import { HUD } from './game/HUD.js';
import { Game } from './game/Game.js';
import { Menu } from './ui/Menu.js';
import { Settings } from './ui/Settings.js';
import { TouchControls, detectTouch } from './ui/TouchControls.js';

const loading = document.getElementById('loading');
loading.classList.remove('hidden');

// Let the loading screen paint before the (synchronous) world build.
requestAnimationFrame(() => setTimeout(boot, 30));

function boot() {
  const audio = new AudioEngine();
  const hud = new HUD();
  const touch = detectTouch();
  document.body.classList.toggle('touch', touch);
  let menu = null;
  let touchControls = null;

  const game = new Game(document.getElementById('game-container'), {
    audio,
    hud,
    onPause: () => { touchControls?.hide(); menu.showPause(); },
    onResume: () => { menu.hideAll(); touchControls?.show(); },
    onLockFailed: () => menu.showClickToPlay(),
    onMatchEnd: (result) => { touchControls?.hide(); menu.showEnd(result); },
  });

  if (touch) {
    game.input.touchMode = true;
    touchControls = new TouchControls(game.input, { onPause: () => game.pause() });
  }

  const settings = new Settings((values) => {
    game.applySettings(values);
    touchControls?.setSensitivity(values.touchSensitivity);
  }, { touch });
  game.applySettings(settings.values);
  touchControls?.setSensitivity(settings.values.touchSensitivity);

  /** Phones: go fullscreen + landscape when a match starts (where the browser allows it). */
  const enterMobileFullscreen = () => {
    if (!touch) return;
    const el = document.documentElement;
    if (!document.fullscreenElement && el.requestFullscreen) {
      el.requestFullscreen({ navigationUI: 'hide' })
        .then(() => screen.orientation?.lock?.('landscape'))
        .catch(() => {});
    }
  };

  menu = new Menu({
    audio,
    onStart: (config) => {
      audio.unlock();
      enterMobileFullscreen();
      game.startMatch(config);
      game.requestLock();
    },
    onResume: () => game.requestLock(),
    onRestart: () => {
      game.restart();
      game.requestLock();
    },
    onQuit: () => { touchControls?.hide(); game.quit(); },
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

  // Switching apps / tabs pauses the match (mainly for phones, where there is no ESC key).
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && game.running && !game.ended && !game.paused) game.pause();
  });

  // Guard against accidentally closing the tab mid-match (e.g. Ctrl+W while crouch-walking).
  window.addEventListener('beforeunload', (e) => {
    if (game.running && !game.ended) {
      e.preventDefault();
      e.returnValue = '';
    }
  });

  window.__game = game; // handy for debugging from the console
  window.__dunefireBack = () => menu.handleBack(game); // used by the Android app's back button
  menu.showMain();
  loading.classList.add('hidden');
}
