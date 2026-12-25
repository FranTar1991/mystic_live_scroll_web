/**
 * Retro Arcade Idle Mini-Game (Space Invaders / Galaga style)
 * - Appears automatically after 30 seconds of stream inactivity (no joiners, gifts, comments, or drawings)
 * - Immediately disappears the moment any joiner, gift, comment, or drawing happens
 * - Spaceship patrols the bottom, retro pixel stars march sideways on top
 * - TikTok taps (likes) or screen taps fire laser bolts to blast the stars!
 */

export class ArcadeMiniGame {
  constructor(canvasEl) {
    this.canvas = canvasEl;
    this.ctx = canvasEl.getContext("2d");
    this.active = false;

    this.width = 240;
    this.height = 400;

    // Arcade state
    this.score = 0;
    this.wave = 1;
    this.shipX = 0.5;
    this.shipDir = 1;
    this.shipSpeed = 0.38; // normalized width/sec
    this.shipMuzzleFlash = 0;

    this.stars = [];
    this.starDir = 1;
    this.starSpeed = 0.14;
    this.starDropBounce = 0;

    this.bullets = [];
    this.particles = [];
    this.popups = [];
    this.bgStars = this._createBgStars();
    this.timeSec = 0;
    this.pendingShots = 0;
    this.shotCooldown = 0;

    this._spawnWave(1);
  }

  _createBgStars() {
    const out = [];
    for (let i = 0; i < 36; i++) {
      out.push({
        x: Math.random(),
        y: Math.random(),
        speed: 0.04 + Math.random() * 0.12,
        size: Math.random() > 0.7 ? 2 : 1.2,
        alpha: 0.25 + Math.random() * 0.65
      });
    }
    return out;
  }

