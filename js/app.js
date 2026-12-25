import { loadCredentialsState, saveCredentials, removeSavedProfile, normalizeUsername } from "./storage.js?v=4";
import { StandardScrollDomain, StandardViewerSheetPlanner, GIFT_TIERS } from "./domain.js?v=4";
import { EulerTikTokClient } from "./eulerClient.js?v=4";
import { preparePortraitCanvas } from "./sketchProcessor.js?v=4";
import { AudioController } from "./audio.js?v=4";

// Calibrated pencil tip coordinates inside assets/artist-hand.png (540x360 natural ratio)
const HAND_TIP_NORM_X = 27 / 540;
const HAND_TIP_NORM_Y = 297 / 360;

class MysticStandardWebApp {
  constructor() {
    // DOM References
    this.stageEl = document.getElementById("stage");
    this.giftFlashEl = document.getElementById("gift-flash");
    this.podiumEmptyBannerEl = document.getElementById("podium-empty-banner");
    this.podiumCarouselEl = document.getElementById("podium-carousel");
    this.podiumTrackEl = document.getElementById("podium-track");

    this.rankingPanelEl = document.getElementById("ranking-panel");
    this.rankingViewportEl = document.getElementById("ranking-viewport");
    this.rankingListEl = document.getElementById("ranking-list");
    this.rankingEmptyEl = document.getElementById("ranking-empty");
    this.rankingCountEl = document.getElementById("ranking-count");

    // Timer + Likes & Comments Counters
    this.timerPillEl = document.getElementById("timer-pill");
    this.timerTextEl = document.getElementById("timer-text");
    this.likesCountEl = document.getElementById("likes-count");
    this.commentsCountEl = document.getElementById("comments-count");

    this.paperSheetEl = document.getElementById("paper-sheet");
    this.paperCanvas = document.getElementById("paper-canvas");
    this.paperCtx = this.paperCanvas.getContext("2d");
    this.canvasIdleHintEl = document.getElementById("canvas-idle-hint");
    this.canvasIdleTextEl = document.getElementById("canvas-idle-text");

    this.queueGiftsCountEl = document.getElementById("queue-gifts-count");
    this.queueViewersCountEl = document.getElementById("queue-viewers-count");

    this.joinCueLayerEl = document.getElementById("join-cue-layer");
    this.artistHandImgEl = document.getElementById("artist-hand-img");

    this.shoutoutBannerEl = document.getElementById("shoutout-banner");
    this.shoutoutTierEl = document.getElementById("shoutout-tier");
    this.shoutoutUserEl = document.getElementById("shoutout-user");
    this.shoutoutGiftEl = document.getElementById("shoutout-gift");

    // Control Bar & Drawer
    this.btnPlayPause = document.getElementById("btn-play-pause");
    this.playPauseIconEl = document.getElementById("play-pause-icon");
    this.playPauseLabelEl = document.getElementById("play-pause-label");
    this.btnConnectToggle = document.getElementById("btn-connect-toggle");
    this.connectBtnLabelEl = document.getElementById("connect-btn-label");
    this.barStatusDotEl = document.getElementById("bar-status-dot");
    this.btnOpenConfig = document.getElementById("btn-open-config");

    this.connectDrawerEl = document.getElementById("connect-drawer");
    this.drawerStatusDotEl = document.getElementById("drawer-status-dot");
    this.btnCloseDrawer = document.getElementById("btn-close-drawer");
    this.connectFormEl = document.getElementById("connect-form");
    this.inputUsername = document.getElementById("input-username");
    this.inputApiKey = document.getElementById("input-apikey");
    this.btnToggleKey = document.getElementById("btn-toggle-key");
    this.savedProfilesWrapEl = document.getElementById("saved-profiles-wrap");
    this.savedProfilesListEl = document.getElementById("saved-profiles-list");
    this.connectionMessageEl = document.getElementById("connection-message");
    this.btnDrawerConnect = document.getElementById("btn-drawer-connect");

    // Core Services
    this.domain = new StandardScrollDomain();
    this.audio = new AudioController();
    this.client = new EulerTikTokClient({
      onStatus: (status, message) => this._handleConnectionStatus(status, message),
      onMemberJoin: (user) => this._handleMemberJoin(user),
      onGift: (gift) => this._handleGift(gift),
      onLike: (like) => this._handleLike(like),
      onComment: (comment) => this._handleComment(comment)
    });

    // Runtime State
    this.connectionStatus = "disconnected";
    this.isPaused = false;
    this.isBusyStartingJob = false;

    // Sheet State
    this.sheetMode = "empty"; // "empty" | "viewers" | "gift"
    this.completedSlots = [];
    this.viewerPlacements = [];
    this.activeDraw = null;
    this.holdUntilMs = 0;

    // Join Cue Bubbles & Shoutout
    this.activeJoinCues = [];
    this.shoutoutTimer = null;

    // Auto-scroll state for Ranking
    this.rankingScrollDir = 1;
    this.rankingUserPausedUntil = 0;

    // Throttled timer/podium housekeeping
    this.lastTimerText = "";
    this.lastPodiumPruneMs = 0;

    // Animation Clock
    this.lastFrameTime = performance.now();

    this._initCredentialsUI();
    this._bindEvents();
    this._resizeCanvas();
    this._updateQueueUI();
    this._updateEngagementCountersUI();
    this._updateTimerUI();
    this._startMainLoop();
  }

