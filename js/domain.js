/**
 * Pure Standard Mode Domain Logic
 * - Gift categories (Fans, Estrella, Super VIP, Leyenda)
 * - Strictly unique Ranking (#1, #2, #3...) scored by Gifts + Likes + Comments
 * - Standard Mode Top Gifters Podium Carousel (tier priority, streak count, TTL)
 * - Live Likes & Comments counters + Round Countdown Timer
 * - Priority Queue (gifts first, capped viewer backlog)
 * - StandardViewerSheetPlanner (non-overlapping randomized multi-portrait B&W sheet)
 */

export const GIFT_TIERS = {
  viewer: {
    key: "viewer",
    label: "Espectador",
    priority: 0,
    minCoins: 0,
    color: "#64748b",
    frameStroke: "#3b2f22",
    ringGlow: "#22e5ff",
    sigColor: "#292524",
    isGift: false,
    revealMs: 1800
  },
  small: {
    key: "small",
    label: "Fans",
    priority: 1,
    minCoins: 1,
    color: "#00f5d4",
    frameStroke: "#0891b2",
    ringGlow: "#00f5d4",
    sigColor: "#4a2518",
    isGift: true,
    revealMs: 1900
  },
  medium: {
    key: "medium",
    label: "VIP",
    priority: 2,
    minCoins: 21,
    color: "#ff1e56",
    frameStroke: "#e11d48",
    ringGlow: "#ff1e56",
    sigColor: "#8c3412",
    isGift: true,
    revealMs: 2400
  },
  big: {
    key: "big",
    label: "Super VIP",
    priority: 3,
    minCoins: 41,
    color: "#d946ef",
    frameStroke: "#9333ea",
    ringGlow: "#d946ef",
    sigColor: "#8a5600",
    isGift: true,
    revealMs: 2400
  },
  superBig: {
    key: "superBig",
    label: "Leyenda",
    priority: 4,
    minCoins: 100,
    color: "#fde047",
    frameStroke: "#b45309",
    ringGlow: "#fde047",
    sigColor: "#b45309",
    isGift: true,
    revealMs: 2400
  }
};

export const NORMAL_PODIUM_TTL_MS = 180000; // 3 minutes
export const SUPER_BIG_PODIUM_TTL_MS = 300000; // 5 minutes
export const DEFAULT_ROUND_SECONDS = 180; // 03:00 round timer (matches desktop RankingRules.leaderboardResetMs)
export const MAX_RANKING_ENTRIES = 50;

/**
 * Per-category cooldown rules (ported from GiftCategoryControlsConfig.swift,
 * with 7s cooldown for Category 1 "small / Fans" per user request).
 */
export const GIFT_CATEGORY_RULES = {
  small: { cooldownEnabled: true, cooldownMs: 7000, baseHoldMs: 2000 },
  medium: { cooldownEnabled: false, cooldownMs: 10000, baseHoldMs: 4500 },
  big: { cooldownEnabled: false, cooldownMs: 10000, baseHoldMs: 7500 },
  superBig: { cooldownEnabled: false, cooldownMs: 10000, baseHoldMs: 11000 },
  viewer: { cooldownEnabled: false, cooldownMs: 0, baseHoldMs: 0 }
};

/**
 * Port of GiftPortraitCooldownTracker (GiftCategoryControlsConfig.swift):
 * Starts cooldown AFTER a portrait finishes drawing while blocking duplicate
 * same-category portraits already waiting or in-flight.
 */
export class GiftPortraitCooldownTracker {
  constructor() {
    this.inFlightKeys = new Set();
    this.lastFinishedAtMs = new Map();
  }

  shouldAcceptAndTrack(userKey, categoryKey, nowMs) {
    if (categoryKey === "viewer") return true;
    const rule = GIFT_CATEGORY_RULES[categoryKey];
    if (!rule || !rule.cooldownEnabled || rule.cooldownMs <= 0) return true;

    const normUser = String(userKey || "").trim().toLowerCase();
    if (!normUser) return true;
    const key = `${normUser}|${categoryKey}`;

    if (this.inFlightKeys.has(key)) return false;
    const finishedAt = this.lastFinishedAtMs.get(key);
    if (finishedAt !== undefined && nowMs - finishedAt < rule.cooldownMs) {
      return false;
    }

    this.inFlightKeys.add(key);
    return true;
  }

