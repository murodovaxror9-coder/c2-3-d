import { rowHtml } from '../game/HUD.js';

const $ = (id) => document.getElementById(id);

/**
 * Main menu, mode selection, settings/controls screens, pause menu and the match end screen.
 * All buttons are wired through data-action attributes.
 */
export class Menu {
  constructor({ audio, onStart, onResume, onRestart, onQuit, onSettingsReset }) {
    this.audio = audio;
    this.onStart = onStart;
    this.onResume = onResume;
    this.onRestart = onRestart;
    this.onQuit = onQuit;
    this.onSettingsReset = onSettingsReset;
    this.root = $('menu-root');
    this.bg = this.root.querySelector('.menu-bg');
    this.pauseEl = $('pause-menu');
    this.endEl = $('end-screen');
    this.clickToPlay = $('click-to-play');
    this.mode = 'dm';
    this.returnTo = 'main'; // where BACK goes from settings/controls ('main' | 'pause')

    document.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      if (btn) {
        this.audio.unlock();
        this.audio.ui('click');
        this._action(btn.dataset.action);
      }
      const card = e.target.closest('.mode-card');
      if (card) this._selectMode(card.dataset.mode);
    });
    document.addEventListener('mouseover', (e) => {
      const btn = e.target.closest('.menu-btn, .mode-card');
      if (btn && btn !== this._hovered) {
        this._hovered = btn;
        this.audio.ui('hover');
      }
    });
    // keyboard navigation in menus
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !this.root.classList.contains('hidden') && !this._isScreen('main')) {
        this._action(this._isScreen('exit') ? 'back-main' : 'back');
      }
    });
  }

  /** Android back button (mobile app). Returns false when there's nothing left to close. */
  handleBack(game) {
    if (game.running && !game.ended && !game.paused) { game.pause(); return true; }
    if (!this.pauseEl.classList.contains('hidden')) { this._action('resume'); return true; }
    if (!this.endEl.classList.contains('hidden')) { this._action('end-menu'); return true; }
    if (!this.root.classList.contains('hidden') && !this._isScreen('main')) {
      this._action(this._isScreen('exit') ? 'back-main' : 'back');
      return true;
    }
    return false;
  }

  _isScreen(name) {
    const el = $(`screen-${name}`);
    return el && !el.classList.contains('hidden');
  }

  showScreen(name) {
    this.root.classList.remove('hidden');
    for (const s of this.root.querySelectorAll('.screen')) s.classList.add('hidden');
    $(`screen-${name}`).classList.remove('hidden');
    this.bg.classList.toggle('transparent', this.returnTo === 'pause' || name === 'main');
    const first = $(`screen-${name}`).querySelector('.menu-btn');
    if (first) first.focus({ preventScroll: true });
  }

  hideAll() {
    this.root.classList.add('hidden');
    this.pauseEl.classList.add('hidden');
    this.endEl.classList.add('hidden');
    this.clickToPlay.classList.add('hidden');
  }

  showMain() {
    this.returnTo = 'main';
    this.pauseEl.classList.add('hidden');
    this.endEl.classList.add('hidden');
    this.clickToPlay.classList.add('hidden');
    this.showScreen('main');
  }

  showPause() {
    this.root.classList.add('hidden');
    this.clickToPlay.classList.add('hidden');
    this.pauseEl.classList.remove('hidden');
    this.pausedAt = performance.now();
    this.pauseEl.querySelector('.menu-btn').focus({ preventScroll: true });
  }

  showClickToPlay() {
    this.pauseEl.classList.add('hidden');
    this.clickToPlay.classList.remove('hidden');
  }

  showEnd({ title, sub, rows }) {
    this.pauseEl.classList.add('hidden');
    this.clickToPlay.classList.add('hidden');
    $('end-title').textContent = title;
    $('end-sub').textContent = sub;
    $('end-body').innerHTML = rows.map(rowHtml).join('');
    this.endEl.classList.remove('hidden');
  }

  _selectMode(mode) {
    this.mode = mode;
    for (const c of document.querySelectorAll('.mode-card')) c.classList.toggle('selected', c.dataset.mode === mode);
    $('opt-team-wrap').classList.toggle('hidden', mode !== 'tdm');
  }

  _config(mode) {
    return {
      mode,
      bots: parseInt($('opt-bots').value, 10),
      difficulty: $('opt-diff').value,
      timeLimit: parseInt($('opt-time').value, 10),
      killLimit: parseInt($('opt-kills').value, 10) * (mode === 'tdm' ? 2 : 1),
      playerTeam: parseInt($('opt-team').value, 10),
    };
  }

  _action(a) {
    switch (a) {
      case 'play': this.showScreen('play'); break;
      case 'practice':
        this.hideAll();
        this.onStart({ mode: 'practice', bots: 6, difficulty: 'normal', timeLimit: 0, killLimit: 0, playerTeam: 1 });
        break;
      case 'settings': this.returnTo = 'main'; this.showScreen('settings'); break;
      case 'controls': this.returnTo = 'main'; this.showScreen('controls'); break;
      case 'exit':
        // inside the Android app (WebView) the native side closes the app
        if (window.ReactNativeWebView) { window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'exit' })); break; }
        window.close();
        // Browsers only allow scripts to close windows they opened; show a graceful exit screen otherwise.
        setTimeout(() => this.showScreen('exit'), 150);
        break;
      case 'back':
        if (this.returnTo === 'pause') { this.root.classList.add('hidden'); this.showPause(); } else this.showScreen('main');
        break;
      case 'back-main': this.showMain(); break;
      case 'start-match': this.hideAll(); this.onStart(this._config(this.mode)); break;
      case 'settings-reset': this.onSettingsReset(); break;
      case 'resume': this.pauseEl.classList.add('hidden'); this.onResume(); break;
      case 'pause-settings': this.returnTo = 'pause'; this.pauseEl.classList.add('hidden'); this.showScreen('settings'); break;
      case 'pause-controls': this.returnTo = 'pause'; this.pauseEl.classList.add('hidden'); this.showScreen('controls'); break;
      case 'restart': this.hideAll(); this.onRestart(); break;
      case 'quit': this.onQuit(); this.showMain(); break;
      case 'end-again': this.hideAll(); this.onRestart(); break;
      case 'end-menu': this.onQuit(); this.showMain(); break;
      default: break;
    }
  }
}
