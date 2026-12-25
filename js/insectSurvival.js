/**
 * Insect Survival Game Mode (Modular, Self-Contained)
 * - Single source of truth: reads user points & tier directly from StandardScrollDomain.participants
 * - Points ARE health (zero separate HP state)
 * - Virtual world larger than viewport (1200x1800) with 1-finger camera pan + corner radar
 * - 5 realistic insect species (cockroach, ant, beetle, spider, earwig) + 5 category skins
 * - Tap-to-squash exterminator combat (-10 pts per hit, 1 hit per tap, short realistic splatter)
 * - Top 10 Insect Collection Exhibition at the end of each 3-minute round
 */

import { formatPoints } from "./domain.js?v=36";

const WORLD_W = 1200;
const WORLD_H = 1800;
const MAX_LIVE_INSECTS = 100;
const SPECIES_LIST = ["cockroach", "ant", "beetle", "spider", "earwig"];
const WORLD_BACKGROUNDS = [
  "./assets/insect-bg.jpg",
  "./assets/insect-bg-grass.jpg",
  "./assets/insect-bg-bed.jpg",
  "./assets/insect-bg-kitchen.jpg"
];

const TIER_SKINS = {
  viewer: {
    bodyPrimary: "#1c2430",
    bodySecondary: "#0b0f17",
    accent: "#a3e635",
    legColor: "#0a0d14",
    rimColor: "rgba(226, 232, 240, 0.55)",
    ringColor: "#a3e635",
    ichor: "#84cc16",
    sheen: "rgba(226, 232, 240, 0.34)"
  },
  small: {
    bodyPrimary: "#06b6d4",
    bodySecondary: "#0e4f63",
    accent: "#67e8f9",
    legColor: "#082f49",
    rimColor: "rgba(103, 232, 249, 0.78)",
    ringColor: "#00f5d4",
    ichor: "#2dd4bf",
    sheen: "rgba(165, 243, 252, 0.48)"
  },
  medium: {
    bodyPrimary: "#e11d48",
    bodySecondary: "#700c26",
    accent: "#fda4af",
    legColor: "#4c0519",
    rimColor: "rgba(253, 164, 175, 0.80)",
    ringColor: "#ff1e56",
    ichor: "#f43f5e",
    sheen: "rgba(255, 190, 210, 0.48)"
  },
  big: {
    bodyPrimary: "#9333ea",
    bodySecondary: "#3b0764",
    accent: "#f0abfc",
    legColor: "#2e1065",
    rimColor: "rgba(240, 171, 252, 0.85)",
    ringColor: "#d946ef",
    ichor: "#c084fc",
    sheen: "rgba(245, 208, 254, 0.52)"
  },
  superBig: {
    bodyPrimary: "#f59e0b",
    bodySecondary: "#78350f",
    accent: "#fef08a",
    legColor: "#451a03",
    rimColor: "rgba(254, 240, 138, 0.95)",
    ringColor: "#fde047",
    ichor: "#facc15",
    sheen: "rgba(255, 251, 205, 0.62)"
  }
};

export class InsectSurvivalGame {
  constructor({ canvasEl, domain, audio, onPointsChanged }) {
    this.canvas = canvasEl;
    this.ctx = canvasEl.getContext("2d");
    this.domain = domain;
    this.audio = audio || null;
    this.onPointsChanged = onPointsChanged || (() => {});

    this.active = false;
    this.width = 280;
    this.height = 500;
    this.nextScurrySoundAtMs = 0;

    // Camera viewport & zoom inside the larger 1200x1800 virtual world
    this.zoom = 1.0;
    this.minZoom = 0.55;
    this.maxZoom = 1.85;
    this.camX = (WORLD_W - 280) * 0.5;
    this.camY = (WORLD_H - 500) * 0.5;
    this.lastUserPanMs = 0;

    // Entities & transient effects
    /** @type {Map<string, object>} */
    this.insects = new Map();
    /** @type {Array<object>} */
    this.splatters = [];
    /** @type {Array<object>} */
    this.debris = [];
    /** @type {Array<object>} */
    this.damagePops = [];

    // Cached CORS-free avatar Images by userKey
    /** @type {Map<string, HTMLImageElement|null>} */
    this.avatarCache = new Map();

    // Top 10 Insect Collection Exhibition state
    this.exhibitionEntries = null;
    this.exhibitionEndsAtMs = 0;
    this.onExhibitionFinished = null;

    // Multi-touch pointer tracking (1-finger tap/pan + 2-finger pinch zoom)
    this.activePointers = new Map();
    this.pinchStartDist = 0;
    this.pinchStartZoom = 1.0;
    this.activePointerId = null;
    this.pointerDownX = 0;
    this.pointerDownY = 0;
    this.pointerLastX = 0;
    this.pointerLastY = 0;
    this.pointerMovedDist = 0;
    this.pointerWasMultiTouch = false;

    // Focus highlight ring when tapping a user's name in the Ranking
    this.focusedUserKey = null;
    this.focusUntilMs = 0;

    // Pre-baked organic floor tile (fallback) + 4 randomized realistic insect worlds
    this.floorPatternCanvas = this._createOrganicFloorTile();
    this.currentWorldIndex = Math.floor(Math.random() * WORLD_BACKGROUNDS.length);
    this.worldImages = WORLD_BACKGROUNDS.map((src) => {
      const img = new Image();
      const entry = { img, loaded: false };
      img.onload = () => {
        if (img.naturalWidth > 0) entry.loaded = true;
      };
      img.src = src;
      return entry;
    });

    this._bindPointerEvents();
  }

  /**
   * Picks a random world background from the 4 environments (avoiding immediate repeat).
   */
  pickRandomWorld(avoidCurrent = true) {
    if (WORLD_BACKGROUNDS.length <= 1) return;
    let nextIdx = Math.floor(Math.random() * WORLD_BACKGROUNDS.length);
    if (avoidCurrent && nextIdx === this.currentWorldIndex) {
      nextIdx = (nextIdx + 1 + Math.floor(Math.random() * (WORLD_BACKGROUNDS.length - 1))) % WORLD_BACKGROUNDS.length;
    }
    this.currentWorldIndex = nextIdx;
  }

  /* =========================================================
     LIFECYCLE & RESIZE
     ========================================================= */
  activate() {
    this.active = true;
    this.pickRandomWorld(true);
    this.resize();
    this.syncAllFromDomain();
    this._render();
  }

  deactivate() {
    this.active = false;
    this.activePointerId = null;
    this.activePointers.clear();
    this.exhibitionEntries = null;
  }

  /**
   * Adjusts zoom level smoothly around the viewport center (or a custom screen anchor point).
   */
  setZoom(nextZoom, anchorSx = this.width * 0.5, anchorSy = this.height * 0.5) {
    const clamped = Math.max(this.minZoom, Math.min(this.maxZoom, nextZoom));
    if (Math.abs(clamped - this.zoom) < 0.001) return;

    const worldAnchorX = this.camX + anchorSx / this.zoom;
    const worldAnchorY = this.camY + anchorSy / this.zoom;
    this.zoom = clamped;
    this.camX = worldAnchorX - anchorSx / this.zoom;
    this.camY = worldAnchorY - anchorSy / this.zoom;
    this._clampCamera();
    this.lastUserPanMs = performance.now();
  }

  zoomBy(factor) {
    this.setZoom(this.zoom * factor);
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const isTouchMobile = window.innerWidth <= 600;
    const dpr = isTouchMobile ? 1.0 : Math.min(window.devicePixelRatio || 1, 1.5);
    const targetW = Math.round(rect.width * dpr);
    const targetH = Math.round(rect.height * dpr);

    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    this.width = rect.width;
    this.height = rect.height;
    this._clampCamera();
  }

  /**
   * Synchronizes active insects with StandardScrollDomain.participants (single source of truth).
   */
  syncAllFromDomain() {
    for (const [key, entry] of this.domain.participants.entries()) {
      if (!entry.eliminated && entry.totalPoints > 0) {
        this.ensureInsectForParticipant(entry);
      } else {
        this.insects.delete(key);
      }
    }
    // Prune insects whose owners were removed on round reset
    for (const key of Array.from(this.insects.keys())) {
      const entry = this.domain.participants.get(key);
      if (!entry || entry.eliminated || entry.totalPoints <= 0) {
        this.insects.delete(key);
      }
    }
  }