  markPortraitFinished(userKey, categoryKey, nowMs) {
    const normUser = String(userKey || "").trim().toLowerCase();
    if (!normUser || categoryKey === "viewer") return;

    const prefix = `${normUser}|`;
    for (const k of Array.from(this.inFlightKeys)) {
      if (k.startsWith(prefix)) this.inFlightKeys.delete(k);
    }

    this.lastFinishedAtMs.set(`${prefix}${categoryKey}`, nowMs);
    if (this.lastFinishedAtMs.size > 500) {
      const cutoff = nowMs - 300000;
      for (const [k, ts] of this.lastFinishedAtMs.entries()) {
        if (ts < cutoff) this.lastFinishedAtMs.delete(k);
      }
    }
  }

  reset() {
    this.inFlightKeys.clear();
    this.lastFinishedAtMs.clear();
  }
}

export function classifyGiftCoins(coins) {
  const value = Math.max(0, Number(coins) || 0);
  if (value >= 100) return GIFT_TIERS.superBig;
  if (value >= 41) return GIFT_TIERS.big;
  if (value >= 21) return GIFT_TIERS.medium;
  if (value >= 1) return GIFT_TIERS.small;
  return GIFT_TIERS.viewer;
}

export class StandardScrollDomain {
  constructor() {
    /** @type {Map<string, object>} */
    this.participants = new Map();
    /** @type {Array<object>} */
    this.topGifters = [];
    /** @type {Array<object>} */
    this.rewardQueue = [];
    /** @type {Array<object>} */
    this.giftQueue = [];
    /** @type {Array<object>} */
    this.viewerQueue = [];
    this.maxViewerQueue = 45;
    this.maxPodiumCount = 25;
    this.recentJoinCooldown = new Map();
    this.giftCooldownTracker = new GiftPortraitCooldownTracker();

    // Live engagement counters
    this.totalLikes = 0;
    this.totalComments = 0;

    // Round countdown timer (03:00 default) + Standard Mode Recap Hold
    this.roundDurationSec = DEFAULT_ROUND_SECONDS;
    this.remainingSeconds = DEFAULT_ROUND_SECONDS;
    this.recapHold = false;
  }

  reset() {
    this.participants.clear();
    this.topGifters = [];
    this.rewardQueue = [];
    this.giftQueue = [];
    this.viewerQueue = [];
    this.recentJoinCooldown.clear();
    this.giftCooldownTracker.reset();
    this.totalLikes = 0;
    this.totalComments = 0;
    this.remainingSeconds = this.roundDurationSec;
    this.recapHold = false;
  }

  /**
   * Ticks the 03:00 countdown timer. Returns true on the exact tick it reaches 00:00.
   */
  tickTimer(dtSec) {
    if (this.recapHold) return false;
    this.remainingSeconds -= dtSec;
    if (this.remainingSeconds <= 0) {
      this.remainingSeconds = 0;
      return true;
    }
    return false;
  }

