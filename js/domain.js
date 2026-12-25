/**
 * Pure Standard Mode Domain Logic
 * - Gift categories (Fans, Estrella, Super VIP, Leyenda)
 * - Strictly unique Ranking (#1, #2, #3...) & Top 3 Podium
 * - Priority Queue (gifts first, capped viewer backlog)
 * - StandardViewerSheetPlanner (non-overlapping randomized multi-portrait B&W sheet)
 */

export const GIFT_TIERS = {
  viewer: {
    key: "viewer",
    label: "Espectador",
    minCoins: 0,
    color: "#64748b",
    frameStroke: "#3b2f22",
    isGift: false,
    revealMs: 4200
  },
  small: {
    key: "small",
    label: "Fans",
    minCoins: 1,
    color: "#22d3ee",
    frameStroke: "#0891b2",
    isGift: true,
    revealMs: 5200
  },
  medium: {
    key: "medium",
    label: "Estrella",
    minCoins: 11,
    color: "#f59e0b",
    frameStroke: "#d97706",
    isGift: true,
    revealMs: 6000
  },
  big: {
    key: "big",
    label: "Super VIP",
    minCoins: 31,
    color: "#a855f7",
    frameStroke: "#7e22ce",
    isGift: true,
    revealMs: 6800
  },
  superBig: {
    key: "superBig",
    label: "Leyenda",
    minCoins: 100,
    color: "#fbbf24",
    frameStroke: "#b45309",
    isGift: true,
    revealMs: 7800
  }
};

export function classifyGiftCoins(coins) {
  const value = Math.max(0, Number(coins) || 0);
  if (value >= 100) return GIFT_TIERS.superBig;
  if (value >= 31) return GIFT_TIERS.big;
  if (value >= 11) return GIFT_TIERS.medium;
  if (value >= 1) return GIFT_TIERS.small;
  return GIFT_TIERS.viewer;
}

export class StandardScrollDomain {
  constructor() {
    /** @type {Map<string, {key:string, username:string, avatarUrl:string, totalCoins:number, highestTier:string, joinedAt:number, lastUpdatedAt:number}>} */
    this.participants = new Map();
    /** @type {Array<object>} */
    this.giftQueue = [];
    /** @type {Array<object>} */
    this.viewerQueue = [];
    this.maxViewerQueue = 45;
    this.recentJoinCooldown = new Map();
  }

  reset() {
    this.participants.clear();
    this.giftQueue = [];
    this.viewerQueue = [];
    this.recentJoinCooldown.clear();
  }

  recordViewerJoin({ username, avatarUrl }) {
    const cleanName = sanitizeDisplayName(username);
    if (!cleanName) return null;
    const key = cleanName.toLowerCase();
    const now = Date.now();

    // Prevent duplicate join spam within 25s
    const lastJoin = this.recentJoinCooldown.get(key) || 0;
    const isFreshJoin = now - lastJoin > 25000;
    if (isFreshJoin) {
      this.recentJoinCooldown.set(key, now);
    }

    let entry = this.participants.get(key);
    if (!entry) {
      entry = {
        key,
        username: cleanName,
        avatarUrl: avatarUrl || "",
        totalCoins: 0,
        highestTier: "viewer",
        joinedAt: now,
        lastUpdatedAt: now
      };
      this.participants.set(key, entry);
    } else {
      if (avatarUrl) entry.avatarUrl = avatarUrl;
      entry.lastUpdatedAt = now;
    }

    let queued = false;
    if (isFreshJoin) {
      const alreadyQueued = this.viewerQueue.some((item) => item.key === key);
      if (!alreadyQueued) {
        if (this.viewerQueue.length >= this.maxViewerQueue) {
          this.viewerQueue.shift();
        }
        this.viewerQueue.push({
          id: `v_${now}_${Math.random().toString(36).slice(2, 7)}`,
          key,
          username: cleanName,
          avatarUrl: entry.avatarUrl,
          tier: GIFT_TIERS.viewer,
          coins: 0,
          giftName: "",
          repeatCount: 1,
          createdAt: now
        });
        queued = true;
      }
    }

    return { entry, isFreshJoin, queued };
  }