  /* =========================================================
     INITIALIZATION & CREDENTIALS (localStorage)
     ========================================================= */
  _initCredentialsUI() {
    const state = loadCredentialsState();
    this.inputUsername.value = state.lastUsername || "";
    this.inputApiKey.value = state.lastApiKey || "";
    this._renderSavedProfiles(state.profiles);

    if (!state.lastUsername || !state.lastApiKey) {
      this._openDrawer();
    }
  }

  _renderSavedProfiles(profiles) {
    this.savedProfilesListEl.innerHTML = "";
    if (!profiles || profiles.length === 0) {
      this.savedProfilesWrapEl.classList.add("hidden");
      return;
    }

    this.savedProfilesWrapEl.classList.remove("hidden");
    for (const profile of profiles) {
      const chip = document.createElement("div");
      chip.className = "profile-chip";
      chip.innerHTML = `<span>@${escapeHtml(profile.username)}</span>`;

      chip.addEventListener("click", () => {
        this.inputUsername.value = profile.username;
        this.inputApiKey.value = profile.apiKey || "";
        this._clearConnectionMessage();
      });

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "chip-del";
      delBtn.setAttribute("aria-label", `Eliminar @${profile.username}`);
      delBtn.textContent = "✕";
      delBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        const next = removeSavedProfile(profile.username);
        this._renderSavedProfiles(next.profiles);
      });