  ensureInsectForParticipant(entry, spawnNearViewport = true) {
    if (!entry || entry.eliminated || entry.totalPoints <= 0) return;
    if (entry.avatarUrl) {
      this._ensureAvatarLoaded(entry.key, entry.avatarUrl, entry.avatarUrls);
    }

    if (this.insects.has(entry.key)) return;

    // Cap live insects at 100 for rock-solid iPhone performance
    if (this.insects.size >= MAX_LIVE_INSECTS) {
      let lowestKey = null;
      let lowestPts = Infinity;
      for (const k of this.insects.keys()) {
        const p = this.domain.participants.get(k);
        const pts = p ? p.totalPoints : 0;
        if (pts < lowestPts) {
          lowestPts = pts;
          lowestKey = k;
        }
      }
      if (lowestKey && lowestPts < entry.totalPoints) {
        this.insects.delete(lowestKey);
      } else {
        return;
      }
    }

    const hash = hashString(entry.key);
    const species = SPECIES_LIST[hash % SPECIES_LIST.length];
    const baseSize = 18 + (hash % 9); // 18..26px body radius

    // Spawn near the visible viewport or slightly outside it so insects crawl in organically
    let x;
    let y;
    if (spawnNearViewport && this.width > 0 && this.height > 0) {
      const pad = 90;
      const minX = Math.max(40, this.camX - pad);
      const maxX = Math.min(WORLD_W - 40, this.camX + this.width + pad);
      const minY = Math.max(40, this.camY - pad);
      const maxY = Math.min(WORLD_H - 40, this.camY + this.height + pad);
      x = minX + Math.random() * Math.max(10, maxX - minX);
      y = minY + Math.random() * Math.max(10, maxY - minY);
    } else {
      x = 60 + Math.random() * (WORLD_W - 120);
      y = 60 + Math.random() * (WORLD_H - 120);
    }

    this.insects.set(entry.key, {
      userKey: entry.key,
      species,
      baseSize,
      x,
      y,
      angle: Math.random() * Math.PI * 2,
      targetAngle: Math.random() * Math.PI * 2,
      turnTimer: 0.4 + Math.random() * 1.4,
      pauseTimer: 0,
      dartTimer: 0,
      legPhase: Math.random() * Math.PI * 2,
      hitFlash: 0,
      knockVx: 0,
      knockVy: 0,
      spawnedAtMs: performance.now(),
      eatCooldownUntilMs: 0
    });
  }

  /**
   * Centers the camera directly on a user's insect and highlights it with a locator ring for 2.2s.
   */
  focusOnUser(userKey) {
    const key = String(userKey || "").trim().toLowerCase();
    const insect = this.insects.get(key);
    if (!insect) return false;

    const viewW = this.width / this.zoom;
    const viewH = this.height / this.zoom;
    this.camX = insect.x - viewW * 0.5;
    this.camY = insect.y - viewH * 0.5;
    this._clampCamera();

    const now = performance.now();
    this.lastUserPanMs = now;
    this.focusedUserKey = key;
    this.focusUntilMs = now + 2200;
    this._render();
    return true;
  }

  /**
   * Displays the Top 10 Insect Collection Exhibition at the end of a 3-minute round.
   */
  showTop10Exhibition(top10Entries, durationMs = 7000, onDone = null) {
    if (!top10Entries || top10Entries.length === 0) {
      if (onDone) onDone();
      return;
    }
    this.exhibitionEntries = top10Entries.map((p) => {
      if (p.avatarUrl) this._ensureAvatarLoaded(p.key, p.avatarUrl, p.avatarUrls);
      const hash = hashString(p.key);
      return {
        ...p,
        species: SPECIES_LIST[hash % SPECIES_LIST.length]
      };
    });
    this.exhibitionDurationMs = durationMs;
    this.exhibitionEndsAtMs = performance.now() + durationMs;
    this.onExhibitionFinished = onDone;
  }

