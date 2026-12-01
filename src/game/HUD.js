import { WEAPONS, WEAPON_ORDER } from './Weapon.js';
import { escapeHtml, formatTime } from '../utils/helpers.js';
import { TEAM_NAMES } from './Entity.js';

const $ = (id) => document.getElementById(id);

/** DOM based heads-up display + canvas minimap. */
export class HUD {
  constructor() {
    this.el = $('hud');
    this.hp = $('hp-value');
    this.armor = $('armor-value');
    this.hpBar = $('hp-bar');
    this.armorBar = $('armor-bar');
    this.bottomLeft = $('bottom-left');
    this.weaponName = $('weapon-name');
    this.ammoEl = $('ammo');
    this.ammoMag = $('ammo-mag');
    this.ammoReserve = $('ammo-reserve');
    this.reloadHint = $('reload-hint');
    this.slots = $('weapon-slots');
    this.crosshair = $('crosshair');
    this.hitmarkerEl = $('hitmarker');
    this.scope = $('scope-overlay');
    this.vignette = $('damage-vignette');
    this.indicators = $('damage-indicators');
    this.killfeedEl = $('killfeed');
    this.timer = $('match-timer');
    this.scoreLeft = $('score-left');
    this.scoreRight = $('score-right');
    this.scoreLeftLabel = $('score-left-label');
    this.scoreRightLabel = $('score-right-label');
    this.modeLabel = $('mode-label');
    this.kills = $('kills-value');
    this.deaths = $('deaths-value');
    this.center = $('center-message');
    this.practice = $('practice-stats');
    this.fps = $('fps-counter');
    this.scoreboardEl = $('scoreboard');
    this.sbBody = $('sb-body');
    this.sbTitle = $('sb-title');
    this.minimap = $('minimap');
    this.mctx = this.minimap.getContext('2d');
    this._hitTimer = null;
    this._centerTimer = null;
    this._last = {};

    this.slots.innerHTML = WEAPON_ORDER.map((id) => `<div class="slot" data-id="${id}"><b>${WEAPONS[id].slot}</b>${WEAPONS[id].name}</div>`).join('');
  }

  show() { this.el.classList.remove('hidden'); }
  hide() { this.el.classList.add('hidden'); }

  _set(key, el, value, prop = 'textContent') {
    if (this._last[key] === value) return;
    this._last[key] = value;
    el[prop] = value;
  }

  setHealth(hp, armor) {
    hp = Math.max(0, Math.ceil(hp));
    armor = Math.max(0, Math.ceil(armor));
    this._set('hp', this.hp, String(hp));
    this._set('armor', this.armor, String(armor));
    this.hpBar.style.width = `${hp}%`;
    this.armorBar.style.width = `${armor}%`;
    this.bottomLeft.classList.toggle('low', hp <= 25);
  }

  setWeapon(def, ammo, infinite) {
    this.weaponName.textContent = def.name.toUpperCase();
    for (const s of this.slots.children) s.classList.toggle('active', s.dataset.id === def.id);
    this._maxMag = def.mag;
    this.setAmmo(ammo, infinite);
  }

  setAmmo(ammo, infinite) {
    this._set('mag', this.ammoMag, String(ammo.mag));
    this._set('res', this.ammoReserve, infinite ? '∞' : String(ammo.reserve));
    this.ammoEl.classList.toggle('low', ammo.mag <= Math.ceil((this._maxMag || 30) * 0.2));
    this.reloadHint.classList.toggle('hidden', !(ammo.mag === 0 && (ammo.reserve > 0 || infinite)));
  }

  setCrosshairStyle(color, size) {
    document.documentElement.style.setProperty('--crosshair', color);
    this.crosshair.style.setProperty('--len', `${size}px`);
  }

  setCrosshairSpread(spread, fovDeg, dotOnly) {
    // convert the cone angle to pixels on screen
    const h = window.innerHeight;
    const px = (Math.tan(spread) / Math.tan((fovDeg * Math.PI) / 360)) * (h / 2);
    const gap = Math.min(60, 3 + px);
    const key = `${gap.toFixed(0)}-${dotOnly}`;
    if (this._last.ch === key) return;
    this._last.ch = key;
    this.crosshair.style.setProperty('--gap', `${gap.toFixed(0)}px`);
    for (const el of this.crosshair.querySelectorAll('.ch')) el.style.display = dotOnly ? 'none' : '';
  }

  setScope(on) {
    if (this._last.scope === on) return;
    this._last.scope = on;
    this.scope.classList.toggle('hidden', !on);
    this.crosshair.style.visibility = on ? 'hidden' : 'visible';
  }

  hitmarker(head, kill) {
    const el = this.hitmarkerEl;
    el.classList.toggle('head', head || kill);
    el.classList.add('show');
    clearTimeout(this._hitTimer);
    this._hitTimer = setTimeout(() => el.classList.remove('show'), kill ? 220 : 90);
  }