      chip.appendChild(delBtn);
      this.savedProfilesListEl.appendChild(chip);
    }
  }

  _bindEvents() {
    const unlockOnce = () => {
      this.audio.unlock();
      window.removeEventListener("pointerdown", unlockOnce);
    };
    window.addEventListener("pointerdown", unlockOnce, { passive: true });
    window.addEventListener("resize", () => this._resizeCanvas());

    // Play / Pause Drawings + Timer + Podium TTL
    this.btnPlayPause.addEventListener("click", () => {
      this.audio.unlock();
      this.isPaused = !this.isPaused;
      this._updatePlayPauseUI();
      const nowMs = Date.now();
      if (this.isPaused) {
        this.domain.pauseTopGifterTimers(nowMs);
        this.audio.stopDrawingLoop();
        this._hideArtistHand();
      } else {
        this.domain.resumeTopGifterTimers(nowMs);
      }
      this._updateTimerUI();
    });

    // Bottom Bar Connect / Disconnect Toggle
    this.btnConnectToggle.addEventListener("click", () => {
      this.audio.unlock();
      if (this.client.isActive) {
        this.client.disconnect();
        return;
      }
      const user = normalizeUsername(this.inputUsername.value);
      const key = this.inputApiKey.value.trim();
      if (user && key) {
        this._submitConnect(user, key);
      } else {
        this._openDrawer();
      }
    });

    this.btnOpenConfig.addEventListener("click", () => {
      this.audio.unlock();
      if (this.connectDrawerEl.classList.contains("hidden")) {
        this._openDrawer();
      } else {
        this._closeDrawer();
      }
    });

    this.btnCloseDrawer.addEventListener("click", () => this._closeDrawer());

    this.btnToggleKey.addEventListener("click", () => {
      const showing = this.inputApiKey.type === "text";
      this.inputApiKey.type = showing ? "password" : "text";
      this.btnToggleKey.textContent = showing ? "👁️" : "🙈";
    });

    this.connectFormEl.addEventListener("submit", (e) => {
      e.preventDefault();
      this.audio.unlock();
      if (this.client.isActive) {
        this.client.disconnect();
        return;
      }
      const user = normalizeUsername(this.inputUsername.value);
      const key = this.inputApiKey.value.trim();
      this._submitConnect(user, key);
    });

    const pauseScroll = () => {
      this.rankingUserPausedUntil = performance.now() + 5000;
    };
    this.rankingViewportEl.addEventListener("touchstart", pauseScroll, { passive: true });
    this.rankingViewportEl.addEventListener("wheel", pauseScroll, { passive: true });
  }

  _submitConnect(username, apiKey) {
    if (!username) {
      this._showConnectionMessage("Escribe un usuario de TikTok.", false);
      this.inputUsername.focus();
      return;
    }
    if (!apiKey) {
      this._showConnectionMessage("Escribe tu API Key de EulerStream.", false);
      this.inputApiKey.focus();
      return;
    }

    const saved = saveCredentials(username, apiKey);
    this.inputUsername.value = saved.lastUsername;
    this.inputApiKey.value = saved.lastApiKey;
    this._renderSavedProfiles(saved.profiles);

    this._clearConnectionMessage();
    this.client.connect(username, apiKey);
  }

  _openDrawer() {
    this.connectDrawerEl.classList.remove("hidden");
  }

  _closeDrawer() {
    this.connectDrawerEl.classList.add("hidden");
  }

  _showConnectionMessage(text, isInfo = false) {
    this.connectionMessageEl.textContent = text;
    this.connectionMessageEl.classList.toggle("info", isInfo);
    this.connectionMessageEl.classList.remove("hidden");
  }

  _clearConnectionMessage() {
    this.connectionMessageEl.classList.add("hidden");
    this.connectionMessageEl.textContent = "";
  }

  _updatePlayPauseUI() {
    this.btnPlayPause.classList.toggle("is-paused", this.isPaused);
    this.btnPlayPause.setAttribute("aria-pressed", String(this.isPaused));
    this.playPauseIconEl.textContent = this.isPaused ? "▶" : "⏸";
    this.playPauseLabelEl.textContent = this.isPaused ? "Reanudar" : "Pausar";
  }

  _handleConnectionStatus(status, message) {
    this.connectionStatus = status;

    const dotClass = `status-dot status-${status}`;
    this.barStatusDotEl.className = dotClass;
    this.drawerStatusDotEl.className = dotClass;

    if (status === "connected") {
      this.btnConnectToggle.classList.add("is-connected");
      this.connectBtnLabelEl.textContent = "Desconectar";
      this.btnDrawerConnect.textContent = "Desconectar";
      this.btnDrawerConnect.classList.add("disconnect");
      this._showConnectionMessage(message, true);
      this.canvasIdleTextEl.textContent = "Esperando espectadores y regalos del LIVE…";
      window.setTimeout(() => this._closeDrawer(), 450);
    } else if (status === "connecting") {
      this.btnConnectToggle.classList.remove("is-connected");
      this.connectBtnLabelEl.textContent = "Conectando…";
      this.btnDrawerConnect.textContent = "Cancelar conexión";
      this.btnDrawerConnect.classList.add("disconnect");
      this._showConnectionMessage(message, true);
    } else if (status === "error") {
      this.btnConnectToggle.classList.remove("is-connected");
      this.connectBtnLabelEl.textContent = "Conectar TikTok";
      this.btnDrawerConnect.textContent = "Conectar a TikTok";
      this.btnDrawerConnect.classList.remove("disconnect");
      this._showConnectionMessage(message || "Error de conexión", false);
      this._openDrawer();
    } else {
      this.btnConnectToggle.classList.remove("is-connected");
      this.connectBtnLabelEl.textContent = "Conectar TikTok";
      this.btnDrawerConnect.textContent = "Conectar a TikTok";
      this.btnDrawerConnect.classList.remove("disconnect");
      this.canvasIdleTextEl.textContent = "Conecta TikTok para comenzar a dibujar";
      if (message && message !== "Desconectado") {
        this._showConnectionMessage(message, true);
      }
    }
  }

  /* =========================================================
     TIKTOK LIVE EVENT HANDLERS
     ========================================================= */
  _handleMemberJoin({ username, avatarUrl, avatarUrls }) {
    const result = this.domain.recordViewerJoin({ username, avatarUrl, avatarUrls });
    if (!result) return;

    this._updateQueueUI();
    this._renderRanking();

    // Silent join (no sound when a new person joins, per user request)
    if (result.isFreshJoin) {
      this._spawnJoinCue(result.entry.username, result.entry.avatarUrl);
    }
  }

  _handleLike({ username, avatarUrl, avatarUrls, likeCount, totalLikeCount }) {
    this.domain.recordLike({ username, avatarUrl, avatarUrls, likeCount, totalLikeCount });
    this._updateEngagementCountersUI();
    this._renderRanking();
  }

  _handleComment({ username, avatarUrl, avatarUrls }) {
    this.domain.recordComment({ username, avatarUrl, avatarUrls });
    this._updateEngagementCountersUI();
    this._renderRanking();
  }

  _handleGift({ username, avatarUrl, avatarUrls, coins, giftName, giftIconUrl, repeatCount }) {
    const result = this.domain.recordGift({
      username,
      avatarUrl,
      avatarUrls,
      coins,
      giftName,
      giftIconUrl,
      repeatCount,
      isPaused: this.isPaused
    });
    if (!result) return;

    this._updateQueueUI();
    this._renderPodiumCarousel();
    this._renderRanking();
    this._triggerGiftEffects(result.job, result.tier);
  }

  _triggerGiftEffects(job, tier) {
    if (tier.key === "superBig") {
      this.audio.playSfx("legendary");
      this.audio.playSfx("fanfare");
    } else if (tier.key === "big") {
      this.audio.playSfx("fanfare");
    } else if (tier.key === "medium") {
      this.audio.playSfx("gift");
    } else {
      this.audio.playSfx("rose");
    }

    this.giftFlashEl.classList.remove("active");
    void this.giftFlashEl.offsetWidth;
    this.giftFlashEl.classList.add("active");

    this.stageEl.classList.remove("shake-impact");
    void this.stageEl.offsetWidth;
    this.stageEl.classList.add("shake-impact");

    this.shoutoutBannerEl.className = `shoutout-banner tier-${tier.key}`;
    this.shoutoutTierEl.textContent = tier.label;
    this.shoutoutUserEl.textContent = job.username;
    this.shoutoutGiftEl.textContent = `${job.giftName} ×${job.repeatCount} · ${job.coins} 🪙`;

    if (this.shoutoutTimer) {
      window.clearTimeout(this.shoutoutTimer);
    }
    this.shoutoutTimer = window.setTimeout(() => {
      this.shoutoutBannerEl.classList.add("hidden");
    }, 3400);
  }

  /* =========================================================
     TIMER, LIKES/COMMENTS, PODIUM CAROUSEL & RANKING UI
     ========================================================= */
  _updateQueueUI() {
    const { gifts, viewers } = this.domain.getQueueCounts();
    this.queueGiftsCountEl.textContent = String(gifts);
    this.queueViewersCountEl.textContent = String(viewers);
  }

  _updateEngagementCountersUI() {
    this.likesCountEl.textContent = formatCompactCount(this.domain.totalLikes);
    this.commentsCountEl.textContent = formatCompactCount(this.domain.totalComments);
  }

  _updateTimerUI() {
    const text = this.domain.getFormattedTimer();
    const isUrgent = this.domain.remainingSeconds <= 15;
    if (text !== this.lastTimerText) {
      this.lastTimerText = text;
      this.timerTextEl.textContent = text;
    }
    this.timerPillEl.classList.toggle("is-paused", this.isPaused);
    this.timerPillEl.classList.toggle("is-urgent", isUrgent && !this.isPaused);
  }

  /**
   * Standard Mode Top Gifters Podium Carousel (matches StandardTopGiftersCarouselView in Swift)
   */
  _renderPodiumCarousel() {
    const items = this.domain.topGifters;

    if (!items || items.length === 0) {
      this.podiumEmptyBannerEl.classList.remove("hidden");
      this.podiumCarouselEl.classList.add("hidden");
      this.podiumTrackEl.innerHTML = "";
      return;
    }

    this.podiumEmptyBannerEl.classList.add("hidden");
    this.podiumCarouselEl.classList.remove("hidden");

    const isScrolling = items.length > 5;
    this.podiumCarouselEl.classList.toggle("is-marquee", isScrolling);

    const chipsHtml = items.map((gifter) => renderPodiumChipHtml(gifter)).join("");
    if (isScrolling) {
      const durationSec = Math.max(12, items.length * 2.6);
      this.podiumTrackEl.style.setProperty("--podium-duration", `${durationSec}s`);
      this.podiumTrackEl.innerHTML = `<div class="podium-group">${chipsHtml}</div><div class="podium-group">${chipsHtml}</div>`;
    } else {
      this.podiumTrackEl.style.removeProperty("--podium-duration");
      this.podiumTrackEl.innerHTML = `<div class="podium-group centered">${chipsHtml}</div>`;
    }
  }

  _renderRanking() {
    const ranked = this.domain.getRankedParticipants();
    this.rankingCountEl.textContent = String(ranked.length);

    if (ranked.length === 0) {
      this.rankingEmptyEl.classList.remove("hidden");
      this.rankingListEl.innerHTML = "";
      return;
    }

    this.rankingEmptyEl.classList.add("hidden");
    const visibleSlice = ranked.slice(0, 60);
    this.rankingListEl.innerHTML = visibleSlice
      .map((p) => {
        const topCls = p.rank <= 3 ? `rank-top-${p.rank}` : (p.rank <= 10 ? "rank-top-10" : "");
        const rankLabel = p.rank === 1 ? "🥇" : p.rank === 2 ? "🥈" : p.rank === 3 ? "🥉" : `#${p.rank}`;
        const ptsText = p.totalPoints > 0 ? `${formatCompactCount(p.totalPoints)} pts` : "En vivo";
        const metaCls = p.totalPoints > 0 ? "rank-meta" : "rank-meta viewer-only";
        const avatarHtml = p.avatarUrl
          ? `<img class="rank-avatar" src="${escapeAttr(p.avatarUrl)}" referrerpolicy="no-referrer" alt="" onerror="this.style.display='none'" />`
          : `<span class="rank-avatar-initial">${escapeHtml(p.username.slice(0, 1).toUpperCase())}</span>`;
        return `
          <li class="ranking-item tier-${p.highestTier} ${topCls}">
            <span class="rank-num">${rankLabel}</span>
            ${avatarHtml}
            <div class="rank-info">
              <span class="rank-name">${escapeHtml(p.username)}</span>
              <span class="${metaCls}">${ptsText}</span>
            </div>
          </li>
        `;
      })
      .join("");
  }

  /* =========================================================
     JOIN CUE ARCING BUBBLES -> LAND ON RANKING
     ========================================================= */
  _spawnJoinCue(username, avatarUrl) {
    if (this.activeJoinCues.length >= 6) return;

    const stageRect = this.stageEl.getBoundingClientRect();
    const rankRect = this.rankingPanelEl.getBoundingClientRect();
    if (stageRect.width <= 0 || rankRect.width <= 0) return;

    const startX = stageRect.width * (0.62 + Math.random() * 0.25);
    const startY = stageRect.height * (0.82 + Math.random() * 0.08);
    const endX = rankRect.left - stageRect.left + rankRect.width * 0.52;
    const endY = rankRect.top - stageRect.top + Math.min(rankRect.height * 0.42, 110 + Math.random() * 90);
    const ctrlX = stageRect.width * 0.45;
    const ctrlY = Math.min(startY, endY) - 90;

    const el = document.createElement("div");
    el.className = "join-cue-bubble";
    const imgHtml = avatarUrl
      ? `<img src="${escapeAttr(avatarUrl)}" referrerpolicy="no-referrer" alt="" onerror="this.style.display='none'" />`
      : `<span class="join-initial">${escapeHtml(username.slice(0, 1).toUpperCase())}</span>`;
    el.innerHTML = `${imgHtml}<span>${escapeHtml(username)}</span>`;
    this.joinCueLayerEl.appendChild(el);

    this.activeJoinCues.push({
      el,
      startTime: performance.now(),
      duration: 1350,
      startX,
      startY,
      ctrlX,
      ctrlY,
      endX,
      endY
    });
  }

  _updateJoinCues(now) {
    for (let i = this.activeJoinCues.length - 1; i >= 0; i--) {
      const cue = this.activeJoinCues[i];
      const t = (now - cue.startTime) / cue.duration;
      if (t >= 1) {
        cue.el.remove();
        this.activeJoinCues.splice(i, 1);
        continue;
      }
      const u = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      const inv = 1 - u;
      const x = inv * inv * cue.startX + 2 * inv * u * cue.ctrlX + u * u * cue.endX;
      const y = inv * inv * cue.startY + 2 * inv * u * cue.ctrlY + u * u * cue.endY;
      const scale = t < 0.15 ? 0.6 + (t / 0.15) * 0.45 : t > 0.8 ? 1.05 - ((t - 0.8) / 0.2) * 0.45 : 1.05;
      const opacity = t < 0.1 ? t / 0.1 : t > 0.82 ? (1 - t) / 0.18 : 1;

      cue.el.style.left = `${x}px`;
      cue.el.style.top = `${y}px`;
      cue.el.style.opacity = String(Math.max(0, Math.min(1, opacity)));
      cue.el.style.transform = `translate(-50%, -50%) scale(${scale.toFixed(3)})`;
    }
  }

  /* =========================================================
     PARCHMENT CANVAS, PAGE FLIP & FULL-SCALE ARTIST HAND
     ========================================================= */
  _resizeCanvas() {
    const rect = this.paperSheetEl.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.round(rect.width * dpr);
    const targetH = Math.round(rect.height * dpr);

    if (this.paperCanvas.width !== targetW || this.paperCanvas.height !== targetH) {
      this.paperCanvas.width = targetW;
      this.paperCanvas.height = targetH;
      this.paperCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this._redrawSheet();
    }
  }

  _getCanvasLogicalSize() {
    const rect = this.paperSheetEl.getBoundingClientRect();
    return {
      width: Math.max(1, rect.width),
      height: Math.max(1, rect.height)
    };
  }

  _flipToFreshSheet(nextMode) {
    this.completedSlots = [];
    this.viewerPlacements = [];
    this.sheetMode = nextMode;

    this.audio.playSfx("paperRemove");
    this.paperSheetEl.classList.remove("page-flip");
    void this.paperSheetEl.offsetWidth;
    this.paperSheetEl.classList.add("page-flip");

    this._redrawSheet();
  }

  async _tryStartNextJob(now) {
    if (this.isPaused || this.activeDraw || this.isBusyStartingJob || now < this.holdUntilMs) {
      return;
    }

    const job = this.domain.popNextJob();
    if (!job) return;

    this.isBusyStartingJob = true;
    this._updateQueueUI();
    this.canvasIdleHintEl.classList.add("hidden");

    try {
      const { width: sheetW, height: sheetH } = this._getCanvasLogicalSize();
      const aspect = sheetH / Math.max(1, sheetW);
      const isGift = job.tier.isGift;

      let placement;
      if (isGift) {
        if (this.sheetMode !== "empty" || this.completedSlots.length > 0) {
          this._flipToFreshSheet("gift");
        } else {
          this.sheetMode = "gift";
        }
        const side = Math.min(sheetW * 0.80, sheetH * 0.58);
        const normW = side / sheetW;
        const normH = side / sheetH;
        const sigH = Math.max(0.08, (side * 0.22) / sheetH);
        placement = {
          normCenterX: 0.5,
          normCenterY: 0.46,
          normWidth: normW,
          normPortraitHeight: normH,
          normSignatureHeight: sigH
        };
      } else {
        if (this.sheetMode === "gift") {
          this._flipToFreshSheet("viewers");
        } else if (this.sheetMode === "empty") {
          this.sheetMode = "viewers";
        }

        placement = StandardViewerSheetPlanner.nextPlacement(this.viewerPlacements, aspect);
        if (!placement) {
          this._flipToFreshSheet("viewers");
          placement = StandardViewerSheetPlanner.nextPlacement([], aspect);
        }
        if (placement) {
          this.viewerPlacements.push(placement);
        }
      }

      if (!placement) {
        this.isBusyStartingJob = false;
        return;
      }

      const portraitCanvas = await preparePortraitCanvas({
        avatarUrl: job.avatarUrl,
        avatarUrls: job.avatarUrls,
        username: job.username,
        isColor: isGift,
        size: isGift ? 360 : 240
      });

      const revealCanvas = document.createElement("canvas");
      revealCanvas.width = portraitCanvas.width;
      revealCanvas.height = portraitCanvas.height;

      this.activeDraw = {
        job,
        isGift,
        placement,
        portraitCanvas,
        revealCanvas,
        revealCtx: revealCanvas.getContext("2d"),
        progress: 0,
        lastBrushProgress: 0,
        durationMs: job.tier.revealMs,
        signatureProgress: 0
      };
    } finally {
      this.isBusyStartingJob = false;
    }
  }

  _updateActiveDrawing(dtMs, now) {
    const draw = this.activeDraw;
    if (!draw) return;

    draw.progress = Math.min(1, draw.progress + dtMs / draw.durationMs);

    const { width: sheetW, height: sheetH } = this._getCanvasLogicalSize();
    const box = this._slotToPixels(draw.placement, sheetW, sheetH);

    let tipX = box.x + box.w * 0.5;
    let tipY = box.y + box.h * 0.5;

    if (draw.progress < 0.82) {
      this.audio.startDrawingLoop("sketch");
      const portraitT = draw.progress / 0.82;
      const prevT = draw.lastBrushProgress;

      const steps = 10;
      const rCtx = draw.revealCtx;
      const src = draw.portraitCanvas;
      const pw = src.width;
      const ph = src.height;
      const brushR = Math.max(16, pw * (draw.isGift ? 0.13 : 0.16));

      for (let s = 1; s <= steps; s++) {
        const u = prevT + ((portraitT - prevT) * s) / steps;
        const pt = serpentinePoint(u);
        const sx = pt.x * pw;
        const sy = pt.y * ph;

        rCtx.save();
        rCtx.beginPath();
        rCtx.arc(sx, sy, brushR, 0, Math.PI * 2);
        rCtx.clip();
        rCtx.drawImage(src, 0, 0);
        rCtx.restore();

        if (s === steps) {
          tipX = box.x + pt.x * box.w;
          tipY = box.y + pt.y * box.h;
        }
      }
      draw.lastBrushProgress = portraitT;
    } else {
      if (draw.lastBrushProgress < 1) {
        draw.revealCtx.drawImage(draw.portraitCanvas, 0, 0);
        draw.lastBrushProgress = 1;
      }

      this.audio.startDrawingLoop("signature");
      const sigT = Math.min(1, (draw.progress - 0.82) / 0.18);
      draw.signatureProgress = sigT;

      const sigW = box.w * 0.82;
      const sigStartX = box.x + (box.w - sigW) * 0.5;
      tipX = sigStartX + sigW * sigT;
      tipY = box.sigY + Math.sin(sigT * Math.PI * 10) * 3.5;
    }

    this._redrawSheet();
    this._positionArtistHand(tipX, tipY);

    if (draw.progress >= 1) {
      this.completedSlots.push({
        job: draw.job,
        isGift: draw.isGift,
        placement: draw.placement,
        portraitCanvas: draw.portraitCanvas
      });
      this.activeDraw = null;
      this.audio.stopDrawingLoop();
      this._hideArtistHand();
      this._redrawSheet();

      this.holdUntilMs = now + (draw.isGift ? 2800 : 420);
    }
  }

  _redrawSheet() {
    const { width: sheetW, height: sheetH } = this._getCanvasLogicalSize();
    const ctx = this.paperCtx;
    ctx.clearRect(0, 0, sheetW, sheetH);

    for (const slot of this.completedSlots) {
      const box = this._slotToPixels(slot.placement, sheetW, sheetH);
      this._drawPortraitSlot(ctx, slot.portraitCanvas, slot.job, slot.isGift, box, 1);
    }

    if (this.activeDraw) {
      const box = this._slotToPixels(this.activeDraw.placement, sheetW, sheetH);
      this._drawPortraitSlot(
        ctx,
        this.activeDraw.revealCanvas,
        this.activeDraw.job,
        this.activeDraw.isGift,
        box,
        this.activeDraw.signatureProgress
      );
    }
  }

  _drawPortraitSlot(ctx, sourceCanvas, job, isGift, box, signatureProgress) {
    ctx.save();

    const pad = isGift ? 6 : 3;
    const radius = isGift ? 10 : 6;
    if (isGift) {
      ctx.fillStyle = "rgba(255, 250, 240, 0.88)";
      roundRectPath(ctx, box.x - pad, box.y - pad, box.w + pad * 2, box.h + pad * 2, radius);
      ctx.fill();
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = job.tier.frameStroke;
      ctx.stroke();
    }

    ctx.save();
    roundRectPath(ctx, box.x, box.y, box.w, box.h, Math.max(4, radius - 2));
    ctx.clip();
    ctx.drawImage(sourceCanvas, box.x, box.y, box.w, box.h);
    ctx.restore();

    if (!isGift) {
      ctx.lineWidth = 1;
      ctx.strokeStyle = "rgba(59, 47, 34, 0.35)";
      roundRectPath(ctx, box.x, box.y, box.w, box.h, 4);
      ctx.stroke();
    }

    if (isGift) {
      const pillText = `${job.tier.label.toUpperCase()} · ${job.coins} 🪙`;
      ctx.font = "800 11px Outfit, sans-serif";
      const tw = ctx.measureText(pillText).width + 18;
      const px = box.x + (box.w - tw) * 0.5;
      const py = Math.max(42, box.y - 28);
      ctx.fillStyle = "rgba(18, 15, 34, 0.88)";
      roundRectPath(ctx, px, py, tw, 20, 999);
      ctx.fill();
      ctx.strokeStyle = job.tier.color;
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.fillStyle = "#ffffff";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(pillText, box.x + box.w * 0.5, py + 10.5);
    }

    if (signatureProgress > 0) {
      const fontSize = isGift ? Math.max(18, Math.round(box.w * 0.13)) : Math.max(12, Math.round(box.w * 0.19));
      ctx.font = `700 ${fontSize}px "Caveat", cursive`;
      ctx.fillStyle = isGift ? "#2c1810" : "#2e241b";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";

      const revealWidth = box.w * 1.15 * Math.min(1, signatureProgress);
      const clipX = box.x + box.w * 0.5 - (box.w * 1.15) * 0.5;

      ctx.save();
      ctx.beginPath();
      ctx.rect(clipX, box.y + box.h, revealWidth, box.sigH + 16);
      ctx.clip();
      ctx.fillText(job.username, box.x + box.w * 0.5, box.sigY, box.w * 1.08);
      ctx.restore();
    }

    ctx.restore();
  }

  _slotToPixels(placement, sheetW, sheetH) {
    const w = placement.normWidth * sheetW;
    const h = placement.normPortraitHeight * sheetH;
    const x = placement.normCenterX * sheetW - w * 0.5;
    const y = placement.normCenterY * sheetH - h * 0.5;
    const sigH = placement.normSignatureHeight * sheetH;
    const sigY = y + h + Math.max(10, sigH * 0.52);
    return { x, y, w, h, sigH, sigY };
  }

  /**
   * Standard Mode full-scale Artist Hand (matches ArtistHandOverlayView: handW = 100% of stage width
   * so the forearm extends naturally off the right side of the canvas while reaching across the paper).
   */
  _positionArtistHand(canvasX, canvasY) {
    const stageRect = this.stageEl.getBoundingClientRect();
    const canvasRect = this.paperCanvas.getBoundingClientRect();
    if (stageRect.width <= 0 || canvasRect.width <= 0) return;

    const targetX = canvasRect.left - stageRect.left + canvasX;
    const targetY = canvasRect.top - stageRect.top + canvasY;

    // Match desktop Standard Mode ratio: baseW = 450 on 450 stage (1.02x stage width)
    const handW = stageRect.width * 1.02;
    const handH = handW * (360 / 540);

    const tipOffsetX = HAND_TIP_NORM_X * handW;
    const tipOffsetY = HAND_TIP_NORM_Y * handH;

    const left = targetX - tipOffsetX;
    const top = targetY - tipOffsetY;

    this.artistHandImgEl.style.width = `${handW}px`;
    this.artistHandImgEl.style.opacity = "0.98";
    this.artistHandImgEl.style.transform = `translate3d(${left}px, ${top}px, 0)`;
  }

  _hideArtistHand() {
    this.artistHandImgEl.style.opacity = "0";
  }

  /* =========================================================
     AUTO-SCROLLING RANKING + MAIN LOOP
     ========================================================= */
  _updateRankingAutoScroll(dtMs, now) {
    if (now < this.rankingUserPausedUntil) return;
    const vp = this.rankingViewportEl;
    const maxScroll = vp.scrollHeight - vp.clientHeight;
    if (maxScroll <= 4) return;

    const speedPxPerSec = 18;
    const next = vp.scrollTop + this.rankingScrollDir * speedPxPerSec * (dtMs / 1000);
    if (next >= maxScroll) {
      vp.scrollTop = maxScroll;
      this.rankingScrollDir = -1;
      this.rankingUserPausedUntil = now + 1800;
    } else if (next <= 0) {
      vp.scrollTop = 0;
      this.rankingScrollDir = 1;
      this.rankingUserPausedUntil = now + 1800;
    } else {
      vp.scrollTop = next;
    }
  }

  _startMainLoop() {
    const tick = (now) => {
      const dtMs = Math.min(64, Math.max(0, now - this.lastFrameTime));
      this.lastFrameTime = now;

      this._updateJoinCues(now);
      this._updateRankingAutoScroll(dtMs, now);

      if (!this.isPaused) {
        // Tick countdown timer when connected (or running)
        if (this.connectionStatus === "connected") {
          this.domain.tickTimer(dtMs / 1000);
          this._updateTimerUI();
        }

        // Prune expired podium gifters once per second
        const wallNow = Date.now();
        if (wallNow - this.lastPodiumPruneMs > 1000) {
          this.lastPodiumPruneMs = wallNow;
          if (this.domain.pruneExpiredTopGifters(wallNow)) {
            this._renderPodiumCarousel();
          }
        }

        if (this.activeDraw) {
          this._updateActiveDrawing(dtMs, now);
        } else {
          this._tryStartNextJob(now);
        }
      }

      window.requestAnimationFrame(tick);
    };
    window.requestAnimationFrame(tick);
  }
}