  /* =========================================================
     POINTER / TOUCH INPUT (1-TAP SQUASH + 1-FINGER PAN + PINCH ZOOM)
     ========================================================= */
  _bindPointerEvents() {
    this.canvas.addEventListener("pointerdown", (e) => {
      if (!this.active || this.exhibitionEntries) return;

      const pt = this._eventToLocal(e);
      this.activePointers.set(e.pointerId, pt);

      // 2-finger pinch zoom start (never triggers a hit)
      if (this.activePointers.size === 2) {
        const pts = Array.from(this.activePointers.values());
        this.pinchStartDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        this.pinchStartZoom = this.zoom;
        this.activePointerId = null;
        this.pointerWasMultiTouch = true;
        return;
      }

      if (this.activePointers.size > 2 || this.activePointerId !== null) return;

      this.activePointerId = e.pointerId;
      this.pointerDownX = pt.x;
      this.pointerDownY = pt.y;
      this.pointerLastX = pt.x;
      this.pointerLastY = pt.y;
      this.pointerMovedDist = 0;
      this.pointerWasMultiTouch = false;
    });

    this.canvas.addEventListener("pointermove", (e) => {
      if (!this.active || !this.activePointers.has(e.pointerId)) return;
      const pt = this._eventToLocal(e);
      this.activePointers.set(e.pointerId, pt);

      // Handle 2-finger pinch zoom
      if (this.activePointers.size === 2) {
        this.pointerWasMultiTouch = true;
        const pts = Array.from(this.activePointers.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        if (this.pinchStartDist > 12) {
          const midX = (pts[0].x + pts[1].x) * 0.5;
          const midY = (pts[0].y + pts[1].y) * 0.5;
          this.setZoom(this.pinchStartZoom * (dist / this.pinchStartDist), midX, midY);
        }
        return;
      }

      if (this.activePointerId !== e.pointerId) return;
      const dx = pt.x - this.pointerLastX;
      const dy = pt.y - this.pointerLastY;
      this.pointerMovedDist += Math.hypot(dx, dy);
      this.pointerLastX = pt.x;
      this.pointerLastY = pt.y;

      // Secure camera panning: dragging across the floor never kills or damages insects
      if (this.pointerMovedDist > 6) {
        this.camX -= dx / this.zoom;
        this.camY -= dy / this.zoom;
        this._clampCamera();
        this.lastUserPanMs = performance.now();
      }
    });

    this.canvas.addEventListener("pointerup", (e) => {
      const pt = this._eventToLocal(e);
      this.activePointers.delete(e.pointerId);
      if (this.activePointerId === e.pointerId) {
        const isCleanTap = !this.pointerWasMultiTouch && this.pointerMovedDist <= 10;
        this.activePointerId = null;
        if (this.active && !this.exhibitionEntries && isCleanTap) {
          this._tryHitInsectAtScreen(pt.x, pt.y);
        }
      }
      if (this.activePointers.size === 0) {
        this.pointerWasMultiTouch = false;
      }
    });

    this.canvas.addEventListener("pointercancel", (e) => {
      this.activePointers.delete(e.pointerId);
      if (this.activePointerId === e.pointerId) {
        this.activePointerId = null;
      }
      if (this.activePointers.size === 0) {
        this.pointerWasMultiTouch = false;
      }
    });

    // Desktop mouse wheel zoom support
    this.canvas.addEventListener("wheel", (e) => {
      if (!this.active || this.exhibitionEntries) return;
      e.preventDefault();
      const pt = this._eventToLocal(e);
      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      this.setZoom(this.zoom * factor, pt.x, pt.y);
    }, { passive: false });
  }

  _eventToLocal(e) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top
    };
  }

  /**
   * Registers at most ONE hit per tap against the single closest living insect under the finger.
   */
  _tryHitInsectAtScreen(sx, sy) {
    const wx = this.camX + sx / this.zoom;
    const wy = this.camY + sy / this.zoom;

    let bestInsect = null;
    let bestDistSq = Infinity;

    for (const insect of this.insects.values()) {
      const entry = this.domain.participants.get(insect.userKey);
      if (!entry || entry.eliminated || entry.totalPoints <= 0) continue;

      const s = computeEffectiveSize(insect.baseSize, entry.totalPoints);
      const bodyHitR = s * 1.22 + 16 / this.zoom;
      const dx = wx - insect.x;
      const dy = wy - insect.y;
      const bodyDistSq = dx * dx + dy * dy;

      // Also allow tapping directly on the insect's profile picture badge
      const avR = Math.max(14, Math.min(18, s * 0.72));
      const avY = insect.y - s - avR * 0.48;
      const adx = wx - insect.x;
      const ady = wy - avY;
      const avHitR = avR + 10 / this.zoom;
      const avDistSq = adx * adx + ady * ady;

      const hitBody = bodyDistSq <= bodyHitR * bodyHitR;
      const hitAvatar = avDistSq <= avHitR * avHitR;
      if (hitBody || hitAvatar) {
        const effDistSq = Math.min(bodyDistSq, avDistSq);
        if (effDistSq < bestDistSq) {
          bestDistSq = effDistSq;
          bestInsect = insect;
        }
      }
    }

    if (!bestInsect) {
      // Near-miss tap startles nearby insects so they scatter realistically!
      this._startleNearbyInsects(wx, wy, 125);
      return false;
    }

    // 20-second spawn protection aura also shields the insect from the exterminator!
    const protectedElapsedMs = performance.now() - (bestInsect.spawnedAtMs || 0);
    if (protectedElapsedMs < 20000) {
      const remSec = Math.max(1, Math.ceil((20000 - protectedElapsedMs) / 1000));
      this.damagePops.push({
        x: bestInsect.x,
        y: bestInsect.y - bestInsect.baseSize - 12,
        text: `🛡️ ${remSec}s`,
        color: "#67e8f9",
        life: 0.7
      });
      return true;
    }

    const result = this.domain.applyInsectHit(bestInsect.userKey);
    if (!result.hit) return false;

    const tierKey = result.entry?.highestTier || "viewer";
    const skin = TIER_SKINS[tierKey] || TIER_SKINS.viewer;

    // Floating scaled damage popup
    this.damagePops.push({
      x: bestInsect.x,
      y: bestInsect.y - bestInsect.baseSize - 10,
      text: `-${formatPoints(result.actualDamage)}`,
      color: result.eliminated ? "#fde047" : "#f87171",
      life: 0.65
    });

    // Nearby insects scatter in panic when a bug is smacked or squashed
    this._startleNearbyInsects(bestInsect.x, bestInsect.y, 150, bestInsect.userKey);

    if (result.eliminated) {
      // Immediately remove from active gameplay, play wet crunch squash SFX, & spawn realistic splatter
      this.insects.delete(bestInsect.userKey);
      this.audio?.playInsectSquash();
      this._spawnDeathSplatter(bestInsect, skin);
    } else {
      // Hit feedback: slap SFX + brief red flash + recoil + tiny ichor droplets
      this.audio?.playInsectHit();
      bestInsect.hitFlash = 1.0;
      const recoilAngle = Math.atan2(bestInsect.y - wy, bestInsect.x - wx) + (Math.random() - 0.5) * 0.6;
      bestInsect.knockVx = Math.cos(recoilAngle) * 180;
      bestInsect.knockVy = Math.sin(recoilAngle) * 180;
      bestInsect.targetAngle = recoilAngle;
      bestInsect.dartTimer = 0.48;
      this._spawnHitDroplets(bestInsect.x, bestInsect.y, skin.ichor, 5);
    }

    // Immediately notify app to sync Ranking UI
    this.onPointsChanged();
    return true;
  }

  _startleNearbyInsects(wx, wy, radius, excludeKey = null) {
    const rSq = radius * radius;
    for (const ins of this.insects.values()) {
      if (ins.userKey === excludeKey) continue;
      const dx = ins.x - wx;
      const dy = ins.y - wy;
      const dSq = dx * dx + dy * dy;
      if (dSq > 1 && dSq <= rSq) {
        ins.targetAngle = Math.atan2(dy, dx) + (Math.random() - 0.5) * 0.55;
        ins.pauseTimer = 0;
        ins.dartTimer = 0.55;
      }
    }
  }

  _spawnDeathSplatter(insect, skin) {
    // Keep splatter array bounded for memory/thermal hygiene
    if (this.splatters.length >= 28) {
      this.splatters.shift();
    }
    const blobs = [];
    for (let i = 0; i < 7; i++) {
      const a = (Math.PI * 2 * i) / 7 + (Math.random() - 0.5) * 0.5;
      const dist = insect.baseSize * (0.25 + Math.random() * 0.72);
      blobs.push({
        ox: Math.cos(a) * dist,
        oy: Math.sin(a) * dist,
        rx: 3 + Math.random() * 6,
        ry: 2 + Math.random() * 5,
        rot: Math.random() * Math.PI
      });
    }
    this.splatters.push({
      x: insect.x,
      y: insect.y,
      angle: insect.angle,
      size: insect.baseSize,
      ichor: skin.ichor,
      shell: skin.bodyPrimary,
      blobs,
      life: 3.4,
      maxLife: 3.4
    });

    // Brief shell & leg debris burst (0.45s)
    this._spawnHitDroplets(insect.x, insect.y, skin.ichor, 10);
    for (let i = 0; i < 5; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 65 + Math.random() * 120;
      this.debris.push({
        x: insect.x,
        y: insect.y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        len: 5 + Math.random() * 5,
        rot: Math.random() * Math.PI,
        vRot: (Math.random() - 0.5) * 14,
        color: skin.legColor,
        life: 0.42
      });
    }
  }

  _spawnHitDroplets(x, y, color, count) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 45 + Math.random() * 110;
      this.debris.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        len: 0, // circle droplet
        r: 2 + Math.random() * 2.5,
        color,
        life: 0.32 + Math.random() * 0.16
      });
    }
  }

  /* =========================================================
     UPDATE LOOP (30fps)
     ========================================================= */
  update(dtMs, now) {
    if (!this.active) return;

    // Top 10 Exhibition mode
    if (this.exhibitionEntries) {
      if (now >= this.exhibitionEndsAtMs) {
        const doneCb = this.onExhibitionFinished;
        this.exhibitionEntries = null;
        this.onExhibitionFinished = null;
        this.pickRandomWorld(true);
        this.syncAllFromDomain();
        if (doneCb) doneCb();
      }
      this._render();
      return;
    }

    const dt = Math.min(0.08, Math.max(0.001, dtMs / 1000));

    // Update each living insect based on its owner's live points from domain
    for (const [key, insect] of this.insects.entries()) {
      const entry = this.domain.participants.get(key);
      if (!entry || entry.eliminated || entry.totalPoints <= 0) {
        this.insects.delete(key);
        continue;
      }

      const pts = entry.totalPoints;
      // Points-based speed progression (slow predictable -> medium erratic -> fast but catchable)
      const baseSpeed = computeSpeedFromPoints(pts);

      if (insect.hitFlash > 0) {
        insect.hitFlash = Math.max(0, insect.hitFlash - dt * 5);
      }

      // Natural wandering / pausing / darting AI
      if (insect.pauseTimer > 0) {
        insect.pauseTimer -= dt;
      } else {
        insect.turnTimer -= dt;
        if (insect.turnTimer <= 0) {
          const unpredictability = pts >= 80 ? 2.2 : (pts >= 20 ? 1.45 : 0.85);
          insect.targetAngle = insect.angle + (Math.random() - 0.5) * Math.PI * unpredictability;
          insect.turnTimer = pts >= 80
            ? (0.28 + Math.random() * 0.65)
            : (pts >= 20 ? (0.45 + Math.random() * 1.0) : (0.9 + Math.random() * 1.5));

          // Low/medium insects occasionally pause briefly like real bugs
          if (pts < 60 && Math.random() < 0.18) {
            insect.pauseTimer = 0.25 + Math.random() * 0.45;
          } else if (pts >= 30 && Math.random() < 0.26) {
            insect.dartTimer = 0.28 + Math.random() * 0.25;
          }
        }
      }

      if (insect.dartTimer > 0) {
        insect.dartTimer = Math.max(0, insect.dartTimer - dt);
      }

      // Smoothly steer toward targetAngle
      const angleDiff = normalizeAngle(insect.targetAngle - insect.angle);
      insect.angle += angleDiff * Math.min(1, dt * (pts >= 60 ? 9.5 : 5.5));

      const dartMul = insect.dartTimer > 0 ? 1.38 : 1.0;
      const moveSpeed = insect.pauseTimer > 0 ? 0 : baseSpeed * dartMul;

      insect.x += (Math.cos(insect.angle) * moveSpeed + insect.knockVx) * dt;
      insect.y += (Math.sin(insect.angle) * moveSpeed + insect.knockVy) * dt;
      insect.knockVx *= Math.pow(0.05, dt);
      insect.knockVy *= Math.pow(0.05, dt);

      // Softly steer back inside world edges
      const edgePad = 42;
      if (insect.x < edgePad) {
        insect.x = edgePad;
        insect.targetAngle = (Math.random() - 0.5) * 1.0;
        insect.angle = insect.targetAngle;
      } else if (insect.x > WORLD_W - edgePad) {
        insect.x = WORLD_W - edgePad;
        insect.targetAngle = Math.PI + (Math.random() - 0.5) * 1.0;
        insect.angle = insect.targetAngle;
      }
      if (insect.y < edgePad) {
        insect.y = edgePad;
        insect.targetAngle = Math.PI * 0.5 + (Math.random() - 0.5) * 1.0;
        insect.angle = insect.targetAngle;
      } else if (insect.y > WORLD_H - edgePad) {
        insect.y = WORLD_H - edgePad;
        insect.targetAngle = -Math.PI * 0.5 + (Math.random() - 0.5) * 1.0;
        insect.angle = insect.targetAngle;
      }

      insect.legPhase += (moveSpeed * 0.16 + 2.0) * dt;
    }

    // Predation pass: Big insects eat smaller unprotected insects (only after 20s spawn protection!)
    this._processPredation(now);

    // Keep camera locked smoothly onto a tapped user's insect while focus highlight is active
    if (this.focusedUserKey && now < this.focusUntilMs) {
      const targetIns = this.insects.get(this.focusedUserKey);
      if (targetIns) {
        const viewW = this.width / this.zoom;
        const viewH = this.height / this.zoom;
        this.camX += (targetIns.x - viewW * 0.5 - this.camX) * Math.min(1, dt * 8);
        this.camY += (targetIns.y - viewH * 0.5 - this.camY) * Math.min(1, dt * 8);
        this._clampCamera();
        this.lastUserPanMs = now;
      }
    } else if (this.focusedUserKey) {
      this.focusedUserKey = null;
    }

    // Subtle realistic scurrying rustle when living insects are moving inside the visible viewport
    if (this.audio && now >= this.nextScurrySoundAtMs) {
      let visibleMoving = 0;
      for (const ins of this.insects.values()) {
        if (ins.pauseTimer <= 0 && this._inView(ins.x, ins.y, 20)) {
          visibleMoving += 1;
        }
      }
      if (visibleMoving > 0) {
        const intensity = Math.min(1, visibleMoving / 8);
        this.audio.playInsectScurry(intensity);
        this.nextScurrySoundAtMs = now + Math.max(260, 720 - visibleMoving * 45) + Math.random() * 260;
      } else {
        this.nextScurrySoundAtMs = now + 500;
      }
    }

    // Gentle camera drift toward active insect centroid if user hasn't manually panned for 6s
    if (this.insects.size > 0 && now - this.lastUserPanMs > 6000) {
      let sumX = 0;
      let sumY = 0;
      let count = 0;
      for (const ins of this.insects.values()) {
        sumX += ins.x;
        sumY += ins.y;
        count += 1;
      }
      const viewW = this.width / this.zoom;
      const viewH = this.height / this.zoom;
      const targetCamX = sumX / count - viewW * 0.5;
      const targetCamY = sumY / count - viewH * 0.5;
      this.camX += (targetCamX - this.camX) * Math.min(1, dt * 0.45);
      this.camY += (targetCamY - this.camY) * Math.min(1, dt * 0.45);
      this._clampCamera();
    }

    // Update splatters, debris & damage popups
    for (let i = this.splatters.length - 1; i >= 0; i--) {
      this.splatters[i].life -= dt;
      if (this.splatters[i].life <= 0) this.splatters.splice(i, 1);
    }
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.vx *= Math.pow(0.08, dt);
      d.vy *= Math.pow(0.08, dt);
      if (d.rot !== undefined) d.rot += d.vRot * dt;
      d.life -= dt;
      if (d.life <= 0) this.debris.splice(i, 1);
    }
    for (let i = this.damagePops.length - 1; i >= 0; i--) {
      const pop = this.damagePops[i];
      pop.y -= 36 * dt;
      pop.life -= dt;
      if (pop.life <= 0) this.damagePops.splice(i, 1);
    }

    this._render();
  }

  _clampCamera() {
    const viewW = this.width / this.zoom;
    const viewH = this.height / this.zoom;
    const maxX = Math.max(0, WORLD_W - viewW);
    const maxY = Math.max(0, WORLD_H - viewH);
    this.camX = Math.max(0, Math.min(maxX, this.camX));
    this.camY = Math.max(0, Math.min(maxY, this.camY));
  }

  /* =========================================================
     RENDERING (ORGANIC ENVIRONMENT + INSECTS + TOP 10 CASE)
     ========================================================= */
  _render() {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    if (w <= 0 || h <= 0) return;

    if (this.exhibitionEntries) {
      this._renderTop10Exhibition(ctx, w, h);
      return;
    }

    // 1. Render garbage-alley world background & world-space entities with zoom
    ctx.save();
    ctx.scale(this.zoom, this.zoom);
    ctx.translate(-this.camX, -this.camY);

    const activeWorld = this.worldImages[this.currentWorldIndex];
    if (activeWorld && activeWorld.loaded) {
      // Draw the active world photo with aspect-ratio-safe cover crop across the 1200x1800 world
      const img = activeWorld.img;
      const imgRatio = img.naturalWidth / Math.max(1, img.naturalHeight);
      const worldRatio = WORLD_W / WORLD_H;
      let sx = 0;
      let sy = 0;
      let sw = img.naturalWidth;
      let sh = img.naturalHeight;
      if (imgRatio > worldRatio) {
        sw = img.naturalHeight * worldRatio;
        sx = (img.naturalWidth - sw) * 0.5;
      } else {
        sh = img.naturalWidth / worldRatio;
        sy = (img.naturalHeight - sh) * 0.5;
      }
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, WORLD_W, WORLD_H);
      // Slight subtle darkening pass so bright neon/obsidian insects pop with sharp contrast!
      ctx.fillStyle = "rgba(8, 10, 16, 0.24)";
      ctx.fillRect(0, 0, WORLD_W, WORLD_H);
    } else {
      const tile = this.floorPatternCanvas;
      const tw = tile.width;
      const th = tile.height;
      const viewW = w / this.zoom;
      const viewH = h / this.zoom;
      const startTileX = Math.floor(this.camX / tw) * tw;
      const startTileY = Math.floor(this.camY / th) * th;
      const endTileX = this.camX + viewW + tw;
      const endTileY = this.camY + viewH + th;
      for (let y = startTileY; y < endTileY; y += th) {
        for (let x = startTileX; x < endTileX; x += tw) {
          ctx.drawImage(tile, x, y);
        }
      }
    }

    // World boundary walls (subtle dark trim)
    ctx.strokeStyle = "rgba(255, 210, 140, 0.14)";
    ctx.lineWidth = 4;
    ctx.strokeRect(4, 4, WORLD_W - 8, WORLD_H - 8);

    // 2a. Realistic squash splatters on the floor
    for (const sp of this.splatters) {
      if (!this._inView(sp.x, sp.y, 60)) continue;
      const alpha = Math.min(1, sp.life / 1.2) * 0.85;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(sp.x, sp.y);
      ctx.fillStyle = sp.ichor;
      for (const b of sp.blobs) {
        ctx.beginPath();
        ctx.ellipse(b.ox, b.oy, b.rx, b.ry, b.rot, 0, Math.PI * 2);
        ctx.fill();
      }
      // Flattened deformed carapace remnant
      ctx.rotate(sp.angle);
      ctx.fillStyle = sp.shell;
      ctx.beginPath();
      ctx.ellipse(0, 0, sp.size * 0.72, sp.size * 0.34, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 2b. Living insects + clearly visible owner profile picture & live points
    const nowMs = performance.now();
    for (const insect of this.insects.values()) {
      if (!this._inView(insect.x, insect.y, 75)) continue;
      const entry = this.domain.participants.get(insect.userKey);
      if (!entry || entry.eliminated || entry.totalPoints <= 0) continue;

      const tierKey = entry.highestTier || "viewer";
      const skin = TIER_SKINS[tierKey] || TIER_SKINS.viewer;
      const avatarImg = this.avatarCache.get(insect.userKey) || null;
      const isProtected = nowMs - (insect.spawnedAtMs || 0) < 20000;
      const isFocused = this.focusedUserKey === insect.userKey && nowMs < this.focusUntilMs;
      this._drawInsect(ctx, insect, entry, skin, avatarImg, isProtected, isFocused, nowMs);
    }

    // 2c. Short flying debris & ichor droplets
    for (const d of this.debris) {
      if (!this._inView(d.x, d.y, 30)) continue;
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, d.life * 2.4));
      if (d.len > 0) {
        ctx.translate(d.x, d.y);
        ctx.rotate(d.rot);
        ctx.strokeStyle = d.color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-d.len * 0.5, 0);
        ctx.lineTo(d.len * 0.5, 0);
        ctx.stroke();
      } else {
        ctx.fillStyle = d.color;
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 2d. Floating -10 damage popups
    ctx.save();
    ctx.font = "900 13px Outfit, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const pop of this.damagePops) {
      if (!this._inView(pop.x, pop.y, 40)) continue;
      ctx.globalAlpha = Math.max(0, Math.min(1, pop.life * 1.8));
      ctx.fillStyle = "#000000";
      ctx.fillText(pop.text, pop.x + 1, pop.y + 1);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, pop.x, pop.y);
    }
    ctx.restore();

    ctx.restore();

    // 3. Soft realistic ambient floor vignette (makes the environment feel grounded & organic)
    const vig = ctx.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.28, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
    vig.addColorStop(0, "rgba(0, 0, 0, 0)");
    vig.addColorStop(1, "rgba(0, 0, 0, 0.38)");
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);

    // 4. Compact corner radar minimap (shows insects outside viewport + current camera box)
    this._drawRadarMinimap(ctx, w, h);

    // 4. Empty state hint if no insects yet
    if (this.insects.size === 0) {
      ctx.save();
      ctx.fillStyle = "rgba(248, 250, 252, 0.72)";
      ctx.font = "700 12px Outfit, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("🪳 Esperando insectos en el LIVE…", w * 0.5, h * 0.48);
      ctx.font = "600 10px Outfit, sans-serif";
      ctx.fillStyle = "rgba(226, 232, 240, 0.55)";
      ctx.fillText("Toca los insectos (-10 pts) · Arrastra para explorar", w * 0.5, h * 0.53);
      ctx.restore();
    }
  }

  _processPredation(now) {
    const list = Array.from(this.insects.values());
    if (list.length < 2) return;

    let rankingChanged = false;
    for (let i = 0; i < list.length; i++) {
      const pred = list[i];
      if (!this.insects.has(pred.userKey)) continue;
      const predEntry = this.domain.participants.get(pred.userKey);
      if (!predEntry || predEntry.eliminated || predEntry.totalPoints < 20) continue;
      if (now < (pred.eatCooldownUntilMs || 0)) continue;

      const predSize = computeEffectiveSize(pred.baseSize, predEntry.totalPoints);

      for (let j = 0; j < list.length; j++) {
        if (i === j) continue;
        const prey = list[j];
        if (!this.insects.has(prey.userKey)) continue;

        // 20-second spawn protection aura: small insects CANNOT be eaten during their first 20s!
        if (now - (prey.spawnedAtMs || 0) < 20000) continue;

        const preyEntry = this.domain.participants.get(prey.userKey);
        if (!preyEntry || preyEntry.eliminated || preyEntry.totalPoints <= 0) continue;

        // Predator must be meaningfully stronger than prey
        const isBigger = predEntry.totalPoints >= preyEntry.totalPoints * 1.8 &&
          predEntry.totalPoints >= preyEntry.totalPoints + 15;
        if (!isBigger) continue;

        const preySize = computeEffectiveSize(prey.baseSize, preyEntry.totalPoints);
        const dx = prey.x - pred.x;
        const dy = prey.y - pred.y;
        const dSq = dx * dx + dy * dy;
        const eatDist = (predSize + preySize) * 0.72;

        if (dSq <= eatDist * eatDist) {
          const res = this.domain.consumeInsect(pred.userKey, prey.userKey);
          if (res) {
            this.insects.delete(prey.userKey);
            pred.eatCooldownUntilMs = now + 900;
            const preySkin = TIER_SKINS[preyEntry.highestTier || "viewer"] || TIER_SKINS.viewer;
            this._spawnDeathSplatter(prey, preySkin);
            if (this._inView(prey.x, prey.y, 40)) {
              this.audio?.playInsectSquash();
            }
            this.damagePops.push({
              x: pred.x,
              y: pred.y - predSize - 12,
              text: `+${formatPoints(res.gained)} 🍽️`,
              color: "#a3e635",
              life: 0.85
            });
            rankingChanged = true;
            break;
          }
        } else if (dSq < 115 * 115 && pred.pauseTimer <= 0) {
          // Subtle opportunistic chase toward nearby unprotected smaller prey
          pred.targetAngle = Math.atan2(dy, dx);
        }
      }
    }

    if (rankingChanged) {
      this.onPointsChanged();
    }
  }

  _drawInsect(ctx, insect, entry, skin, avatarImg, isProtected = false, isFocused = false, nowMs = 0) {
    const s = computeEffectiveSize(insect.baseSize, entry.totalPoints);
    ctx.save();
    ctx.translate(insect.x, insect.y);

    // Subtle, noticeable 20-second spawn protection aura (thin pulsing cyan ring — not too big!)
    if (isProtected) {
      const pulse = 0.55 + 0.30 * Math.sin(nowMs * 0.008);
      const auraR = s * 1.22;
      ctx.save();
      ctx.beginPath();
      ctx.arc(0, 0, auraR, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(103, 232, 249, ${(0.08 * pulse).toFixed(3)})`;
      ctx.fill();
      ctx.strokeStyle = `rgba(103, 232, 249, ${(0.62 * pulse).toFixed(3)})`;
      ctx.lineWidth = 1.6;
      ctx.setLineDash([5, 4]);
      ctx.stroke();
      ctx.restore();
    }

    // Target locator ring when the user tapped this person's name in the Ranking
    if (isFocused) {
      const ringPulse = 1.0 + 0.14 * Math.sin(nowMs * 0.015);
      ctx.save();
      ctx.beginPath();
      ctx.arc(0, 0, s * 1.65 * ringPulse, 0, Math.PI * 2);
      ctx.strokeStyle = "#fde047";
      ctx.lineWidth = 2.4;
      ctx.stroke();
      ctx.restore();
    }

    // High-contrast ground shadow + subtle luminous rim halo so insects pop cleanly off the garbage floor
    ctx.fillStyle = "rgba(0, 0, 0, 0.56)";
    ctx.beginPath();
    ctx.ellipse(3, 5, s * 1.0, s * 0.68, insect.angle, 0, Math.PI * 2);
    ctx.fill();

    // Rotated insect body & animated legs
    ctx.save();
    ctx.rotate(insect.angle);
    drawInsectBody(ctx, insect.species, s, skin, insect.legPhase, insect.hitFlash, entry.highestTier === "superBig");
    ctx.restore();

    // Upright clearly-visible Profile Picture badge (slightly bigger) + live points pill above insect
    const avR = Math.max(14, Math.min(18, s * 0.72));
    const avY = -s - avR * 0.48;

    ctx.save();
    // Avatar circular clip
    ctx.beginPath();
    ctx.arc(0, avY, avR, 0, Math.PI * 2);
    ctx.fillStyle = "#111827";
    ctx.fill();

    ctx.save();
    ctx.beginPath();
    ctx.arc(0, avY, avR - 1.5, 0, Math.PI * 2);
    ctx.clip();
    if (avatarImg && avatarImg.naturalWidth > 0) {
      ctx.drawImage(avatarImg, -(avR - 1.5), avY - (avR - 1.5), (avR - 1.5) * 2, (avR - 1.5) * 2);
    } else {
      ctx.fillStyle = skin.bodyPrimary;
      ctx.fillRect(-avR, avY - avR, avR * 2, avR * 2);
      ctx.fillStyle = "#ffffff";
      ctx.font = `800 ${Math.round(avR)}px Outfit, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(entry.username.slice(0, 1).toUpperCase(), 0, avY + 0.5);
    }
    ctx.restore();

    // Tier-colored ring around avatar
    ctx.beginPath();
    ctx.arc(0, avY, avR, 0, Math.PI * 2);
    ctx.strokeStyle = insect.hitFlash > 0.2 ? "#ef4444" : skin.ringColor;
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // Live points (= health!) pill directly below avatar
    const ptsLabel = `${formatPoints(entry.totalPoints)}`;
    ctx.font = "900 9px Outfit, sans-serif";
    const pw = Math.max(20, ctx.measureText(ptsLabel).width + 8);
    const py = avY + avR - 2;
    ctx.fillStyle = "rgba(5, 7, 18, 0.88)";
    roundRectPath(ctx, -pw * 0.5, py, pw, 12, 999);
    ctx.fill();
    ctx.strokeStyle = skin.ringColor;
    ctx.lineWidth = 0.8;
    ctx.stroke();
    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(ptsLabel, 0, py + 6.5);
    ctx.restore();

    ctx.restore();
  }

  _drawRadarMinimap(ctx, w, h) {
    const mapW = 54;
    const mapH = Math.round(mapW * (WORLD_H / WORLD_W));
    const mx = w - mapW - 8;
    const my = 8;

    ctx.save();
    ctx.fillStyle = "rgba(7, 9, 20, 0.72)";
    roundRectPath(ctx, mx, my, mapW, mapH, 6);
    ctx.fill();
    ctx.strokeStyle = "rgba(34, 211, 238, 0.42)";
    ctx.lineWidth = 1;
    ctx.stroke();

    // Viewport rectangle (scaled by current zoom)
    const vx = mx + (this.camX / WORLD_W) * mapW;
    const vy = my + (this.camY / WORLD_H) * mapH;
    const vw = Math.min(mapW, ((this.width / this.zoom) / WORLD_W) * mapW);
    const vh = Math.min(mapH, ((this.height / this.zoom) / WORLD_H) * mapH);
    ctx.strokeStyle = "rgba(255, 255, 255, 0.65)";
    ctx.lineWidth = 1;
    ctx.strokeRect(vx, vy, vw, vh);

    // Insect dots
    for (const ins of this.insects.values()) {
      const entry = this.domain.participants.get(ins.userKey);
      if (!entry || entry.eliminated || entry.totalPoints <= 0) continue;
      const skin = TIER_SKINS[entry.highestTier || "viewer"] || TIER_SKINS.viewer;
      const dx = mx + (ins.x / WORLD_W) * mapW;
      const dy = my + (ins.y / WORLD_H) * mapH;
      ctx.fillStyle = skin.ringColor;
      ctx.fillRect(dx - 1.2, dy - 1.2, 2.4, 2.4);
    }

    // Alive count pill top-left
    const aliveText = `🪳 ${this.insects.size}`;
    ctx.font = "800 10px Outfit, sans-serif";
    const aw = ctx.measureText(aliveText).width + 14;
    ctx.fillStyle = "rgba(7, 9, 20, 0.78)";
    roundRectPath(ctx, 8, 8, aw, 20, 999);
    ctx.fill();
    ctx.strokeStyle = "rgba(34, 211, 238, 0.45)";
    ctx.stroke();
    ctx.fillStyle = "#e0f2fe";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(aliveText, 8 + aw * 0.5, 18.5);
    ctx.restore();
  }

  /**
   * Museum-grade Top 10 Insect Collection Exhibition (Full-Screen Showcase)
   * - Top section: 3 tall hero specimen podium cards (#2, #1, #3) with centered avatar, pinned insect, name & points
   * - Bottom section: Clean, non-overlapping specimen rows for #4..#10 with measured text truncation
   * - Smooth bottom progress bar until next round starts
   */
  _renderTop10Exhibition(ctx, w, h) {
    // 1. Rich mahogany & dark velvet display case background
    const bg = ctx.createRadialGradient(w * 0.5, h * 0.25, 20, w * 0.5, h * 0.5, Math.max(w, h) * 0.85);
    bg.addColorStop(0, "#2a1e15");
    bg.addColorStop(0.6, "#17110d");
    bg.addColorStop(1, "#0b0806");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Ornate double brass display case frame
    ctx.strokeStyle = "rgba(253, 224, 71, 0.55)";
    ctx.lineWidth = 2;
    roundRectPath(ctx, 6, 6, w - 12, h - 12, 12);
    ctx.stroke();
    ctx.strokeStyle = "rgba(253, 224, 71, 0.18)";
    ctx.lineWidth = 1;
    roundRectPath(ctx, 11, 11, w - 22, h - 22, 9);
    ctx.stroke();

    // Header
    ctx.fillStyle = "#fde047";
    ctx.font = "900 14px Outfit, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("🏆 TOP 10 · COLECCIÓN DE INSECTOS", w * 0.5, 28);

    const list = this.exhibitionEntries || [];
    const padX = 16;
    const contentW = w - padX * 2;

    // 2. HERO TOP 3 PODIUM SECTION (#2 left, #1 center elevated, #3 right)
    const heroTop = 48;
    const hasRest = list.length > 3;
    const heroH = hasRest ? Math.min(205, h * 0.34) : Math.min(270, h * 0.55);
    const gap = 8;
    const cardW = (contentW - gap * 2) / 3;

    const podiumOrder = [
      { idx: 1, col: 0, medal: "🥈", border: "#22d3ee", lift: 10 },
      { idx: 0, col: 1, medal: "👑", border: "#fde047", lift: 0 },
      { idx: 2, col: 2, medal: "🥉", border: "#f472b6", lift: 14 }
    ];

    for (const slot of podiumOrder) {
      const item = list[slot.idx];
      if (!item) continue;

      const x = padX + slot.col * (cardW + gap);
      const y = heroTop + slot.lift;
      const ch = heroH - slot.lift;
      const cx = x + cardW * 0.5;
      const skin = TIER_SKINS[item.highestTier || "viewer"] || TIER_SKINS.viewer;

      // Specimen velvet card
      const cardBg = ctx.createLinearGradient(x, y, x, y + ch);
      cardBg.addColorStop(0, slot.idx === 0 ? "rgba(74, 48, 16, 0.85)" : "rgba(38, 28, 22, 0.90)");
      cardBg.addColorStop(1, "rgba(16, 12, 10, 0.95)");
      ctx.fillStyle = cardBg;
      roundRectPath(ctx, x, y, cardW, ch, 12);
      ctx.fill();
      ctx.strokeStyle = slot.border;
      ctx.lineWidth = slot.idx === 0 ? 2 : 1.3;
      ctx.stroke();

      // Medal + Rank label
      ctx.fillStyle = slot.border;
      ctx.font = "900 11px Outfit, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(`${slot.medal} #${slot.idx + 1}`, cx, y + 14);

      // Centered crisp Profile Picture
      const avR = Math.max(18, Math.min(26, cardW * 0.25, ch * 0.16));
      const avY = y + 26 + avR;
      this._drawCircularAvatar(ctx, cx, avY, avR, item, skin, slot.border);

      // Centered pinned insect specimen right below avatar
      const insY = avY + avR + Math.max(20, ch * 0.16);
      const insScale = Math.max(12, Math.min(18, cardW * 0.16, ch * 0.105));
      ctx.save();
      ctx.translate(cx, insY);
      // Subtle specimen pin dot
      ctx.fillStyle = "rgba(255, 255, 255, 0.28)";
      ctx.beginPath();
      ctx.arc(0, 0, insScale * 1.15, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(0, 0, 0, 0.25)";
      ctx.fill();
      ctx.rotate(-Math.PI * 0.42);
      drawInsectBody(ctx, item.species, insScale, skin, 0, 0, item.highestTier === "superBig");
      ctx.restore();

      // Username (cleanly truncated to fit inside card width)
      ctx.fillStyle = "#f8fafc";
      ctx.font = "800 10.5px Outfit, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const safeName = truncateText(ctx, item.username, cardW - 12);
      ctx.fillText(safeName, cx, y + ch - 27);

      // Points capsule
      const ptsText = `${formatPoints(item.totalPoints)} pts`;
      ctx.font = "900 9.5px Outfit, sans-serif";
      const pw = Math.min(cardW - 12, ctx.measureText(ptsText).width + 14);
      ctx.fillStyle = "rgba(253, 224, 71, 0.16)";
      roundRectPath(ctx, cx - pw * 0.5, y + ch - 18, pw, 14, 999);
      ctx.fill();
      ctx.fillStyle = "#fde68a";
      ctx.fillText(ptsText, cx, y + ch - 10.5);
    }

    // 3. RANKS #4..#10 CLEAN SPECIMEN LIST (Full-width single column — spacious & zero overlap!)
    if (hasRest) {
      const rest = list.slice(3, 10);
      const listTop = heroTop + heroH + 14;
      const listBottom = h - 22;
      const availH = Math.max(100, listBottom - listTop);
      const rowGap = 6;
      const rowH = Math.min(46, (availH - rowGap * (rest.length - 1)) / Math.max(1, rest.length));

      for (let i = 0; i < rest.length; i++) {
        const item = rest[i];
        const rankNum = i + 4;
        const ry = listTop + i * (rowH + rowGap);
        const cy = ry + rowH * 0.5;
        const skin = TIER_SKINS[item.highestTier || "viewer"] || TIER_SKINS.viewer;

        // Row card
        ctx.fillStyle = "rgba(28, 21, 17, 0.90)";
        roundRectPath(ctx, padX, ry, contentW, rowH, 10);
        ctx.fill();
        ctx.strokeStyle = "rgba(255, 255, 255, 0.14)";
        ctx.lineWidth = 1;
        ctx.stroke();

        // Column 1: Rank badge
        ctx.fillStyle = "#a5f3fc";
        ctx.font = "900 11px Outfit, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(`#${rankNum}`, padX + 18, cy);

        // Column 2: Crisp circular profile picture
        const avR = Math.max(12, Math.min(16, rowH * 0.37));
        const avX = padX + 38 + avR;
        this._drawCircularAvatar(ctx, avX, cy, avR, item, skin, skin.ringColor);

        // Column 3: Username + Points (strictly bounded between avatar and insect!)
        const textLeft = avX + avR + 10;
        const insectZoneW = 48;
        const textMaxW = Math.max(40, padX + contentW - insectZoneW - textLeft - 6);

        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillStyle = "#f8fafc";
        ctx.font = "800 11.5px Outfit, sans-serif";
        ctx.fillText(truncateText(ctx, item.username, textMaxW), textLeft, cy - 6.5);

        ctx.fillStyle = "#fde68a";
        ctx.font = "800 10px Outfit, sans-serif";
        ctx.fillText(`${formatPoints(item.totalPoints)} pts`, textLeft, cy + 7.5);

        // Column 4: Cleanly pinned insect specimen on far right
        const insX = padX + contentW - 24;
        const insScale = Math.max(10, Math.min(14, rowH * 0.30));
        ctx.save();
        ctx.translate(insX, cy);
        ctx.rotate(-Math.PI * 0.35);
        drawInsectBody(ctx, item.species, insScale, skin, 0, 0, item.highestTier === "superBig");
        ctx.restore();
      }
    }

    // 4. Subtle countdown progress bar at bottom
    const totalMs = this.exhibitionDurationMs || 7000;
    const remFrac = Math.max(0, Math.min(1, (this.exhibitionEndsAtMs - performance.now()) / totalMs));
    const barW = contentW;
    const barY = h - 13;
    ctx.fillStyle = "rgba(255, 255, 255, 0.12)";
    roundRectPath(ctx, padX, barY, barW, 4, 999);
    ctx.fill();
    ctx.fillStyle = "#fde047";
    roundRectPath(ctx, padX, barY, barW * remFrac, 4, 999);
    ctx.fill();
  }

  _drawCircularAvatar(ctx, cx, cy, r, item, skin, ringColor) {
    const avImg = this.avatarCache.get(item.key);
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = "#111827";
    ctx.fill();

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r - 1.5, 0, Math.PI * 2);
    ctx.clip();
    if (avImg && avImg.naturalWidth > 0) {
      ctx.drawImage(avImg, cx - (r - 1.5), cy - (r - 1.5), (r - 1.5) * 2, (r - 1.5) * 2);
    } else {
      ctx.fillStyle = skin.bodyPrimary;
      ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
      ctx.fillStyle = "#ffffff";
      ctx.font = `800 ${Math.round(r * 0.9)}px Outfit, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText((item.username || "?").slice(0, 1).toUpperCase(), cx, cy + 0.5);
    }
    ctx.restore();

    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = ringColor;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }

  _inView(wx, wy, margin) {
    const viewW = this.width / this.zoom;
    const viewH = this.height / this.zoom;
    return (
      wx >= this.camX - margin &&
      wx <= this.camX + viewW + margin &&
      wy >= this.camY - margin &&
      wy <= this.camY + viewH + margin
    );
  }

  _ensureAvatarLoaded(key, primaryUrl, fallbackUrls = []) {
    if (this.avatarCache.has(key)) return;
    this.avatarCache.set(key, null);

    const urls = [primaryUrl, ...(Array.isArray(fallbackUrls) ? fallbackUrls : [])].filter(
      (u) => typeof u === "string" && /^https?:\/\//i.test(u)
    );
    if (urls.length === 0) return;

    const tryIdx = (idx) => {
      if (idx >= urls.length) return;
      const img = new Image();
      img.referrerPolicy = "no-referrer";
      img.onload = () => {
        if (img.naturalWidth > 0) {
          this.avatarCache.set(key, img);
        } else {
          tryIdx(idx + 1);
        }
      };
      img.onerror = () => tryIdx(idx + 1);
      img.src = urls[idx];
    };
    tryIdx(0);
  }

  _createOrganicFloorTile() {
    const size = 256;
    const c = document.createElement("canvas");
    c.width = size;
    c.height = size;
    const ctx = c.getContext("2d");

    // Damp weathered dark wood floorboards / organic surface
    ctx.fillStyle = "#2b2017";
    ctx.fillRect(0, 0, size, size);

    // Individual plank tone variations
    const plankTones = ["rgba(62, 46, 32, 0.25)", "rgba(24, 17, 11, 0.22)", "rgba(50, 38, 26, 0.18)", "rgba(18, 13, 9, 0.25)"];
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = plankTones[i];
      ctx.fillRect(0, i * 64, size, 64);
    }

    // Deep floorboard seams + vertical plank joints
    ctx.strokeStyle = "rgba(8, 5, 3, 0.72)";
    ctx.lineWidth = 2.2;
    for (let y = 0; y < size; y += 64) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(size, y);
      ctx.stroke();
      const jointX = ((y * 3 + 96) % size);
      ctx.beginPath();
      ctx.moveTo(jointX, y);
      ctx.lineTo(jointX, y + 64);
      ctx.stroke();
    }

    // Realistic wood grain streaks, knots, & damp organic speckles
    for (let i = 0; i < 110; i++) {
      const gx = (i * 73) % size;
      const gy = (i * 137) % size;
      ctx.fillStyle = i % 3 === 0 ? "rgba(96, 76, 48, 0.16)" : "rgba(14, 10, 6, 0.22)";
      ctx.fillRect(gx, gy, 22 + (i % 34), 1.5);
    }
    for (let i = 0; i < 8; i++) {
      const sx = (i * 53 + 20) % size;
      const sy = (i * 89 + 30) % size;
      ctx.fillStyle = i % 2 === 0 ? "rgba(52, 64, 30, 0.13)" : "rgba(15, 10, 6, 0.22)";
      ctx.beginPath();
      ctx.ellipse(sx, sy, 14 + (i % 12), 8 + (i % 7), i * 0.4, 0, Math.PI * 2);
      ctx.fill();
    }
    // Tiny organic crumbs / dust specks
    for (let i = 0; i < 36; i++) {
      ctx.fillStyle = i % 4 === 0 ? "rgba(180, 155, 115, 0.18)" : "rgba(10, 8, 5, 0.3)";
      ctx.fillRect((i * 41) % size, (i * 67) % size, 2, 2);
    }

    return c;
  }
}

/* =========================================================
   INSECT DRAWING PRIMITIVES (5 SPECIES + CATEGORY SKINS)
   ========================================================= */
function drawInsectBody(ctx, species, s, skin, legPhase, hitFlash, isLegend) {
  const legColor = hitFlash > 0.25 ? "#fca5a5" : skin.legColor;
  const primary = hitFlash > 0.25 ? "#ef4444" : skin.bodyPrimary;
  const secondary = hitFlash > 0.25 ? "#991b1b" : skin.bodySecondary;
  const accent = hitFlash > 0.25 ? "#fecaca" : skin.accent;

  // 1. Realistic 2-segment jointed scurrying legs (femur + tibia with tripod gait)
  const legPairs = species === "spider" ? 4 : 3;
  ctx.strokeStyle = legColor;
  ctx.lineWidth = Math.max(1.5, s * 0.085);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  for (let i = 0; i < legPairs; i++) {
    const t = (i / (legPairs - 1)) - 0.5; // -0.5 .. 0.5 along body
    const baseX = -t * s * 0.84;
    const alt = (i % 2 === 0 ? 1 : -1);
    const wiggle = Math.sin(legPhase + i * 2.2) * s * 0.22;
    const kneeReach = species === "spider" ? s * 0.72 : s * 0.54;
    const footReach = species === "spider" ? s * 1.24 : s * 0.92;
    const sweepBack = -t * s * 0.45;

    // Left jointed leg
    ctx.beginPath();
    ctx.moveTo(baseX, -s * 0.20);
    ctx.lineTo(baseX + sweepBack * 0.4 + wiggle * 0.45 * alt, -kneeReach);
    ctx.lineTo(baseX + sweepBack + wiggle * alt, -footReach);
    ctx.stroke();

    // Right jointed leg (alternating tripod phase)
    ctx.beginPath();
    ctx.moveTo(baseX, s * 0.20);
    ctx.lineTo(baseX + sweepBack * 0.4 - wiggle * 0.45 * alt, kneeReach);
    ctx.lineTo(baseX + sweepBack - wiggle * alt, footReach);
    ctx.stroke();
  }

  // Subtle organic crawl wobble on body
  const wobble = Math.sin(legPhase * 0.5) * 0.045;
  ctx.save();
  ctx.rotate(wobble);

  // 2. Species-specific body silhouette with chitinous 3D specular highlight
  if (species === "spider") {
    ctx.fillStyle = primary;
    ctx.beginPath();
    ctx.ellipse(-s * 0.36, 0, s * 0.58, s * 0.50, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = secondary;
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Abdomen markings
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.ellipse(-s * 0.36, 0, s * 0.18, s * 0.12, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = secondary;
    ctx.beginPath();
    ctx.arc(s * 0.32, 0, s * 0.30, 0, Math.PI * 2);
    ctx.fill();
    // Tiny spider eyes
    ctx.fillStyle = "#fef08a";
    ctx.fillRect(s * 0.54, -s * 0.10, 2, 2);
    ctx.fillRect(s * 0.54, s * 0.06, 2, 2);
  } else if (species === "ant") {
    ctx.fillStyle = primary;
    ctx.beginPath();
    ctx.ellipse(-s * 0.56, 0, s * 0.44, s * 0.33, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = secondary;
    ctx.beginPath();
    ctx.ellipse(0, 0, s * 0.28, s * 0.20, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = primary;
    ctx.beginPath();
    ctx.arc(s * 0.46, 0, s * 0.27, 0, Math.PI * 2);
    ctx.fill();
    // Mandibles
    ctx.strokeStyle = secondary;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(s * 0.66, -s * 0.10);
    ctx.lineTo(s * 0.84, -s * 0.04);
    ctx.moveTo(s * 0.66, s * 0.10);
    ctx.lineTo(s * 0.84, s * 0.04);
    ctx.stroke();
  } else if (species === "beetle") {
    ctx.fillStyle = primary;
    ctx.beginPath();
    ctx.ellipse(-s * 0.1, 0, s * 0.80, s * 0.58, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = secondary;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-s * 0.86, 0);
    ctx.lineTo(s * 0.34, 0);
    ctx.stroke();

    ctx.fillStyle = secondary;
    ctx.beginPath();
    ctx.ellipse(s * 0.52, 0, s * 0.27, s * 0.35, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (species === "earwig") {
    ctx.strokeStyle = secondary;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(-s * 0.94, -s * 0.12, s * 0.24, -0.8, 1.4);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(-s * 0.94, s * 0.12, s * 0.24, -1.4, 0.8);
    ctx.stroke();

    ctx.fillStyle = primary;
    ctx.beginPath();
    ctx.ellipse(0, 0, s * 0.88, s * 0.31, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = accent;
    ctx.fillRect(-s * 0.32, -s * 0.23, s * 0.12, s * 0.46);
    ctx.fillRect(s * 0.08, -s * 0.23, s * 0.12, s * 0.46);
  } else {
    // Cockroach: glossy segmented carapace + pronotum shield
    ctx.fillStyle = primary;
    ctx.beginPath();
    ctx.ellipse(-s * 0.12, 0, s * 0.88, s * 0.48, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = secondary;
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.fillStyle = secondary;
    ctx.beginPath();
    ctx.ellipse(s * 0.48, 0, s * 0.33, s * 0.37, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(-s * 0.48, -s * 0.28);
    ctx.lineTo(-s * 0.48, s * 0.28);
    ctx.moveTo(-s * 0.12, -s * 0.34);
    ctx.lineTo(-s * 0.12, s * 0.34);
    ctx.stroke();
  }

  // High-contrast carapace rim outline so every insect pops cleanly against the textured garbage floor
  if (skin.rimColor) {
    ctx.strokeStyle = skin.rimColor;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.ellipse(-s * 0.08, 0, s * 0.86, s * 0.48, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Wet chitin specular highlight on every insect carapace
  ctx.fillStyle = skin.sheen || "rgba(255, 240, 220, 0.24)";
  ctx.beginPath();
  ctx.ellipse(-s * 0.14, -s * 0.16, s * 0.38, s * 0.11, -0.15, 0, Math.PI * 2);
  ctx.fill();

  // 3. Twitching antennae (for non-spiders)
  if (species !== "spider") {
    const antTwitch = Math.sin(legPhase * 1.4) * 0.20;
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(s * 0.62, -s * 0.12);
    ctx.quadraticCurveTo(s * 1.08, -s * (0.48 + antTwitch), s * 1.42, -s * (0.28 + antTwitch));
    ctx.moveTo(s * 0.62, s * 0.12);
    ctx.quadraticCurveTo(s * 1.08, s * (0.48 - antTwitch), s * 1.42, s * (0.28 - antTwitch));
    ctx.stroke();
  }

  // 4. Leyenda royal crown crest on carapace
  if (isLegend) {
    ctx.fillStyle = "#fde047";
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.22, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

function computeEffectiveSize(baseSize, points) {
  const pts = Math.max(1, Number(points) || 1);
  // Subtle growth with points so big insects visibly outweigh small ones (1.0x -> 1.42x)
  const mul = Math.min(1.42, 1.0 + Math.sqrt(pts) * 0.028);
  return baseSize * mul;
}

function computeSpeedFromPoints(points) {
  const pts = Math.max(1, Number(points) || 1);
  // Smooth curve: 1pt -> ~48 px/s, 25pt -> ~98 px/s, 100pt -> ~168 px/s, capped at 230 px/s so always catchable
  const speed = 44 + Math.sqrt(pts) * 12.5;
  return Math.max(44, Math.min(230, speed));
}

function normalizeAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function roundRectPath(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function truncateText(ctx, text, maxWidth) {
  const raw = String(text || "");
  if (ctx.measureText(raw).width <= maxWidth) return raw;
  let cut = raw;
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > maxWidth) {
    cut = cut.slice(0, -1);
  }
  return `${cut}…`;
}

function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}