  recordGift({ username, avatarUrl, coins, giftName, repeatCount }) {
    const cleanName = sanitizeDisplayName(username);
    if (!cleanName) return null;
    const key = cleanName.toLowerCase();
    const now = Date.now();
    const safeCoins = Math.max(1, Math.round(Number(coins) || 1));
    const tier = classifyGiftCoins(safeCoins);

    let entry = this.participants.get(key);
    if (!entry) {
      entry = {
        key,
        username: cleanName,
        avatarUrl: avatarUrl || "",
        totalCoins: safeCoins,
        highestTier: tier.key,
        joinedAt: now,
        lastUpdatedAt: now
      };
      this.participants.set(key, entry);
    } else {
      entry.totalCoins += safeCoins;
      if (avatarUrl) entry.avatarUrl = avatarUrl;
      if (tierPriority(tier.key) > tierPriority(entry.highestTier)) {
        entry.highestTier = tier.key;
      }
      entry.lastUpdatedAt = now;
    }

    // Remove pending free-viewer drawing for this user since they get a color gift portrait
    this.viewerQueue = this.viewerQueue.filter((item) => item.key !== key);

    const job = {
      id: `g_${now}_${Math.random().toString(36).slice(2, 7)}`,
      key,
      username: cleanName,
      avatarUrl: entry.avatarUrl,
      tier,
      coins: safeCoins,
      giftName: giftName || "Regalo",
      repeatCount: Math.max(1, Number(repeatCount) || 1),
      createdAt: now
    };

    // Priority insert: higher coin gifts move ahead of smaller ones
    const insertIdx = this.giftQueue.findIndex((existing) => existing.coins < job.coins);
    if (insertIdx === -1) {
      this.giftQueue.push(job);
    } else {
      this.giftQueue.splice(insertIdx, 0, job);
    }

    return { entry, job, tier };
  }

  popNextJob() {
    if (this.giftQueue.length > 0) {
      return this.giftQueue.shift();
    }
    if (this.viewerQueue.length > 0) {
      return this.viewerQueue.shift();
    }
    return null;
  }

  getQueueCounts() {
    return {
      gifts: this.giftQueue.length,
      viewers: this.viewerQueue.length
    };
  }

  /**
   * Returns strictly unique ranked list: #1, #2, #3...
   */
  getRankedParticipants() {
    const list = Array.from(this.participants.values());
    list.sort((a, b) => {
      if (b.totalCoins !== a.totalCoins) return b.totalCoins - a.totalCoins;
      return a.joinedAt - b.joinedAt;
    });
    return list.map((item, idx) => ({
      ...item,
      rank: idx + 1
    }));
  }

  getTop3Podium() {
    return this.getRankedParticipants()
      .filter((p) => p.totalCoins > 0)
      .slice(0, 3);
  }
}

function tierPriority(tierKey) {
  switch (tierKey) {
    case "superBig": return 4;
    case "big": return 3;
    case "medium": return 2;
    case "small": return 1;
    default: return 0;
  }
}

function sanitizeDisplayName(raw) {
  return String(raw || "")
    .trim()
    .replace(/^@+/, "")
    .slice(0, 28);
}

/* =========================================================
   StandardViewerSheetPlanner (Ported from Swift MysticCore)
   ========================================================= */