  /**
   * Triggered when the 03:00 round timer expires (exact port of LiveScrollEngine.resetRound):
   * - Queues Top #1, #2, #3 full-sheet color showcase rewards
   * - Queues Ranks #4..#10 shared multi-portrait color sheet
   * - Removes non-interacting viewers (likes=0, comments=0, gifts=0, points<=1) from the ranking
   * - Carries over actively interacting viewers reset to 1 pt (if they don't interact in the
   *   next round, they'll be removed on the following reset; if anyone interacts via comment,
   *   taps/likes, or gifts, they are immediately added back!)
   */
  triggerRoundEndRecap() {
    const ranked = this.getRankedParticipants();
    const eligible = ranked.slice(0, 10);
    const now = Date.now();

    if (eligible.length > 0) {
      this.recapHold = true;
      for (const p of eligible) {
        const isTop3 = p.rank <= 3;
        const rewardTier = isTop3
          ? (p.rank === 1 ? GIFT_TIERS.superBig : (p.rank === 2 ? GIFT_TIERS.big : GIFT_TIERS.medium))
          : GIFT_TIERS.small;
        this.rewardQueue.push({
          id: `r_${p.rank}_${now}_${Math.random().toString(36).slice(2, 6)}`,
          key: p.key,
          username: p.username,
          avatarUrl: p.avatarUrl,
          avatarUrls: p.avatarUrls || (p.avatarUrl ? [p.avatarUrl] : []),
          tier: rewardTier,
          coins: p.totalCoins,
          points: p.totalPoints,
          giftName: isTop3 ? `TOP #${p.rank}` : `TOP #4–#10`,
          giftIconUrl: "",
          repeatCount: 1,
          isRewardJob: true,
          isTop3Reward: isTop3,
          isRank4to10Reward: !isTop3,
          rewardRank: p.rank,
          createdAt: now
        });
      }
    }

    // Carry over only actively interacting viewers (reset to 1 pt); remove all non-interacting viewers
    const carriedOver = new Map();
    for (const p of ranked) {
      const didInteract = p.likes > 0 || p.comments > 0 || p.gifts > 0 || p.totalPoints > 1;
      if (!didInteract) continue;
      carriedOver.set(p.key, {
        key: p.key,
        username: p.username,
        avatarUrl: p.avatarUrl,
        avatarUrls: p.avatarUrls || [],
        totalCoins: 0,
        totalPoints: 1,
        likes: 0,
        comments: 0,
        gifts: 0,
        highestTier: "viewer",
        eliminated: false,
        respawnTapsAccum: 0,
        joinedAt: now,
        lastUpdatedAt: now
      });
    }

    this.participants = carriedOver;
    this.totalLikes = 0;
    this.totalComments = 0;
    if (!this.recapHold) {
      this.remainingSeconds = this.roundDurationSec;
    }
    return { eligibleCount: eligible.length, top10: eligible };
  }

  checkReleaseRecapHold(hasActiveRewardDraw) {
    if (this.recapHold && this.rewardQueue.length === 0 && !hasActiveRewardDraw) {
      this.recapHold = false;
      this.remainingSeconds = this.roundDurationSec;
      return true;
    }
    return false;
  }

  getFormattedTimer() {
    const clamped = Math.max(0, Math.ceil(this.remainingSeconds));
    const mins = Math.floor(clamped / 60);
    const secs = clamped % 60;
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }

  _upsertParticipant({ username, avatarUrl, avatarUrls }) {
    const cleanName = sanitizeDisplayName(username);
    if (!cleanName) return null;
    const key = cleanName.toLowerCase();
    const now = Date.now();
    const safeUrls = Array.isArray(avatarUrls) ? avatarUrls.filter(Boolean) : [];

    let entry = this.participants.get(key);
    if (!entry) {
      entry = {
        key,
        username: cleanName,
        avatarUrl: avatarUrl || safeUrls[0] || "",
        avatarUrls: safeUrls.length > 0 ? safeUrls : (avatarUrl ? [avatarUrl] : []),
        totalCoins: 0,
        totalPoints: 0,
        likes: 0,
        comments: 0,
        gifts: 0,
        highestTier: "viewer",
        eliminated: false,
        respawnTapsAccum: 0,
        joinedAt: now,
        lastUpdatedAt: now
      };
      this.participants.set(key, entry);
    } else {
      if (avatarUrl) entry.avatarUrl = avatarUrl;
      if (safeUrls.length > 0) entry.avatarUrls = safeUrls;
      entry.lastUpdatedAt = now;
    }
    return entry;
  }