  damage(amount, angleRad) {
    this.vignette.style.opacity = String(Math.min(0.9, 0.25 + amount / 60));
    clearTimeout(this._vigTimer);
    this._vigTimer = setTimeout(() => { this.vignette.style.opacity = '0'; }, 120);
    if (angleRad !== null && angleRad !== undefined) {
      const d = document.createElement('div');
      d.className = 'dmg-ind';
      d.style.transform = `rotate(${angleRad}rad)`;
      this.indicators.appendChild(d);
      setTimeout(() => d.remove(), 1200);
    }
  }

  clearDamage() {
    this.vignette.style.opacity = '0';
    this.indicators.innerHTML = '';
  }

  killfeed(killer, victim, weaponName, headshot, mine) {
    const item = document.createElement('div');
    item.className = `kf-item${mine ? ' me' : ''}`;
    const kn = killer ? `<span class="t${killer.team}">${escapeHtml(killer.name)}</span>` : '';
    item.innerHTML = `${kn}<span class="w">${headshot ? '<span class="hs">◉</span>' : ''}${escapeHtml(weaponName)}</span><span class="t${victim.team}">${escapeHtml(victim.name)}</span>`;
    this.killfeedEl.prepend(item);
    while (this.killfeedEl.children.length > 5) this.killfeedEl.lastChild.remove();
    setTimeout(() => item.remove(), 6000);
  }

  clearKillfeed() { this.killfeedEl.innerHTML = ''; }

  centerMessage(html, seconds = 0) {
    this.center.innerHTML = html;
    this.center.classList.remove('hidden');
    clearTimeout(this._centerTimer);
    if (seconds > 0) this._centerTimer = setTimeout(() => this.center.classList.add('hidden'), seconds * 1000);
  }

  clearCenter() {
    clearTimeout(this._centerTimer);
    this.center.classList.add('hidden');
  }

  setTimer(seconds, infinite) {
    this._set('timer', this.timer, infinite ? '∞' : formatTime(seconds));
  }

  setScores(leftLabel, left, rightLabel, right) {
    this._set('sll', this.scoreLeftLabel, leftLabel);
    this._set('srl', this.scoreRightLabel, rightLabel);
    this._set('sl', this.scoreLeft, String(left));
    this._set('sr', this.scoreRight, String(right));
  }

  setModeLabel(text) { this.modeLabel.textContent = text; }

  setKD(k, d) {
    this._set('k', this.kills, String(k));
    this._set('d', this.deaths, String(d));
  }

  setPractice(html) {
    if (html === null) { this.practice.classList.add('hidden'); return; }
    this.practice.classList.remove('hidden');
    this._set('practice', this.practice, html, 'innerHTML');
  }

  showFps(on) { this.fps.classList.toggle('hidden', !on); }
  setFps(n, scale = 1) { this._set('fps', this.fps, scale < 1 ? `${n} FPS · ${Math.round(scale * 100)}% res` : `${n} FPS`); }

  scoreboard(show, rows, title) {
    this.scoreboardEl.classList.toggle('hidden', !show);
    if (!show) return;
    this.sbTitle.textContent = title;
    this.sbBody.innerHTML = rows.map(rowHtml).join('');
  }

  /** Rotating radar centred on the player. */
  drawMinimap(map, player, combatants, isVisible, isAlly) {
    const ctx = this.mctx;
    const W = this.minimap.width, H = this.minimap.height;
    const metersAcross = 80;
    const zoom = W / metersAcross / map.minimapScale;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#16140f';
    ctx.fillRect(0, 0, W, H);
    ctx.save();
    ctx.translate(W / 2, H / 2);
    ctx.rotate(player.yaw);
    ctx.scale(zoom, zoom);
    const toPx = (v) => (v + map.half) * map.minimapScale;
    ctx.translate(-toPx(player.pos.x), -toPx(player.pos.z));
    ctx.globalAlpha = 0.92;
    ctx.drawImage(map.minimapCanvas, 0, 0);
    ctx.globalAlpha = 1;
    const r = 3.2 / zoom;
    for (const c of combatants) {
      if (c === player || !c.alive) continue;
      const ally = isAlly(c);
      if (!ally && !isVisible(c)) continue;
      ctx.fillStyle = ally ? '#5fa8ff' : '#ff4b3e';
      ctx.beginPath();
      ctx.arc(toPx(c.pos.x), toPx(c.pos.z), r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.7)';
      ctx.lineWidth = 1 / zoom;
      ctx.stroke();
    }
    ctx.restore();
    // player arrow + view cone
    ctx.save();
    ctx.translate(W / 2, H / 2);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, 60, -Math.PI / 2 - 0.6, -Math.PI / 2 + 0.6);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = player.alive ? '#ffd27a' : '#777';
    ctx.beginPath();
    ctx.moveTo(0, -7);
    ctx.lineTo(5, 5);
    ctx.lineTo(0, 2);
    ctx.lineTo(-5, 5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}

export function rowHtml(r) {
  const hs = r.kills ? Math.round((r.headshots / r.kills) * 100) : 0;
  return `<tr class="${r.isPlayer ? 'me' : ''}"><td>${escapeHtml(r.name)}</td><td class="t${r.team}">${r.teamLabel ?? TEAM_NAMES[r.team]}</td><td>${r.kills}</td><td>${r.deaths}</td><td>${hs}%</td></tr>`;
}