  _spawnWave(waveNum) {
    this.wave = waveNum;
    this.stars = [];
    const cols = 5;
    const rows = 3;
    const colors = ["#fde047", "#22d3ee", "#f472b6"];

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        this.stars.push({
          x: 0.16 + c * 0.17,
          y: 0.16 + r * 0.10,
          alive: true,
          color: colors[r % colors.length],
          points: (rows - r) * 10,
          phase: (r * cols + c) * 0.6
        });
      }
    }
    this.starDir = 1;
    this.starSpeed = Math.min(0.28, 0.13 + (waveNum - 1) * 0.025);
  }

  show() {
    if (this.active) return;
    this.active = true;
    this.canvas.classList.remove("hidden");
    this.resize();
    if (this.stars.every((s) => !s.alive)) {
      this._spawnWave(this.wave);
    }
  }

  hide() {
    if (!this.active) return;
    this.active = false;
    this.canvas.classList.add("hidden");
    this.bullets = [];
    this.pendingShots = 0;
  }

  /**
   * Queue 1..4 rapid laser shots when TikTok taps/likes or screen taps arrive.
   */
  fireFromTap(tapCount = 1) {
    if (!this.active) return;
    const burst = Math.max(1, Math.min(4, Math.ceil(tapCount / 2)));
    this.pendingShots = Math.min(10, this.pendingShots + burst);
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.round(rect.width * dpr);
    const targetH = Math.round(rect.height * dpr);
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    this.width = rect.width;
    this.height = rect.height;
  }

  update(dtMs) {
    if (!this.active) return;
    const dt = Math.min(0.05, Math.max(0.001, dtMs / 1000));
    this.timeSec += dt;

    // 1. Background starfield scroll
    for (const s of this.bgStars) {
      s.y += s.speed * dt;
      if (s.y > 1.02) {
        s.y = -0.02;
        s.x = Math.random();
      }
    }

    // 2. Spaceship smooth horizontal patrol across bottom
    this.shipX += this.shipDir * this.shipSpeed * dt;
    if (this.shipX > 0.88) {
      this.shipX = 0.88;
      this.shipDir = -1;
    } else if (this.shipX < 0.12) {
      this.shipX = 0.12;
      this.shipDir = 1;
    }

    if (this.shipMuzzleFlash > 0) {
      this.shipMuzzleFlash = Math.max(0, this.shipMuzzleFlash - dt * 6);
    }

    // 3. Fire queued tap shots cleanly
    if (this.shotCooldown > 0) {
      this.shotCooldown -= dt;
    }
    if (this.pendingShots > 0 && this.shotCooldown <= 0) {
      this.pendingShots -= 1;
      this.shotCooldown = 0.13;
      this.shipMuzzleFlash = 1;
      this.bullets.push({
        x: this.shipX,
        y: 0.83,
        vy: -1.15
      });
    }

    // 4. March star formation sideways (classic Space Invaders bounce)
    let minX = 1;
    let maxX = 0;
    let aliveCount = 0;
    for (const st of this.stars) {
      if (!st.alive) continue;
      aliveCount += 1;
      st.x += this.starDir * this.starSpeed * dt;
      if (st.x < minX) minX = st.x;
      if (st.x > maxX) maxX = st.x;
    }
    if (aliveCount === 0) {
      this._spawnWave(this.wave + 1);
    } else if (maxX > 0.90 && this.starDir > 0) {
      this.starDir = -1;
    } else if (minX < 0.10 && this.starDir < 0) {
      this.starDir = 1;
    }

    // 5. Update bullets & check collisions with stars
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const b = this.bullets[i];
      b.y += b.vy * dt;
      if (b.y < 0.04) {
        this.bullets.splice(i, 1);
        continue;
      }

      let hit = false;
      for (const st of this.stars) {
        if (!st.alive) continue;
        const dx = Math.abs(b.x - st.x);
        const dy = Math.abs(b.y - st.y);
        if (dx < 0.068 && dy < 0.045) {
          st.alive = false;
          hit = true;
          this.score += st.points;
          this._spawnExplosion(st.x, st.y, st.color);
          this.popups.push({
            x: st.x,
            y: st.y,
            text: `+${st.points}`,
            color: st.color,
            life: 0.7
          });
          break;
        }
      }
      if (hit) {
        this.bullets.splice(i, 1);
      }
    }

    // 6. Update explosion particles & score popups
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      if (p.life <= 0) this.particles.splice(i, 1);
    }

    for (let i = this.popups.length - 1; i >= 0; i--) {
      const pop = this.popups[i];
      pop.y -= 0.09 * dt;
      pop.life -= dt;
      if (pop.life <= 0) this.popups.splice(i, 1);
    }

    this._render();
  }

  _spawnExplosion(nx, ny, color) {
    for (let i = 0; i < 12; i++) {
      const angle = (Math.PI * 2 * i) / 12 + Math.random() * 0.35;
      const spd = 0.14 + Math.random() * 0.24;
      this.particles.push({
        x: nx,
        y: ny,
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd * 0.75,
        color,
        life: 0.38 + Math.random() * 0.22
      });
    }
  }

  _render() {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    if (w <= 0 || h <= 0) return;

    // 1. Deep retro arcade space backdrop
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, "#050714");
    bg.addColorStop(0.55, "#0b0b22");
    bg.addColorStop(1, "#070412");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // 2. Twinkling background starfield
    for (const s of this.bgStars) {
      ctx.fillStyle = `rgba(226, 232, 240, ${s.alpha.toFixed(2)})`;
      ctx.fillRect(s.x * w, s.y * h, s.size, s.size);
    }

    // 3. Subtle retro CRT scanlines
    ctx.fillStyle = "rgba(0, 0, 0, 0.16)";
    for (let y = 0; y < h; y += 4) {
      ctx.fillRect(0, y, w, 1.5);
    }

    // 4. Retro Arcade HUD (SCORE + WAVE)
    ctx.save();
    ctx.font = "900 11px monospace";
    ctx.textBaseline = "top";
    ctx.fillStyle = "#22d3ee";
    ctx.textAlign = "left";
    ctx.fillText(`SCORE ${String(this.score).padStart(4, "0")}`, 10, 10);
    ctx.fillStyle = "#fde047";
    ctx.textAlign = "right";
    ctx.fillText(`WAVE ${this.wave}`, w - 10, 10);
    ctx.restore();

    // 5. Marching retro pixel stars on top
    for (const st of this.stars) {
      if (!st.alive) continue;
      const sx = st.x * w;
      const sy = st.y * h + Math.sin(this.timeSec * 4.5 + st.phase) * 3.5;
      drawPixelStar(ctx, sx, sy, Math.max(7, w * 0.042), st.color);
    }

    // 6. Laser bolts
    for (const b of this.bullets) {
      const bx = b.x * w;
      const by = b.y * h;
      ctx.save();
      ctx.fillStyle = "#38bdf8";
      ctx.shadowColor = "#22d3ee";
      ctx.shadowBlur = 8;
      ctx.fillRect(bx - 2, by - 9, 4, 14);
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(bx - 1, by - 7, 2, 10);
      ctx.restore();
    }

    // 7. Retro pixel particles
    for (const p of this.particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, p.life * 2));
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x * w - 2, p.y * h - 2, 4, 4);
      ctx.restore();
    }

    // 8. Floating score popups
    ctx.save();
    ctx.font = "900 11px monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const pop of this.popups) {
      ctx.globalAlpha = Math.max(0, Math.min(1, pop.life * 1.6));
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, pop.x * w, pop.y * h);
    }
    ctx.restore();

    // 9. Retro Pixel Spaceship at the bottom
    const shipPx = this.shipX * w;
    const shipPy = h * 0.87;
    drawPixelSpaceship(ctx, shipPx, shipPy, Math.max(15, w * 0.085), this.shipMuzzleFlash);

    // 10. Bottom arcade CTA
    ctx.save();
    const blink = 0.55 + 0.45 * Math.sin(this.timeSec * 4.2);
    ctx.globalAlpha = blink;
    ctx.font = "800 10px monospace";
    ctx.fillStyle = "#a5f3fc";
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.fillText("TAP TAP PARA DISPARAR 🚀", w * 0.5, h - 8);
    ctx.restore();
  }
}