  recordViewerJoin({ username, avatarUrl, avatarUrls }) {
    const entry = this._upsertParticipant({ username, avatarUrl, avatarUrls });
    if (!entry) return null;

    const now = Date.now();
    const lastJoin = this.recentJoinCooldown.get(entry.key) || 0;
    const isFreshJoin = now - lastJoin > 25000;
    if (isFreshJoin) {
      this.recentJoinCooldown.set(entry.key, now);
      // Do not revive an eliminated insect via join; only active users receive join points
      if (!entry.eliminated) {
        entry.totalPoints += 1;
      }
    }

    let queued = false;
    if (isFreshJoin) {
      const alreadyQueued = this.viewerQueue.some((item) => item.key === entry.key);
      if (!alreadyQueued) {
        if (this.viewerQueue.length >= this.maxViewerQueue) {
          this.viewerQueue.shift();
        }
        this.viewerQueue.push({
          id: `v_${now}_${Math.random().toString(36).slice(2, 7)}`,
          key: entry.key,
          username: entry.username,
          avatarUrl: entry.avatarUrl,
          avatarUrls: entry.avatarUrls,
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

  recordLike({ username, avatarUrl, avatarUrls, likeCount, totalLikeCount }) {
    const safeDelta = Math.max(1, Number(likeCount) || 1);
    if (totalLikeCount && totalLikeCount > this.totalLikes) {
      this.totalLikes = totalLikeCount;
    } else {
      this.totalLikes += safeDelta;
    }

    let respawned = false;
    const entry = this._upsertParticipant({ username, avatarUrl, avatarUrls });
    if (entry) {
      entry.likes += safeDelta;
      if (entry.eliminated) {
        // Eliminated insects respawn after 50 taps
        entry.respawnTapsAccum = (entry.respawnTapsAccum || 0) + safeDelta;
        if (entry.respawnTapsAccum >= 50) {
          entry.eliminated = false;
          entry.respawnTapsAccum = 0;
          entry.totalPoints = Math.max(10, Math.round(safeDelta * 0.25) + 10);
          respawned = true;
        }
      } else {
        entry.totalPoints += Math.max(1, Math.round(safeDelta * 0.25));
      }
    }
    return { entry, totalLikes: this.totalLikes, respawned };
  }

  recordComment({ username, avatarUrl, avatarUrls }) {
    this.totalComments += 1;
    const entry = this._upsertParticipant({ username, avatarUrl, avatarUrls });
    if (entry && !entry.eliminated) {
      entry.comments += 1;
      entry.totalPoints += 2;
    }
    return { entry, totalComments: this.totalComments };
  }

  recordGift({ username, avatarUrl, avatarUrls, coins, giftName, giftIconUrl, repeatCount, isPaused = false, enqueuePortrait = true }) {
    const entry = this._upsertParticipant({ username, avatarUrl, avatarUrls });
    if (!entry) return null;

    const now = Date.now();
    const safeCoins = Math.max(1, Math.round(Number(coins) || 1));
    const safeRepeat = Math.max(1, Number(repeatCount) || 1);
    const tier = classifyGiftCoins(safeCoins);

    // Gifts always revive an eliminated insect & immediately boost points/health
    const respawned = Boolean(entry.eliminated);
    if (entry.eliminated) {
      entry.eliminated = false;
      entry.respawnTapsAccum = 0;
    }

    entry.gifts += safeRepeat;
    entry.totalCoins += safeCoins;
    entry.totalPoints += safeCoins * 10;
    if (tierPriority(tier.key) > tierPriority(entry.highestTier)) {
      entry.highestTier = tier.key;
    }

    // Update Standard Mode Top Gifters Podium Carousel (always updates streak & timer)
    this._upsertTopGifter({
      entry,
      tier,
      giftName: giftName || "Regalo",
      giftIconUrl: giftIconUrl || "",
      quantity: safeRepeat,
      nowMs: now,
      isPaused
    });

    if (!enqueuePortrait) {
      return { entry, job: null, tier, acceptedPortrait: false, merged: false, respawned };
    }

    // Desktop PortraitQueue strategy: if this user ALREADY has a pending gift job in queue,
    // merge their coins/quantity into that single job and auto-upgrade their tier & priority!
    const existingIdx = this.giftQueue.findIndex((item) => item.key === entry.key);
    if (existingIdx !== -1) {
      const existing = this.giftQueue.splice(existingIdx, 1)[0];
      existing.coins += safeCoins;
      existing.repeatCount += safeRepeat;
      if (entry.avatarUrl) existing.avatarUrl = entry.avatarUrl;
      if (entry.avatarUrls?.length) existing.avatarUrls = entry.avatarUrls;

      let bestTier = classifyGiftCoins(existing.coins);
      if (tier.priority > bestTier.priority) bestTier = tier;
      if (existing.tier.priority > bestTier.priority) bestTier = existing.tier;
      existing.tier = bestTier;

      if (safeCoins >= (existing.leadGiftCoins || 0)) {
        existing.leadGiftCoins = safeCoins;
        existing.giftName = giftName || existing.giftName;
        if (giftIconUrl) existing.giftIconUrl = giftIconUrl;
      }

      const insertIdx = this.giftQueue.findIndex((other) => other.coins < existing.coins);
      if (insertIdx === -1) {
        this.giftQueue.push(existing);
      } else {
        this.giftQueue.splice(insertIdx, 0, existing);
      }
      return { entry, job: existing, tier: bestTier, acceptedPortrait: true, merged: true };
    }

    // Enforce desktop GiftPortraitCooldownTracker (7s cooldown for Category 1 "small / Fans")
    const acceptedPortrait = this.giftCooldownTracker.shouldAcceptAndTrack(entry.key, tier.key, now);

    const job = {
      id: `g_${now}_${Math.random().toString(36).slice(2, 7)}`,
      key: entry.key,
      username: entry.username,
      avatarUrl: entry.avatarUrl,
      avatarUrls: entry.avatarUrls,
      tier,
      coins: safeCoins,
      leadGiftCoins: safeCoins,
      giftName: giftName || "Regalo",
      giftIconUrl: giftIconUrl || "",
      repeatCount: safeRepeat,
      createdAt: now
    };

    if (acceptedPortrait) {
      // Remove pending free-viewer drawing for this user since they get a color gift portrait
      this.viewerQueue = this.viewerQueue.filter((item) => item.key !== entry.key);

      // Priority insert: higher coin gifts move ahead of smaller ones
      const insertIdx = this.giftQueue.findIndex((existing) => existing.coins < job.coins);
      if (insertIdx === -1) {
        this.giftQueue.push(job);
      } else {
        this.giftQueue.splice(insertIdx, 0, job);
      }
    }

    return { entry, job, tier, acceptedPortrait, merged: false };
  }

  markGiftPortraitFinished(userKey, categoryKey) {
    this.giftCooldownTracker.markPortraitFinished(userKey, categoryKey, Date.now());
  }

  /**
   * Exact port of desktop queueSpeedBoost & effectiveDrawSpeed (MysticAppStore+Choreography.swift)
   */
  getQueueSpeedBoost() {
    const premPending = this.giftQueue.length;
    const totalPending = premPending + this.viewerQueue.length;
    const totalBoost = totalPending <= 2 ? 1.0 : Math.min(3.2, 1.0 + (totalPending - 2) * 0.14);
    const premBoost = premPending <= 2 ? 1.0 : Math.min(4.2, 1.0 + (premPending - 2) * 0.24);
    return Math.min(8.0, Math.max(1.0, Math.max(totalBoost, premBoost)));
  }

  getEffectiveHoldMs(categoryKey) {
    const rule = GIFT_CATEGORY_RULES[categoryKey];
    const baseMs = rule ? rule.baseHoldMs : 0;
    const boost = this.getQueueSpeedBoost();
    if (baseMs <= 0) {
      return Math.max(120, Math.round(600 / boost));
    }
    const floors = { viewer: 0, small: 350, medium: 550, big: 750, superBig: 950 };
    const floorMs = floors[categoryKey] ?? 350;
    return Math.max(floorMs, Math.round(baseMs / boost));
  }

  _upsertTopGifter({ entry, tier, giftName, giftIconUrl, quantity, nowMs, isPaused }) {
    const key = entry.key;
    const existing = this.topGifters.find((g) => g.key === key);
    this.topGifters = this.topGifters.filter((g) => g.key !== key);

    while (this.topGifters.length >= this.maxPodiumCount) {
      let evictIdx = -1;
      for (let i = this.topGifters.length - 1; i >= 0; i--) {
        if (this.topGifters[i].category !== "superBig") {
          evictIdx = i;
          break;
        }
      }
      if (evictIdx >= 0) {
        this.topGifters.splice(evictIdx, 1);
      } else {
        this.topGifters.pop();
      }
    }

    const incomingPri = tier.priority;
    const existingPri = existing ? tierPriority(existing.category) : 0;
    const bestCategory = existingPri > incomingPri ? existing.category : tier.key;
    const resolvedGiftName = existingPri > incomingPri ? existing.giftName : giftName;
    const resolvedGiftIcon = existingPri > incomingPri ? existing.giftIconUrl : (giftIconUrl || existing?.giftIconUrl || "");
    const ttlMs = bestCategory === "superBig" ? SUPER_BIG_PODIUM_TTL_MS : NORMAL_PODIUM_TTL_MS;

    this.topGifters.push({
      key,
      username: entry.username,
      avatarUrl: entry.avatarUrl || existing?.avatarUrl || "",
      category: bestCategory,
      giftName: resolvedGiftName,
      giftIconUrl: resolvedGiftIcon,
      giftStreakCount: (existing?.giftStreakCount || 0) + Math.max(1, quantity),
      updatedAtMs: nowMs,
      remainingMs: ttlMs,
      expiresAtMs: isPaused ? null : nowMs + ttlMs
    });

    this.topGifters.sort((a, b) => {
      const aPri = tierPriority(a.category);
      const bPri = tierPriority(b.category);
      if (aPri !== bPri) return bPri - aPri;
      return b.updatedAtMs - a.updatedAtMs;
    });
  }

  pauseTopGifterTimers(nowMs) {
    for (const g of this.topGifters) {
      if (g.expiresAtMs !== null) {
        g.remainingMs = Math.max(250, g.expiresAtMs - nowMs);
        g.expiresAtMs = null;
      }
    }
  }

  resumeTopGifterTimers(nowMs) {
    for (const g of this.topGifters) {
      if (g.expiresAtMs === null) {
        const fallback = g.category === "superBig" ? SUPER_BIG_PODIUM_TTL_MS : NORMAL_PODIUM_TTL_MS;
        const ms = Math.max(250, g.remainingMs > 0 ? g.remainingMs : fallback);
        g.expiresAtMs = nowMs + ms;
      }
    }
  }

  pruneExpiredTopGifters(nowMs) {
    const before = this.topGifters.length;
    if (before === 0) return false;
    this.topGifters = this.topGifters.filter((g) => g.expiresAtMs === null || nowMs < g.expiresAtMs);
    return this.topGifters.length !== before;
  }

  popNextJob() {
    // Round-end Top #1..#10 rewards draw first, then gifts, then free viewers
    if (this.rewardQueue.length > 0) {
      return this.rewardQueue.shift();
    }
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
      gifts: this.giftQueue.length + this.rewardQueue.length,
      viewers: this.viewerQueue.length
    };
  }

  /**
   * Insect Survival: Single source of truth for Points === Health.
   * Uses balanced scaled damage (0.25 pts/tap for 1-pt insects, scaling smoothly with points)
   * unless a customDamage override is passed.
   * When points reach 0, immediately marks the participant as eliminated (can respawn after 50 taps).
   */
  applyInsectHit(userKey, customDamage = null) {
    const key = String(userKey || "").trim().toLowerCase();
    const entry = this.participants.get(key);
    if (!entry || entry.eliminated || entry.totalPoints <= 0) {
      return { hit: false, actualDamage: 0, remainingPoints: 0, eliminated: true, entry: null };
    }

    const baseDamage = customDamage === null
      ? computeScaledInsectDamage(entry.totalPoints)
      : Math.max(0.25, Number(customDamage) || 0.25);
    const actualDamage = roundPoints(Math.min(entry.totalPoints, baseDamage));
    entry.totalPoints = roundPoints(Math.max(0, entry.totalPoints - actualDamage));
    entry.lastUpdatedAt = Date.now();

    let eliminated = false;
    if (entry.totalPoints <= 0.001) {
      entry.totalPoints = 0;
      entry.eliminated = true;
      entry.respawnTapsAccum = 0;
      eliminated = true;
    }

    return {
      hit: true,
      actualDamage,
      remainingPoints: entry.totalPoints,
      eliminated,
      entry
    };
  }

  /**
   * Insect Survival Predation: Big insect eats an unprotected smaller insect.
   * Transfers the prey's points to the predator and marks the prey eliminated (can respawn after 50 taps).
   */
  consumeInsect(predatorKey, preyKey) {
    const pKey = String(predatorKey || "").trim().toLowerCase();
    const vKey = String(preyKey || "").trim().toLowerCase();
    if (!pKey || !vKey || pKey === vKey) return null;

    const predator = this.participants.get(pKey);
    const prey = this.participants.get(vKey);
    if (!predator || !prey || predator.eliminated || prey.eliminated || predator.totalPoints <= 0 || prey.totalPoints <= 0) {
      return null;
    }

    const gained = roundPoints(prey.totalPoints);
    predator.totalPoints = roundPoints(predator.totalPoints + gained);
    predator.lastUpdatedAt = Date.now();

    prey.totalPoints = 0;
    prey.eliminated = true;
    prey.respawnTapsAccum = 0;
    prey.lastUpdatedAt = Date.now();

    return { predator, prey, gained };
  }

  /**
   * Returns strictly unique ranked list: #1, #2, #3... (only active participants with points > 0, matching desktop)
   */
  getRankedParticipants() {
    const list = Array.from(this.participants.values()).filter((p) => !p.eliminated && p.totalPoints > 0);
    list.sort((a, b) => {
      if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
      return a.lastUpdatedAt - b.lastUpdatedAt;
    });
    return list.map((item, idx) => ({
      ...item,
      rank: idx + 1
    }));
  }
}

/**
 * Balanced Insect Survival tap damage curve:
 * - <= 1 pt: 0.25 dmg/tap (4 taps to eliminate a fresh 1-pt joiner)
 * - > 1 pt: ~28% of current points per tap, cleanly rounded so taps-to-kill scales smoothly:
 *   1 pt -> 4 taps | 10 pts -> 11 taps | 100 pts -> 18 taps | 1,000 pts -> 25 taps | 5,000 pts -> 30 taps
 */
export function computeScaledInsectDamage(points) {
  const pts = Number(points) || 0;
  if (pts <= 1) return 0.25;
  const raw = pts * 0.28;
  if (pts <= 10) return Math.max(0.25, Math.round(raw * 4) / 4);
  if (pts <= 25) return Math.max(0.5, Math.round(raw * 2) / 2);
  return Math.max(1, Math.round(raw));
}

export function roundPoints(val) {
  return Math.round((Number(val) || 0) * 100) / 100;
}

export function formatPoints(num) {
  const n = Math.max(0, roundPoints(num));
  if (n >= 1000000) return `${(n / 1000000).toFixed(1)}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}K`;
  if (Number.isInteger(n)) return String(n);
  return n.toFixed(2).replace(/\.?0+$/, "");
}

function tierPriority(tierKey) {
  return GIFT_TIERS[tierKey]?.priority ?? 0;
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
  marginTop: 0.11,
  marginBottom: 0.045,
  primaryMinWidth: 0.28,
  primaryMaxWidth: 0.43,
  fallbackMinWidth: 0.24,
  fallbackMaxWidth: 0.31,
  signatureBandRatioOfWidth: 0.24,
  minSignatureBandHeight: 0.042,
  collisionPadding: 0.015,

  nextPlacement(existing, sheetAspectRatio = 496 / 281, widthScaleOverride = 1.0, randomUnit = Math.random) {
    const aspect = Math.max(0.2, Math.min(3.0, sheetAspectRatio));
    const aspectScale = aspect < 1.0 ? aspect : 1.0;
    const widthScale = Math.max(0.35, Math.min(1.0, Number(widthScaleOverride) || 1.0)) * aspectScale;
    const pMinW = this.primaryMinWidth * widthScale;
    const pMaxW = this.primaryMaxWidth * widthScale;
    const fMinW = this.fallbackMinWidth * widthScale;
    const fMaxW = this.fallbackMaxWidth * widthScale;

    const hit1 = this._randomSearch(existing, aspect, pMinW, pMaxW, 80, randomUnit);
    if (hit1) return hit1;

    const hit2 = this._randomSearch(existing, aspect, fMinW, fMaxW, 50, randomUnit);
    if (hit2) return hit2;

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