export const StandardViewerSheetPlanner = {
  marginLeft: 0.045,
  marginRight: 0.045,
  marginTop: 0.095,
  marginBottom: 0.045,
  primaryMinWidth: 0.28,
  primaryMaxWidth: 0.43,
  fallbackMinWidth: 0.24,
  fallbackMaxWidth: 0.31,
  signatureBandRatioOfWidth: 0.24,
  minSignatureBandHeight: 0.042,
  collisionPadding: 0.015,

  nextPlacement(existing, sheetAspectRatio = 496 / 281, randomUnit = Math.random) {
    const aspect = Math.max(0.2, Math.min(3.0, sheetAspectRatio));
    const widthScale = aspect < 1.0 ? aspect : 1.0;
    const pMinW = this.primaryMinWidth * widthScale;
    const pMaxW = this.primaryMaxWidth * widthScale;
    const fMinW = this.fallbackMinWidth * widthScale;
    const fMaxW = this.fallbackMaxWidth * widthScale;

    // Phase 1: Organic randomized search
    const hit1 = this._randomSearch(existing, aspect, pMinW, pMaxW, 80, randomUnit);
    if (hit1) return hit1;

    // Phase 2: Slightly smaller fallback
    const hit2 = this._randomSearch(existing, aspect, fMinW, fMaxW, 50, randomUnit);
    if (hit2) return hit2;

    // Phase 3: Deterministic grid scan before declaring sheet full
    const gridWidth = fMinW;
    const portraitH = gridWidth / aspect;
    const sigH = Math.max(this.minSignatureBandHeight, (gridWidth * this.signatureBandRatioOfWidth) / aspect);
    const totalH = portraitH + sigH;

    const minX = this.marginLeft;
    const maxX = 1.0 - this.marginRight - gridWidth;
    const minY = this.marginTop;
    const maxY = 1.0 - this.marginBottom - totalH;
    if (maxX < minX || maxY < minY) return null;

    const cols = aspect < 0.55 ? 14 : aspect < 1.0 ? 10 : 7;
    const rows = aspect < 0.55 ? 5 : aspect < 1.0 ? 7 : 10;
    const candidates = [];

    for (let r = 0; r < rows; r++) {
      const fy = r / Math.max(1, rows - 1);
      const y = minY + fy * (maxY - minY);
      for (let c = 0; c < cols; c++) {
        const fx = c / Math.max(1, cols - 1);
        const x = minX + fx * (maxX - minX);
        const rect = { x, y, width: gridWidth, height: totalH };
        if (this._isFree(rect, existing)) {
          candidates.push({
            normCenterX: x + gridWidth * 0.5,
            normCenterY: y + portraitH * 0.5,
            normWidth: gridWidth,
            normPortraitHeight: portraitH,
            normSignatureHeight: sigH,
            occupiedRect: rect
          });
        }
      }
    }

    if (candidates.length === 0) return null;
    const idx = Math.min(candidates.length - 1, Math.max(0, Math.floor(randomUnit() * candidates.length)));
    return candidates[idx];
  },

  _randomSearch(existing, aspect, minW, maxW, attempts, randomUnit) {
    for (let i = 0; i < attempts; i++) {
      const w = minW + (maxW - minW) * clampUnit(randomUnit());
      const portraitH = w / aspect;
      const sigH = Math.max(this.minSignatureBandHeight, (w * this.signatureBandRatioOfWidth) / aspect);
      const totalH = portraitH + sigH;

      const minX = this.marginLeft;
      const maxX = 1.0 - this.marginRight - w;
      const minY = this.marginTop;
      const maxY = 1.0 - this.marginBottom - totalH;
      if (maxX < minX || maxY < minY) continue;

      const x = minX + (maxX - minX) * clampUnit(randomUnit());
      const y = minY + (maxY - minY) * clampUnit(randomUnit());
      const rect = { x, y, width: w, height: totalH };

      if (this._isFree(rect, existing)) {
        return {
          normCenterX: x + w * 0.5,
          normCenterY: y + portraitH * 0.5,
          normWidth: w,
          normPortraitHeight: portraitH,
          normSignatureHeight: sigH,
          occupiedRect: rect
        };
      }
    }
    return null;
  },

  _isFree(candidate, existing) {
    const inside =
      candidate.x >= this.marginLeft - 1e-6 &&
      candidate.x + candidate.width <= 1.0 - this.marginRight + 1e-6 &&
      candidate.y >= this.marginTop - 1e-6 &&
      candidate.y + candidate.height <= 1.0 - this.marginBottom + 1e-6;
    if (!inside) return false;

    const p = this.collisionPadding;
    for (const slot of existing) {
      const o = slot.occupiedRect;
      const hit =
        candidate.x - p < o.x + o.width &&
        candidate.x + candidate.width + p > o.x &&
        candidate.y - p < o.y + o.height &&
        candidate.y + candidate.height + p > o.y;
      if (hit) return false;
    }
    return true;
  }
};

function clampUnit(raw) {
  return Math.max(0, Math.min(0.999999, Number(raw) || 0));
}