function drawPixelStar(ctx, cx, cy, r, color) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = 8;
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 === 0 ? r : r * 0.44;
    const a = -Math.PI * 0.5 + (Math.PI * i) / 5;
    const px = Math.cos(a) * rad;
    const py = Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawPixelSpaceship(ctx, cx, cy, size, muzzleFlash) {
  const u = Math.max(2, Math.round(size / 6));
  ctx.save();
  ctx.translate(cx, cy);

  // Engine thruster flame
  const flameH = u * (1.8 + Math.random() * 1.1);
  ctx.fillStyle = "#f97316";
  ctx.fillRect(-u * 1.2, u * 2.2, u * 2.4, flameH);
  ctx.fillStyle = "#fde047";
  ctx.fillRect(-u * 0.6, u * 2.2, u * 1.2, flameH * 0.65);

  // Wings (neon cyan/blue)
  ctx.fillStyle = "#0ea5e9";
  ctx.fillRect(-u * 3.2, u * 0.6, u * 6.4, u * 1.6);
  ctx.fillStyle = "#38bdf8";
  ctx.fillRect(-u * 2.2, -u * 0.8, u * 4.4, u * 1.8);

  // Central fuselage (crisp white)
  ctx.fillStyle = "#f8fafc";
  ctx.fillRect(-u * 1.0, -u * 2.4, u * 2.0, u * 4.4);
  // Nose cannon tip
  ctx.fillStyle = "#f43f5e";
  ctx.fillRect(-u * 0.5, -u * 3.4, u * 1.0, u * 1.2);

  // Cockpit glass
  ctx.fillStyle = "#fde047";
  ctx.fillRect(-u * 0.5, -u * 1.0, u * 1.0, u * 1.2);

  // Muzzle flash when firing
  if (muzzleFlash > 0.05) {
    ctx.globalAlpha = muzzleFlash;
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(0, -u * 3.8, u * 1.4, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}