/* =========================================================
   HELPERS
   ========================================================= */
function renderPodiumChipHtml(gifter) {
  const tier = GIFT_TIERS[gifter.category] || GIFT_TIERS.small;
  const crownHtml = gifter.category === "superBig" ? `<span class="podium-crown">👑</span>` : "";
  const streakHtml = gifter.giftStreakCount > 1
    ? `<span class="podium-streak">×${gifter.giftStreakCount}</span>`
    : "";
  const avatarInner = gifter.avatarUrl
    ? `<img class="podium-avatar" src="${escapeAttr(gifter.avatarUrl)}" referrerpolicy="no-referrer" alt="" onerror="this.style.display='none'" />`
    : `<span class="podium-avatar-initial">${escapeHtml(gifter.username.slice(0, 1).toUpperCase())}</span>`;
  const giftBadgeInner = gifter.giftIconUrl
    ? `<img src="${escapeAttr(gifter.giftIconUrl)}" referrerpolicy="no-referrer" alt="" onerror="this.remove()" />`
    : `<span>🎁</span>`;

  return `
    <div class="podium-chip tier-${gifter.category}">
      <div class="podium-ring-wrap">
        ${crownHtml}
        <div class="podium-ring">${avatarInner}</div>
        ${streakHtml}
        <div class="podium-gift-badge">${giftBadgeInner}</div>
      </div>
      <div class="podium-tier-tag">${escapeHtml(tier.label.toUpperCase())}</div>
      <div class="podium-user-pill">${escapeHtml(gifter.username)}</div>
    </div>
  `;
}

function formatCompactCount(num) {
  const n = Math.max(0, Math.floor(Number(num) || 0));
  if (n >= 1000000) return `${(n / 1000000).toFixed(1)}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}K`;
  return String(n);
}

function serpentinePoint(u) {
  const clamped = Math.max(0, Math.min(1, u));
  const rows = 7;
  const scaled = clamped * rows;
  const row = Math.min(rows - 1, Math.floor(scaled));
  const rowT = scaled - row;
  const dirX = row % 2 === 0 ? rowT : 1 - rowT;
  const y = (row + 0.5) / rows + Math.sin(rowT * Math.PI * 3) * 0.03;
  return {
    x: Math.max(0.04, Math.min(0.96, dirX)),
    y: Math.max(0.04, Math.min(0.96, y))
  };
}

function roundRectPath(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function escapeAttr(str) {
  return escapeHtml(str).replace(/'/g, "&#39;");
}

window.addEventListener("DOMContentLoaded", () => {
  window.__mysticApp = new MysticStandardWebApp();
});
