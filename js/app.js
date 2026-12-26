import { loadCredentialsState, saveCredentials, removeSavedProfile, normalizeUsername } from "./storage.js?v=39";
import { StandardScrollDomain, StandardViewerSheetPlanner, GIFT_TIERS, MAX_RANKING_ENTRIES, formatPoints } from "./domain.js?v=39";
import { EulerTikTokClient } from "./eulerClient.js?v=39";
import { preparePortraitSketch, sampleAnchorPath } from "./sketchProcessor.js?v=39";
import { AudioController } from "./audio.js?v=39";
import { getGiftSvgDataUri } from "./giftArtwork.js?v=39";
import { FakePortraitPlaceholderScheduler, loadFakePortraitsEnabled, saveFakePortraitsEnabled } from "./fakePortraits.js?v=39";
import { InsectSurvivalGame } from "./insectSurvival.js?v=39";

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
    this.rankingTop3WrapEl = document.getElementById("ranking-top3-wrap");
    this.rankingTop3ListEl = document.getElementById("ranking-top3-list");
    this.rankingViewportEl = document.getElementById("ranking-viewport");
    this.rankingListEl = document.getElementById("ranking-list");
    this.rankingEmptyEl = document.getElementById("ranking-empty");
    this.rankingCountEl = document.getElementById("ranking-count");

    // Timer + Likes & Comments Counters
    this.timerPillEl = document.getElementById("timer-pill");
    this.timerTextEl = document.getElementById("timer-text");
    this.likesCountEl = document.getElementById("likes-count");
    this.commentsCountEl = document.getElementById("comments-count");

    this.paperDeskEl = document.getElementById("paper-desk");
    this.paperSheetEl = document.getElementById("paper-sheet");
    this.paperCanvas = document.getElementById("paper-canvas");
    this.paperCtx = this.paperCanvas.getContext("2d");
    this.insectArenaEl = document.getElementById("insect-arena");
    this.insectCanvas = document.getElementById("insect-canvas");
    this.btnInsectZoomIn = document.getElementById("btn-insect-zoom-in");
    this.btnInsectZoomOut = document.getElementById("btn-insect-zoom-out");
    this.completedLayerCanvas = document.createElement("canvas");
    this.completedLayerCtx = this.completedLayerCanvas.getContext("2d");
    this.cachedStageRect = null;
    this.cachedCanvasRect = null;
    this.refStandardSheetW = 0; // Physical reference width of standard canvas (with Ranking visible)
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
    this.selectGameMode = document.getElementById("select-game-mode");
    this.btnPlayPause = document.getElementById("btn-play-pause");
    this.playPauseIconEl = document.getElementById("play-pause-icon");
    this.playPauseLabelEl = document.getElementById("play-pause-label");
    this.btnConnectToggle = document.getElementById("btn-connect-toggle");
    this.connectBtnLabelEl = document.getElementById("connect-btn-label");
    this.barStatusDotEl = document.getElementById("bar-status-dot");
    this.btnToggleRanking = document.getElementById("btn-toggle-ranking");
    this.btnFakePortraits = document.getElementById("btn-fake-portraits");
    this.rankingVisible = true;
    this.btnOpenConfig = document.getElementById("btn-open-config");
    this.btnFullscreen = document.getElementById("btn-fullscreen");
    this.wakeLock = null;

    // Lower-Left Camera PiP
    this.cameraPipWrapEl = document.getElementById("camera-pip-wrap");
    this.cameraPipBoxEl = document.getElementById("camera-pip-box");
    this.cameraPipVideoEl = document.getElementById("camera-pip-video");
    this.cameraPipErrorEl = document.getElementById("camera-pip-error");
    this.btnCameraEye = document.getElementById("btn-camera-eye");
    this.btnCameraFlip = document.getElementById("btn-camera-flip");
    this.cameraEyeOpenSvg = document.getElementById("camera-eye-open-svg");
    this.cameraEyeClosedSvg = document.getElementById("camera-eye-closed-svg");
    this.cameraStream = null;
    this.cameraOpen = false;
    this.cameraFacingMode = "user"; // "user" (front) | "environment" (back)

    // Desktop-matching Fake Portraits placeholder scheduler (real portraits always have priority)
    this.fakePortraitsEnabled = loadFakePortraitsEnabled();
    this.fakePortraitScheduler = new FakePortraitPlaceholderScheduler();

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
    this.gameMode = "drawing"; // "drawing" | "insects"
    this.insectGame = new InsectSurvivalGame({
      canvasEl: this.insectCanvas,
      domain: this.domain,
      audio: this.audio,
      onPointsChanged: () => {
        // Immediate Ranking update when exterminator hits or eliminates an insect
        this.rankingDirty = false;
        this.lastRankingRenderMs = performance.now();
        this._renderRanking();
      }
    });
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
    this.sheetMode = "empty"; // "empty" | "viewers" | "rank4to10" | "gift"
    this.completedSlots = [];
    this.viewerPlacements = [];
    this.activeDraw = null;
    this.holdUntilMs = 0;
    this.spotlightMode = "none"; // "none" | "partial" | "full"

    // Join Cue Bubbles & Shoutout
    this.activeJoinCues = [];
    this.shoutoutTimer = null;

    // Auto-scroll state for Ranking (#4..#50, matching LeaderboardAutoScrollViewport)
    this.rankingScrollDir = 1;
    this.rankingScrollPos = 0;
    this.rankingUserPausedUntil = 0;
    this.rankingEdgeHoldUntil = 0;

    // Throttled timer/podium/ranking housekeeping (prevents iPhone DOM thrashing)
    this.lastTimerText = "";
    this.lastPodiumPruneMs = 0;
    this.rankingDirty = false;
    this.lastRankingRenderMs = 0;

    // Animation Clock
    this.lastFrameTime = performance.now();

    this._initCredentialsUI();
    this._initFullscreenAndPwa();
    this._updateFakePortraitsUI();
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

  _initFullscreenAndPwa() {
    // Register pass-through Service Worker so Android Chrome & iOS treat this as a native fullscreen PWA
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    }

    const isStandalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      window.matchMedia("(display-mode: fullscreen)").matches ||
      window.navigator.standalone === true;

    const canRequestFullscreen = Boolean(
      document.documentElement.requestFullscreen ||
      document.documentElement.webkitRequestFullscreen
    );

    // Show the 1-tap fullscreen button on browsers that support Fullscreen API when not already standalone
    if (this.btnFullscreen && canRequestFullscreen && !isStandalone) {
      this.btnFullscreen.classList.remove("hidden");
      this.btnFullscreen.addEventListener("click", () => this._toggleFullscreen());
      document.addEventListener("fullscreenchange", () => this._syncFullscreenBtn());
      document.addEventListener("webkitfullscreenchange", () => this._syncFullscreenBtn());
    }

    // Re-acquire screen wake lock if returning to tab while live
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && this.connectionStatus === "connected") {
        this._requestWakeLock();
      }
    });
  }

  _toggleFullscreen() {
    const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
    if (fsEl) {
      (document.exitFullscreen || document.webkitExitFullscreen)?.call(document)?.catch?.(() => {});
    } else {
      const root = document.documentElement;
      (root.requestFullscreen || root.webkitRequestFullscreen)?.call(root)?.catch?.(() => {});
    }
  }

  _syncFullscreenBtn() {
    if (!this.btnFullscreen) return;
    const isFs = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
    this.btnFullscreen.textContent = isFs ? "✕" : "⛶";
    window.setTimeout(() => this._resizeCanvas(), 120);
  }

  async _requestWakeLock() {
    if (!("wakeLock" in navigator) || this.wakeLock) return;
    try {
      this.wakeLock = await navigator.wakeLock.request("screen");
      this.wakeLock.addEventListener("release", () => {
        this.wakeLock = null;
      });
    } catch {
      // Ignore if unsupported or battery saver blocks wake lock
    }
  }

  _releaseWakeLock() {
    if (this.wakeLock) {
      this.wakeLock.release().catch(() => {});
      this.wakeLock = null;
    }
  }

  async _toggleCameraPip() {
    if (this.cameraOpen) {
      this._closeCameraPip();
    } else {
      await this._openCameraPip();
    }
  }

  async _openCameraPip() {
    this.cameraOpen = true;
    this.cameraPipWrapEl.classList.add("is-open");
    this.cameraPipBoxEl.classList.remove("hidden");
    this.cameraPipErrorEl.classList.add("hidden");
    this.cameraEyeOpenSvg.classList.add("hidden");
    this.cameraEyeClosedSvg.classList.remove("hidden");
    this.btnCameraEye.setAttribute("aria-pressed", "true");
    await this._startCameraStream();
  }

  async _flipCameraFacing() {
    if (!this.cameraOpen) return;
    this.cameraFacingMode = this.cameraFacingMode === "user" ? "environment" : "user";
    await this._startCameraStream();
  }

  async _startCameraStream() {
    if (this.cameraStream) {
      this.cameraStream.getTracks().forEach((t) => t.stop());
      this.cameraStream = null;
    }
    this.cameraPipErrorEl.classList.add("hidden");
    this.cameraPipVideoEl.classList.toggle("back-cam", this.cameraFacingMode === "environment");

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this.cameraPipErrorEl.textContent = "Cámara no disponible";
      this.cameraPipErrorEl.classList.remove("hidden");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: this.cameraFacingMode },
          width: { ideal: 240, max: 360 },
          height: { ideal: 320, max: 480 },
          frameRate: { ideal: 15, max: 20 }
        },
        audio: false
      });
      if (!this.cameraOpen) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      this.cameraStream = stream;
      this.cameraPipVideoEl.srcObject = stream;
      await this.cameraPipVideoEl.play().catch(() => {});
    } catch {
      this.cameraPipErrorEl.textContent = "Permite acceso a la cámara";
      this.cameraPipErrorEl.classList.remove("hidden");
    }
  }

  _switchGameMode(nextMode) {
    const target = nextMode === "insects" ? "insects" : "drawing";
    if (this.gameMode === target) return;
    this.gameMode = target;

    if (target === "insects") {
      // Cleanly suspend Drawing Mode visuals & audio without touching TikTok connection or points
      this.audio.stopDrawingLoop();
      this._hideArtistHand();
      this._setSpotlightMode("none");
      this.paperDeskEl.classList.add("hidden");
      this.insectArenaEl.classList.remove("hidden");
      if (this.btnFakePortraits) this.btnFakePortraits.classList.add("hidden");
      this.insectGame.activate();
    } else {
      this.insectGame.deactivate();
      this.insectArenaEl.classList.add("hidden");
      this.paperDeskEl.classList.remove("hidden");
      if (this.btnFakePortraits) this.btnFakePortraits.classList.remove("hidden");
      this._resizeCanvas();
    }
  }

  _updateFakePortraitsUI() {
    if (!this.btnFakePortraits) return;
    this.btnFakePortraits.classList.toggle("is-active", this.fakePortraitsEnabled);
    this.btnFakePortraits.setAttribute("aria-pressed", String(this.fakePortraitsEnabled));
  }

  _closeCameraPip() {
    this.cameraOpen = false;
    this.cameraPipWrapEl.classList.remove("is-open");
    this.cameraPipBoxEl.classList.add("hidden");
    this.cameraPipErrorEl.classList.add("hidden");
    this.cameraEyeOpenSvg.classList.remove("hidden");
    this.cameraEyeClosedSvg.classList.add("hidden");
    this.btnCameraEye.setAttribute("aria-pressed", "false");

    if (this.cameraStream) {
      this.cameraStream.getTracks().forEach((t) => t.stop());
      this.cameraStream = null;
    }
    this.cameraPipVideoEl.srcObject = null;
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
    };
    window.addEventListener("pointerdown", unlockOnce, { passive: true });
    window.addEventListener("touchend", unlockOnce, { passive: true });
    window.addEventListener("resize", () => {
      this._resizeCanvas();
      if (this.gameMode === "insects") this.insectGame.resize();
    });

    // Game Mode Dropdown (Drawing Mode <-> Insect Survival)
    if (this.selectGameMode) {
      this.selectGameMode.addEventListener("change", (e) => {
        this.audio.unlock();
        this._switchGameMode(e.target.value);
      });
    }

    // Hide / Reveal Ranking toggle
    if (this.btnToggleRanking) {
      this.btnToggleRanking.addEventListener("click", () => {
        this.audio.unlock();
        this.rankingVisible = !this.rankingVisible;
        this.stageEl.classList.toggle("ranking-hidden", !this.rankingVisible);
        this.btnToggleRanking.classList.toggle("is-active", this.rankingVisible);
        this.btnToggleRanking.setAttribute("aria-pressed", String(this.rankingVisible));
        this._resizeCanvas();
        if (this.gameMode === "insects") this.insectGame.resize();
      });
    }

    // Insect Survival +/- Zoom buttons
    if (this.btnInsectZoomIn) {
      this.btnInsectZoomIn.addEventListener("click", () => this.insectGame.zoomBy(1.22));
    }
    if (this.btnInsectZoomOut) {
      this.btnInsectZoomOut.addEventListener("click", () => this.insectGame.zoomBy(0.82));
    }

    // Subtle icon-only Fake Portraits toggle (no label)
    if (this.btnFakePortraits) {
      this.btnFakePortraits.addEventListener("click", () => {
        this.audio.unlock();
        this.fakePortraitsEnabled = !this.fakePortraitsEnabled;
        saveFakePortraitsEnabled(this.fakePortraitsEnabled);
        this._updateFakePortraitsUI();
      });
    }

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

    // Bottom Bar Connect / Disconnect Toggle:
    // Always open the profile picker drawer first when disconnected so the user chooses which profile to connect to
    this.btnConnectToggle.addEventListener("click", () => {
      this.audio.unlock();
      if (this.client.isActive) {
        this.client.disconnect();
        return;
      }
      this._clearConnectionMessage();
      this._openDrawer();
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

    // Lower-Left Camera PiP Eye & Front/Back Flip Toggle
    if (this.btnCameraEye) {
      this.btnCameraEye.addEventListener("click", () => this._toggleCameraPip());
    }
    if (this.btnCameraFlip) {
      this.btnCameraFlip.addEventListener("click", (e) => {
        e.stopPropagation();
        this._flipCameraFacing();
      });
    }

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

    // Pause ranking auto-scroll for 2.0s when user touches/drags/scrolls, then resume automatically
    const pauseScrollFromUser = () => {
      this.rankingUserPausedUntil = performance.now() + 2000;
      this.rankingEdgeHoldUntil = 0;
      this.rankingScrollPos = this.rankingViewportEl.scrollTop;
    };

    // Tapping a person's name in the Ranking centers the Insect Survival camera on their insect!
    const handleRankingTap = (e) => {
      if (this.gameMode !== "insects") return;
      const item = e.target.closest?.(".ranking-item[data-user-key]");
      if (!item) return;
      const key = item.getAttribute("data-user-key");
      if (key) {
        this.insectGame.focusOnUser(key);
      }
    };
    this.rankingTop3ListEl.addEventListener("click", handleRankingTap);
    this.rankingListEl.addEventListener("click", handleRankingTap);
    this.rankingViewportEl.addEventListener("touchstart", pauseScrollFromUser, { passive: true });
    this.rankingViewportEl.addEventListener("touchmove", pauseScrollFromUser, { passive: true });
    this.rankingViewportEl.addEventListener("pointerdown", pauseScrollFromUser, { passive: true });
    this.rankingViewportEl.addEventListener("wheel", pauseScrollFromUser, { passive: true });
    this.rankingViewportEl.addEventListener("scroll", () => {
      if (performance.now() < this.rankingUserPausedUntil) {
        this.rankingScrollPos = this.rankingViewportEl.scrollTop;
      }
    }, { passive: true });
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
      this._requestWakeLock();
      window.setTimeout(() => this._closeDrawer(), 450);
    } else if (status === "connecting") {
      this.btnConnectToggle.classList.remove("is-connected");
      this.connectBtnLabelEl.textContent = "Conectando…";
      this.btnDrawerConnect.textContent = "Cancelar conexión";
      this.btnDrawerConnect.classList.add("disconnect");
      this._showConnectionMessage(message, true);
    } else if (status === "error") {
      this.btnConnectToggle.classList.remove("is-connected");
      this.connectBtnLabelEl.textContent = "Conectar";
      this.btnDrawerConnect.textContent = "Conectar a TikTok";
      this.btnDrawerConnect.classList.remove("disconnect");
      this._showConnectionMessage(message || "Error de conexión", false);
      // Only auto-open the drawer on initial connect failure (never interrupt an active session)
      if (!this.client.hasConnectedOnce) {
        this._openDrawer();
      }
    } else {
      this.btnConnectToggle.classList.remove("is-connected");
      this.connectBtnLabelEl.textContent = "Conectar TikTok";
      this.btnDrawerConnect.textContent = "Conectar a TikTok";
      this.btnDrawerConnect.classList.remove("disconnect");
      this.canvasIdleTextEl.textContent = "Conecta TikTok para comenzar a dibujar";
      this._releaseWakeLock();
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
    this.rankingDirty = true;

    if (this.gameMode === "insects") {
      this.insectGame.ensureInsectForParticipant(result.entry);
      return;
    }

    // Silent join (no sound when a new person joins, per user request)
    if (result.isFreshJoin) {
      this._spawnJoinCue(result.entry.username, result.entry.avatarUrl);
    }
  }

  _handleLike({ username, avatarUrl, avatarUrls, likeCount, totalLikeCount }) {
    const res = this.domain.recordLike({ username, avatarUrl, avatarUrls, likeCount, totalLikeCount });
    this._updateEngagementCountersUI();
    this.rankingDirty = true;

    // In Insect Survival, taps strengthen living insects & respawn eliminated insects after 50 taps
    if (this.gameMode === "insects" && res?.entry && !res.entry.eliminated) {
      this.insectGame.ensureInsectForParticipant(res.entry);
    }
  }

  _handleComment({ username, avatarUrl, avatarUrls }) {
    const res = this.domain.recordComment({ username, avatarUrl, avatarUrls });
    this._updateEngagementCountersUI();
    this.rankingDirty = true;

    if (this.gameMode === "insects" && res?.entry && !res.entry.eliminated) {
      this.insectGame.ensureInsectForParticipant(res.entry);
    }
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
      isPaused: this.isPaused,
      enqueuePortrait: this.gameMode === "drawing"
    });
    if (!result) return;

    // Update queue, podium & ranking silently on arrival (no gift visual animations in Insect Survival)
    this._updateQueueUI();
    this._renderPodiumCarousel();
    this.rankingDirty = true;

    if (this.gameMode === "insects" && result.entry) {
      this.insectGame.ensureInsectForParticipant(result.entry);
    }
  }

  _triggerDrawImpactFlash() {
    this.giftFlashEl.classList.remove("active");
    void this.giftFlashEl.offsetWidth;
    this.giftFlashEl.classList.add("active");

    this.stageEl.classList.remove("shake-impact");
    void this.stageEl.offsetWidth;
    this.stageEl.classList.add("shake-impact");
  }

  _setSpotlightMode(mode) {
    if (this.spotlightMode === mode) return;
    this.spotlightMode = mode;
    this.stageEl.classList.toggle("spotlight-full", mode === "full");
    this.stageEl.classList.toggle("spotlight-partial", mode === "partial");
    // Immediately clear any flying join-cue bubbles when entering spotlight/Top 3 showcase
    if (mode !== "none") {
      this._clearJoinCues();
    }
    this._resizeCanvas();
    if (this.gameMode === "insects") this.insectGame.resize();
    window.setTimeout(() => {
      this._resizeCanvas();
      if (this.gameMode === "insects") this.insectGame.resize();
    }, 380);
  }

  _clearJoinCues() {
    for (const cue of this.activeJoinCues) {
      cue.el.remove();
    }
    this.activeJoinCues = [];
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
      this.rankingTop3WrapEl.classList.add("hidden");
      this.rankingTop3ListEl.innerHTML = "";
      this.rankingEmptyEl.classList.remove("hidden");
      this.rankingListEl.innerHTML = "";
      return;
    }

    this.rankingEmptyEl.classList.add("hidden");
    const capped = ranked.slice(0, MAX_RANKING_ENTRIES);
    const overflowCount = Math.max(0, ranked.length - capped.length);
    const top3 = capped.slice(0, 3);
    const rest = capped.slice(3);

    // 1. Static Pinned Top 3 (#1, #2, #3)
    this.rankingTop3WrapEl.classList.remove("hidden");
    this.rankingTop3ListEl.innerHTML = top3.map(renderRankingRowHtml).join("");

    // 2. Auto-Scrolling Ranks #4..#50 (preserving current scrollTop)
    const prevScroll = this.rankingViewportEl.scrollTop;
    let restHtml = rest.map(renderRankingRowHtml).join("");
    if (overflowCount > 0) {
      restHtml += `<li class="ranking-overflow-note">+${overflowCount} más en vivo</li>`;
    }
    this.rankingListEl.innerHTML = restHtml;
    const maxScroll = Math.max(0, this.rankingViewportEl.scrollHeight - this.rankingViewportEl.clientHeight);
    this.rankingViewportEl.scrollTop = Math.min(prevScroll, maxScroll);
  }

  /* =========================================================
     JOIN CUE ARCING BUBBLES -> LAND ON RANKING
     ========================================================= */
  _spawnJoinCue(username, avatarUrl) {
    // Do not show incoming viewer bubbles during Top #1-#3 showcase or gift spotlight
    if (this.spotlightMode !== "none" || this.activeJoinCues.length >= 6) return;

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
    // Always measure stationary #paper-desk (never #paper-sheet which slides off-screen during paper swap!)
    const rect = this.paperDeskEl.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    this.cachedStageRect = this.stageEl.getBoundingClientRect();
    this.cachedCanvasRect = rect;

    // Remember the normal (Ranking-visible) sheet width so hiding the Ranking keeps portrait sizes identical!
    if (this.rankingVisible && this.spotlightMode === "none" && rect.width > 80) {
      this.refStandardSheetW = rect.width;
    } else if (this.refStandardSheetW <= 0 && this.cachedStageRect.width > 80) {
      this.refStandardSheetW = this.cachedStageRect.width * 0.64;
    }

    // 1.0 DPR on mobile cuts GPU fill load by 2.25x-4x and keeps iPhone cool while staying crisp
    const isTouchMobile = window.innerWidth <= 600;
    const dpr = isTouchMobile ? 1.0 : Math.min(window.devicePixelRatio || 1, 1.5);
    const targetW = Math.round(rect.width * dpr);
    const targetH = Math.round(rect.height * dpr);

    if (this.paperCanvas.width !== targetW || this.paperCanvas.height !== targetH) {
      this.paperCanvas.width = targetW;
      this.paperCanvas.height = targetH;
      this.paperCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

      this.completedLayerCanvas.width = targetW;
      this.completedLayerCanvas.height = targetH;
      this.completedLayerCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Re-sync normalized occupancy rects from preserved pixelBoxes so new portraits fill newly freed space!
      this._resyncPlacementsForNewSheetSize(rect.width, rect.height);
      this._rebuildCompletedLayer();
      this._redrawSheet();
    }
  }

  _resyncPlacementsForNewSheetSize(sheetW, sheetH) {
    if (this.sheetMode !== "viewers" && this.sheetMode !== "rank4to10") return;
    if (sheetW <= 0 || sheetH <= 0) return;

    const updatedPlacements = [];
    for (const slot of this.completedSlots) {
      if (!slot.pixelBox) continue;
      const b = slot.pixelBox;
      const rect = {
        x: b.x / sheetW,
        y: b.y / sheetH,
        width: b.w / sheetW,
        height: (b.h + b.sigH) / sheetH
      };
      const nextPlacement = {
        normCenterX: (b.x + b.w * 0.5) / sheetW,
        normCenterY: (b.y + b.h * 0.5) / sheetH,
        normWidth: b.w / sheetW,
        normPortraitHeight: b.h / sheetH,
        normSignatureHeight: b.sigH / sheetH,
        occupiedRect: rect
      };
      slot.placement = nextPlacement;
      updatedPlacements.push(nextPlacement);
    }
    this.viewerPlacements = updatedPlacements;
  }

  _getCanvasLogicalSize() {
    const rect = this.cachedCanvasRect || this.paperDeskEl.getBoundingClientRect();
    return {
      width: Math.max(1, rect.width),
      height: Math.max(1, rect.height)
    };
  }

  _rebuildCompletedLayer() {
    const { width: sheetW, height: sheetH } = this._getCanvasLogicalSize();
    const ctx = this.completedLayerCtx;
    ctx.clearRect(0, 0, sheetW, sheetH);
    for (const slot of this.completedSlots) {
      // Preserve exact pixel size on multi-portrait sheets so hiding/showing Ranking never stretches pictures!
      const box = slot.pixelBox || this._slotToPixels(slot.placement, sheetW, sheetH);
      this._drawPortraitSlot(
        ctx,
        slot.portraitCanvas,
        slot.job,
        slot.isGift,
        box,
        1,
        slot.hasRing ? 1 : 0,
        slot.isRank4to10,
        slot.isTop3Reward,
        1,
        slot.isFansMultiSheet
      );
    }
  }

  /**
   * Exact desktop horizontal sheet swap (MysticAppStore+Choreography.swift):
   * Plays paper-remove.mp3, slides current sheet off to the right while fading to 0.05,
   * swaps to a blank sheet, then slides the fresh sheet smoothly back into place.
   */
  async _flipToFreshSheet(nextMode) {
    const effSpeed = this.domain.getQueueSpeedBoost();
    const swapScale = Math.max(1.0, Math.min(2.8, effSpeed * 0.55));
    const slideMs = Math.max(85, Math.round(230 / swapScale));

    this.audio.playSfx("paperRemove", 0.7);
    this.paperSheetEl.style.transitionDuration = `${slideMs}ms`;
    this.paperSheetEl.classList.remove("paper-swap-in");
    this.paperSheetEl.classList.add("paper-swap-out");

    await sleep(slideMs);

    this.completedSlots = [];
    this.viewerPlacements = [];
    this.sheetMode = nextMode;
    this._rebuildCompletedLayer();
    this._redrawSheet();

    this.paperSheetEl.classList.remove("paper-swap-out");
    this.paperSheetEl.classList.add("paper-swap-in");
    await sleep(slideMs);
    this.paperSheetEl.classList.remove("paper-swap-in");
  }

  async _tryStartNextJob(now) {
    if (this.isPaused || this.activeDraw || this.isBusyStartingJob || now < this.holdUntilMs) {
      return;
    }

    // Real portraits (rewards, gifts, real viewers) ALWAYS have priority!
    let job = this.domain.popNextJob();
    if (!job) {
      // Return from spotlight cleanly once hold finishes and no spotlight job is next
      if (this.spotlightMode !== "none") {
        this._setSpotlightMode("none");
      }
      if (this.domain.checkReleaseRecapHold(false)) {
        this._updateTimerUI();
      }
      // Only draw a fake placeholder portrait when the real queue is completely empty (desktop rule)
      const q = this.domain.getQueueCounts();
      const canUseFake = this.fakePortraitScheduler.shouldDrawPlaceholder({
        enabled: this.fakePortraitsEnabled,
        realQueueIsEmpty: q.gifts === 0 && q.viewers === 0,
        isManuallyPaused: this.isPaused,
        isRecapHold: this.domain.recapHold
      });
      if (!canUseFake) return;
      job = this.fakePortraitScheduler.nextPlaceholderJob();
      if (!job) return;
    }

    this.isBusyStartingJob = true;
    this._updateQueueUI();
    this.canvasIdleHintEl.classList.add("hidden");

    try {
      const isRank4to10 = Boolean(job.isRank4to10Reward);
      const isTop3Reward = Boolean(job.isTop3Reward);
      // When Ranking is hidden (wide canvas), colored "Fans" (small) gifts share the multi-portrait sheet!
      const isFansMultiSheet = !this.rankingVisible && job.tier.key === "small" && !isTop3Reward && !isRank4to10;
      const isDedicatedColor = (Boolean(job.tier.isGift) && !isRank4to10 && !isFansMultiSheet) || isTop3Reward;
      const isColorPortrait = isDedicatedColor || isRank4to10 || isFansMultiSheet;

      // Full-screen spotlight for Super VIP, Leyenda & Top #1-#3; partial spotlight for VIP
      const nextSpotlight =
        isTop3Reward || job.tier.key === "superBig" || job.tier.key === "big"
          ? "full"
          : (job.tier.key === "medium" && !isRank4to10 ? "partial" : "none");

      if (nextSpotlight !== this.spotlightMode) {
        this._setSpotlightMode(nextSpotlight);
        await sleep(220);
        this._resizeCanvas();
      }

      const { width: sheetW, height: sheetH } = this._getCanvasLogicalSize();
      const aspect = sheetH / Math.max(1, sheetW);
      // Keep multi-portrait physical size identical to normal mode when Ranking is hidden so MORE pictures fit!
      const refW = this.refStandardSheetW > 80 ? this.refStandardSheetW : sheetW;
      const sizeScale = Math.min(1.0, refW / Math.max(1, sheetW));

      let placement;
      if (isDedicatedColor) {
        if (this.sheetMode !== "empty" || this.completedSlots.length > 0) {
          await this._flipToFreshSheet("gift");
        } else {
          this.sheetMode = "gift";
        }
        const side = Math.min(sheetW * 0.80, sheetH * 0.58);
        const normW = side / sheetW;
        const normH = side / sheetH;
        const sigH = Math.max(0.08, (side * 0.22) / sheetH);
        placement = {
          normCenterX: 0.5,
          normCenterY: 0.42,
          normWidth: normW,
          normPortraitHeight: normH,
          normSignatureHeight: sigH
        };
      } else if (isRank4to10) {
        // Shared multi-portrait COLOR sheet for round ranks #4..#10
        if (this.sheetMode !== "rank4to10") {
          if (this.sheetMode !== "empty" || this.completedSlots.length > 0) {
            await this._flipToFreshSheet("rank4to10");
          } else {
            this.sheetMode = "rank4to10";
          }
        }
        placement = StandardViewerSheetPlanner.nextPlacement(this.viewerPlacements, aspect, sizeScale);
        if (!placement) {
          await this._flipToFreshSheet("rank4to10");
          placement = StandardViewerSheetPlanner.nextPlacement([], aspect, sizeScale);
        }
        if (placement) {
          this.viewerPlacements.push(placement);
        }
      } else {
        // Shared multi-portrait sheet (B&W viewers + colored Fans portraits when Ranking is hidden!)
        if (this.sheetMode === "gift" || this.sheetMode === "rank4to10") {
          await this._flipToFreshSheet("viewers");
        } else if (this.sheetMode === "empty") {
          this.sheetMode = "viewers";
        }

        placement = StandardViewerSheetPlanner.nextPlacement(this.viewerPlacements, aspect, sizeScale);
        if (!placement) {
          await this._flipToFreshSheet("viewers");
          placement = StandardViewerSheetPlanner.nextPlacement([], aspect, sizeScale);
        }
        if (placement) {
          this.viewerPlacements.push(placement);
        }
      }

      if (!placement) {
        this.isBusyStartingJob = false;
        return;
      }

      // Ensure cached layout rects are always fresh & stationary before drawing begins
      this._resizeCanvas();

      // Visual flash/shake only for bigger gift tiers & Top #1-#3 (gift explosion/callout sounds muted for now)
      if (isTop3Reward) {
        this._triggerDrawImpactFlash();
      } else if (isDedicatedColor && job.tier.key !== "small") {
        this._triggerDrawImpactFlash();
      }

      const processed = await preparePortraitSketch({
        avatarUrl: job.avatarUrl,
        avatarUrls: job.avatarUrls,
        username: job.username,
        isColor: isColorPortrait,
        size: isDedicatedColor ? 300 : 210
      });

      const revealCanvas = document.createElement("canvas");
      revealCanvas.width = processed.width;
      revealCanvas.height = processed.height;

      const effSpeed = this.domain.getQueueSpeedBoost();
      const premPending = this.domain.getQueueCounts().gifts;
      const isSmallGiftRush = (job.tier.key === "small" && premPending >= 6) || isRank4to10 || isFansMultiSheet;
      const hasLineArtStage = isDedicatedColor && !isSmallGiftRush && Boolean(processed.lineArtCanvas);
      const hasRingStage = isDedicatedColor && job.tier.key !== "small";
      const stage2BaseMs = (job.tier.key === "small" && isSmallGiftRush) ? 1200 : job.tier.revealMs;

      const hasThanksStage = isDedicatedColor && !isTop3Reward;
      const lockedPixelBox = !isDedicatedColor ? this._slotToPixels(placement, sheetW, sheetH) : null;

      this.activeDraw = {
        job,
        isGift: isDedicatedColor,
        isFansMultiSheet,
        isRank4to10,
        isTop3Reward,
        placement,
        pixelBox: lockedPixelBox,
        processed,
        revealCanvas,
        revealCtx: revealCanvas.getContext("2d"),
        phase: hasLineArtStage ? "lineArt" : "shading",
        phaseElapsedMs: 0,
        lastPhaseProgress: 0,
        lineArtDurationMs: hasLineArtStage ? Math.max(160, Math.round(1050 / effSpeed)) : 0,
        shadingDurationMs: Math.max(240, Math.round(stage2BaseMs / effSpeed)),
        ringDurationMs: hasRingStage ? Math.max(110, Math.round(460 / effSpeed)) : 0,
        thanksDurationMs: hasThanksStage ? Math.max(120, Math.round(420 / effSpeed)) : 0,
        signatureDurationMs: Math.max(140, Math.round(780 / effSpeed)),
        hasLineArtStage,
        hasRingStage,
        hasThanksStage,
        frameProgress: 0,
        thanksProgress: 0,
        signatureProgress: 0,
        handTiltDeg: 0
      };
    } finally {
      this.isBusyStartingJob = false;
    }
  }

  _updateActiveDrawing(dtMs, now) {
    const draw = this.activeDraw;
    if (!draw) return;

    const { width: sheetW, height: sheetH } = this._getCanvasLogicalSize();
    const box = draw.pixelBox || this._slotToPixels(draw.placement, sheetW, sheetH);
    const pw = draw.processed.width;
    const ph = draw.processed.height;
    const rCtx = draw.revealCtx;

    draw.phaseElapsedMs += dtMs;

    let tipX = box.x + box.w * 0.5;
    let tipY = box.y + box.h * 0.5;
    let tiltDeg = 0;

    if (draw.phase === "lineArt") {
      this.audio.startDrawingLoop();
      const p = Math.min(1, draw.phaseElapsedMs / Math.max(160, draw.lineArtDurationMs));
      const prevP = draw.lastPhaseProgress;
      const steps = 3;

      for (let s = 1; s <= steps; s++) {
        const u = prevP + ((p - prevP) * s) / steps;
        const basePt = sampleAnchorPath(draw.processed.anchors, u);
        const flick = u * 38.0;
        const sxNorm = Math.max(0.06, Math.min(0.94, basePt.x + Math.cos(flick) * 0.032));
        const syNorm = Math.max(0.06, Math.min(0.94, basePt.y + Math.sin(flick * 1.35) * 0.026));
        const brushR = ((30 + (1 - u) * 14) / 380) * pw;

        stampBrushCircle(rCtx, draw.processed.lineArtCanvas, sxNorm * pw, syNorm * ph, brushR);

        if (s === steps) {
          tipX = box.x + sxNorm * box.w;
          tipY = box.y + syNorm * box.h;
          tiltDeg = Math.sin(flick * 0.55) * 4.0;
        }
      }

      draw.lastPhaseProgress = p;
      if (p >= 1) {
        draw.phase = "shading";
        draw.phaseElapsedMs = 0;
        draw.lastPhaseProgress = 0;
      }
    } else if (draw.phase === "shading") {
      this.audio.startDrawingLoop();
      const p = Math.min(1, draw.phaseElapsedMs / Math.max(240, draw.shadingDurationMs));
      const prevP = draw.lastPhaseProgress;
      const steps = 3;

      for (let s = 1; s <= steps; s++) {
        const u = prevP + ((p - prevP) * s) / steps;
        const anchorP = draw.hasLineArtStage ? 1 - u : u;
        const basePt = sampleAnchorPath(draw.processed.anchors, anchorP);
        const flick = u * 44.0;
        const amp = (1 - u * 0.35) * 0.044;
        const sxNorm = Math.max(0.06, Math.min(0.94, basePt.x + Math.cos(flick) * amp));
        const syNorm = Math.max(0.06, Math.min(0.94, basePt.y + Math.sin(flick * 1.35) * amp * 0.85));
        const brushR = ((44 + (1 - u) * 20) / 380) * pw;

        stampBrushCircle(rCtx, draw.processed.sketchCanvas, sxNorm * pw, syNorm * ph, brushR);

        if (s === steps) {
          tipX = box.x + sxNorm * box.w;
          tipY = box.y + syNorm * box.h;
          tiltDeg = Math.sin(flick * 0.5) * 3.8;
        }
      }

      if (p > 0.84) {
        const blendAlpha = Math.min(1, (p - 0.84) / 0.16);
        rCtx.save();
        rCtx.globalAlpha = blendAlpha;
        rCtx.drawImage(draw.processed.sketchCanvas, 0, 0);
        rCtx.restore();
      }

      draw.lastPhaseProgress = p;
      if (p >= 1) {
        rCtx.clearRect(0, 0, pw, ph);
        rCtx.drawImage(draw.processed.sketchCanvas, 0, 0);
        draw.phase = draw.hasRingStage
          ? "framing"
          : (draw.hasThanksStage ? "writingThanks" : "writingName");
        draw.phaseElapsedMs = 0;
        draw.lastPhaseProgress = 0;
      }
    } else if (draw.phase === "framing") {
      this.audio.startDrawingLoop();
      const p = Math.min(1, draw.phaseElapsedMs / Math.max(120, draw.ringDurationMs));
      const angle = -Math.PI * 0.5 + Math.PI * 2 * p;
      const radius = 0.425;
      draw.frameProgress = p;
      tipX = box.x + (0.5 + Math.cos(angle) * radius) * box.w;
      tipY = box.y + (0.5 + Math.sin(angle) * radius) * box.h;
      tiltDeg = Math.cos(angle) * 4.0;

      if (p >= 1) {
        draw.frameProgress = 1;
        draw.phase = draw.hasThanksStage ? "writingThanks" : "writingName";
        draw.phaseElapsedMs = 0;
      }
    } else if (draw.phase === "writingThanks") {
      this.audio.startDrawingLoop();
      const p = Math.min(1, draw.phaseElapsedMs / Math.max(120, draw.thanksDurationMs));
      draw.thanksProgress = p;
      const thanksW = Math.min(box.w * 0.58, 120);
      tipX = box.x + (box.w - thanksW) * 0.5 + thanksW * p;
      tipY = box.thanksY + Math.sin(p * Math.PI * 7) * 2.2;
      tiltDeg = Math.sin(p * 24.0) * 2.4;

      if (p >= 1) {
        draw.thanksProgress = 1;
        draw.phase = "writingName";
        draw.phaseElapsedMs = 0;
      }
    } else if (draw.phase === "writingName") {
      this.audio.startDrawingLoop();
      const p = Math.min(1, draw.phaseElapsedMs / Math.max(140, draw.signatureDurationMs));
      draw.signatureProgress = p;

      const sigW = box.w * 0.78;
      const sigStartX = box.x + (box.w - sigW) * 0.5;
      const nameY = draw.isGift ? box.giftSigY : box.sigY;
      tipX = sigStartX + sigW * p;
      tipY = nameY + Math.sin(p * Math.PI * 9) * 3.0;
      tiltDeg = Math.sin(p * 26.0) * 2.5;

      if (p >= 1) {
        const finishedSlot = {
          job: draw.job,
          isGift: draw.isGift,
          isFansMultiSheet: draw.isFansMultiSheet,
          isRank4to10: draw.isRank4to10,
          isTop3Reward: draw.isTop3Reward,
          placement: draw.placement,
          pixelBox: draw.pixelBox,
          portraitCanvas: draw.processed.sketchCanvas,
          hasRing: draw.hasRingStage
        };
        this.completedSlots.push(finishedSlot);
        // Bake finished portrait ONCE onto static completedLayerCanvas so future frames are instant
        this._drawPortraitSlot(
          this.completedLayerCtx,
          finishedSlot.portraitCanvas,
          finishedSlot.job,
          finishedSlot.isGift,
          box,
          1,
          finishedSlot.hasRing ? 1 : 0,
          finishedSlot.isRank4to10,
          finishedSlot.isTop3Reward,
          1,
          finishedSlot.isFansMultiSheet
        );

        if ((draw.isGift || draw.isFansMultiSheet) && !draw.isTop3Reward) {
          this.domain.markGiftPortraitFinished(draw.job.key, draw.job.tier.key);
        }
        this.activeDraw = null;
        this.audio.stopDrawingLoop();
        this._hideArtistHand();
        this._redrawSheet();
        this.holdUntilMs = now + (draw.isRank4to10 ? 320 : (draw.isGift ? this.domain.getEffectiveHoldMs(draw.job.tier.key) : 220));
        if (this.domain.checkReleaseRecapHold(false)) {
          this._updateTimerUI();
        }
        return;
      }
    }

    draw.handTiltDeg = tiltDeg;
    this._redrawSheet();
    this._positionArtistHand(tipX, tipY, tiltDeg);
  }

  _redrawSheet() {
    const { width: sheetW, height: sheetH } = this._getCanvasLogicalSize();
    const ctx = this.paperCtx;
    ctx.clearRect(0, 0, sheetW, sheetH);

    // 1. Blit pre-baked completed portraits in a single GPU draw call (no per-frame re-rendering!)
    if (this.completedSlots.length > 0 && this.completedLayerCanvas.width > 0) {
      ctx.drawImage(this.completedLayerCanvas, 0, 0, sheetW, sheetH);
    }

    // 2. Tier inner frame around parchment during dedicated gift / Top #1-#3 portraits (no slow shadowBlur)
    const activeTier = this.activeDraw?.isGift
      ? this.activeDraw.job.tier
      : (this.sheetMode === "gift" && this.completedSlots[0]?.isGift ? this.completedSlots[0].job.tier : null);

    if (activeTier) {
      ctx.save();
      ctx.strokeStyle = hexToRgba(activeTier.ringGlow, 0.32);
      ctx.lineWidth = 6;
      roundRectPath(ctx, 7, 7, sheetW - 14, sheetH - 14, 8);
      ctx.stroke();
      ctx.strokeStyle = activeTier.ringGlow;
      ctx.lineWidth = activeTier.key === "superBig" ? 2.6 : 2.0;
      roundRectPath(ctx, 7, 7, sheetW - 14, sheetH - 14, 8);
      ctx.stroke();
      ctx.restore();
    }

    // 3. Draw ONLY the active in-progress portrait on top
    if (this.activeDraw) {
      const box = this.activeDraw.pixelBox || this._slotToPixels(this.activeDraw.placement, sheetW, sheetH);
      this._drawPortraitSlot(
        ctx,
        this.activeDraw.revealCanvas,
        this.activeDraw.job,
        this.activeDraw.isGift,
        box,
        this.activeDraw.signatureProgress,
        this.activeDraw.frameProgress,
        this.activeDraw.isRank4to10,
        this.activeDraw.isTop3Reward,
        this.activeDraw.thanksProgress,
        this.activeDraw.isFansMultiSheet
      );
    }

    // 4. Purple "TOP #4 – #10" pill header when drawing the round-end Rank #4..#10 color sheet
    if (this.sheetMode === "rank4to10") {
      ctx.save();
      const text = "TOP #4 – #10";
      ctx.font = "900 10px Outfit, sans-serif";
      const tw = ctx.measureText(text).width + 18;
      const px = (sheetW - tw) * 0.5;
      const py = 9;
      ctx.fillStyle = "#9333ea";
      roundRectPath(ctx, px, py, tw, 18, 999);
      ctx.fill();
      ctx.strokeStyle = "#f5d0fe";
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = "#ffffff";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(text, sheetW * 0.5, py + 9.5);
      ctx.restore();
    }
  }

  _drawPortraitSlot(
    ctx,
    sourceCanvas,
    job,
    isGift,
    box,
    signatureProgress,
    frameProgress = 0,
    isRank4to10 = false,
    isTop3Reward = false,
    thanksProgress = 1,
    isFansMultiSheet = false
  ) {
    ctx.save();

    // 1. Generous rounded-square outer frame (fast GPU stroke, zero slow iOS shadowBlur!)
    const glowHex = isRank4to10 ? "#d946ef" : ((isGift || isFansMultiSheet) ? job.tier.ringGlow : null);
    ctx.strokeStyle = glowHex ? hexToRgba(glowHex, 0.45) : "rgba(120, 100, 75, 0.24)";
    ctx.lineWidth = (isGift || isFansMultiSheet) ? 4.0 : 2.5;
    roundRectPath(ctx, box.x + box.w * 0.02, box.y + box.h * 0.02, box.w * 0.96, box.h * 0.96, box.w * 0.14);
    ctx.stroke();

    // 2. Portrait drawn with GPU-accelerated source-over (avoids iOS multiply CPU readback freeze!)
    ctx.save();
    ctx.globalAlpha = 0.93;
    ctx.drawImage(sourceCanvas, box.x, box.y, box.w, box.h);
    ctx.restore();

    // 3. Clockwise glowing circle frame neatly nested INSIDE the rounded square (layered fast strokes, no shadowBlur)
    if (isGift && job.tier.key !== "small" && frameProgress > 0) {
      const cx = box.x + box.w * 0.5;
      const cy = box.y + box.h * 0.5;
      const rad = Math.min(box.w, box.h) * 0.425;
      const startAngle = -Math.PI * 0.5;
      const endAngle = startAngle + Math.PI * 2 * Math.min(1, frameProgress);

      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, rad, startAngle, endAngle);
      ctx.lineCap = "round";
      ctx.strokeStyle = hexToRgba(job.tier.ringGlow, 0.35);
      ctx.lineWidth = 6;
      ctx.stroke();
      ctx.strokeStyle = job.tier.ringGlow;
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.restore();
    }

    // 4. Handwritten "¡Gracias ;D" centered cleanly below portrait (never clipped in full screen)
    if (isGift && !isTop3Reward && thanksProgress > 0) {
      const thanksSize = Math.max(15, Math.min(24, Math.round(box.w * 0.085)));
      const thanksW = box.w * 0.9;
      ctx.save();
      ctx.font = `700 ${thanksSize}px "Caveat", cursive`;
      ctx.fillStyle = "#7c2d12";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const clipX = box.x + (box.w - thanksW) * 0.5;
      ctx.beginPath();
      ctx.rect(clipX, box.thanksY - thanksSize, thanksW * Math.min(1, thanksProgress), thanksSize * 2);
      ctx.clip();
      ctx.translate(box.x + box.w * 0.5, box.thanksY);
      ctx.rotate((-2.0 * Math.PI) / 180);
      ctx.fillText("¡Gracias ;D", 0, 0, box.w * 0.9);
      ctx.restore();
    }

    // 5. Rank pill badge (#4..#10) on top-left corner of color rank sheet portraits
    if (isRank4to10 && job.rewardRank) {
      const badgeText = `#${job.rewardRank}`;
      ctx.save();
      ctx.font = "900 10px Outfit, sans-serif";
      const bw = ctx.measureText(badgeText).width + 10;
      const bx = box.x + 4;
      const by = box.y + 4;
      const grad = ctx.createLinearGradient(bx, by, bx + bw, by + 16);
      grad.addColorStop(0, "#d946ef");
      grad.addColorStop(1, "#7e22ce");
      ctx.fillStyle = grad;
      roundRectPath(ctx, bx, by, bw, 16, 999);
      ctx.fill();
      ctx.strokeStyle = "#f5d0fe";
      ctx.lineWidth = 0.8;
      ctx.stroke();
      ctx.fillStyle = "#ffffff";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(badgeText, bx + bw * 0.5, by + 8.5);
      ctx.restore();
    }

    // 6. TOP #1–#3 badge only for round-end podium rewards
    if (isTop3Reward && job.rewardRank) {
      const pillText = `🏆 TOP #${job.rewardRank}`;
      ctx.font = "800 11px Outfit, sans-serif";
      const tw = ctx.measureText(pillText).width + 18;
      const px = box.x + (box.w - tw) * 0.5;
      const py = Math.max(22, box.y - 26);
      ctx.fillStyle = "rgba(18, 15, 34, 0.9)";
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

    // 7. Handwritten cursive signature cleanly below "¡Gracias ;D"
    if (signatureProgress > 0) {
      const fontSize = isGift ? Math.max(20, Math.min(34, Math.round(box.w * 0.13))) : Math.max(12, Math.round(box.w * 0.19));
      const nameY = isGift ? box.giftSigY : box.sigY;
      ctx.font = `700 ${fontSize}px "Caveat", cursive`;
      ctx.fillStyle = isRank4to10 ? "#4a1d6e" : (job.tier.sigColor || "#292524");
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";

      const revealWidth = box.w * 1.15 * Math.min(1, signatureProgress);
      const clipX = box.x + box.w * 0.5 - (box.w * 1.15) * 0.5;

      ctx.save();
      ctx.beginPath();
      ctx.rect(clipX, nameY - fontSize, revealWidth, fontSize * 2.1);
      ctx.clip();
      ctx.translate(box.x + box.w * 0.5, nameY);
      ctx.rotate((-1.5 * Math.PI) / 180);
      ctx.fillText(job.username, 0, 0, box.w * 1.08);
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
    // Dedicated gift layout: "¡Gracias ;D" cleanly below portrait, username cleanly below that (never cut off)
    const thanksY = Math.min(sheetH - 52, y + h + 18);
    const giftSigY = Math.min(sheetH - 22, thanksY + 28);
    return { x, y, w, h, sigH, sigY, thanksY, giftSigY };
  }

  /**
   * Standard Mode full-scale Artist Hand with tip-locked artistic wrist rotation
   * (matches ArtistHandOverlayView in OverlayWindowView.swift).
   */
  _positionArtistHand(canvasX, canvasY, tiltDeg = 0) {
    const stageRect = this.cachedStageRect || this.stageEl.getBoundingClientRect();
    const canvasRect = this.cachedCanvasRect || this.paperCanvas.getBoundingClientRect();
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
    this.artistHandImgEl.style.transform = `translate3d(${left}px, ${top}px, 0) rotate(${tiltDeg.toFixed(2)}deg)`;
  }

  _hideArtistHand() {
    this.artistHandImgEl.style.opacity = "0";
  }

  /* =========================================================
     AUTO-SCROLLING RANKING + MAIN LOOP
     ========================================================= */
  /**
   * Matches desktop LeaderboardAutoScrollViewport:
   * - Only ranks #4..#50 scroll smoothly up and down
   * - Pauses 2.0s whenever the user touches/drags/scrolls manually, then automatically resumes
   * - Holds 0.9s at top and bottom edges before reversing direction
   */
  _updateRankingAutoScroll(dtMs, now) {
    if (this.isPaused || now < this.rankingUserPausedUntil || now < this.rankingEdgeHoldUntil) {
      return;
    }
    const vp = this.rankingViewportEl;
    const maxScroll = vp.scrollHeight - vp.clientHeight;
    if (maxScroll <= 4) {
      this.rankingScrollPos = 0;
      return;
    }

    const speedPxPerSec = 24;
    this.rankingScrollPos = Math.max(0, Math.min(maxScroll, this.rankingScrollPos));
    const next = this.rankingScrollPos + this.rankingScrollDir * speedPxPerSec * (dtMs / 1000);

    if (next >= maxScroll) {
      this.rankingScrollPos = maxScroll;
      vp.scrollTop = maxScroll;
      this.rankingScrollDir = -1;
      this.rankingEdgeHoldUntil = now + 900;
    } else if (next <= 0) {
      this.rankingScrollPos = 0;
      vp.scrollTop = 0;
      this.rankingScrollDir = 1;
      this.rankingEdgeHoldUntil = now + 900;
    } else {
      this.rankingScrollPos = next;
      vp.scrollTop = next;
    }
  }

  _startMainLoop() {
    // Thermal-friendly adaptive frame pacing (matching desktop 30fps drawing, 15fps when idle)
    // Cuts iPhone 60Hz/120Hz ProMotion CPU & GPU heat by ~65% with zero gameplay change!
    let lastTickNow = performance.now();

    const tick = (now) => {
      window.requestAnimationFrame(tick);

      const isAnimating =
        (this.gameMode === "insects" && this.insectGame.hasActiveMotion()) ||
        Boolean(this.activeDraw) ||
        this.activeJoinCues.length > 0;
      const targetIntervalMs = isAnimating ? 33 : 66; // 30fps active / 15fps idle
      const elapsed = now - lastTickNow;
      if (elapsed < targetIntervalMs) return;

      lastTickNow = now;
      const dtMs = Math.min(100, Math.max(0, elapsed));

      if (this.activeJoinCues.length > 0) {
        this._updateJoinCues(now);
      }
      this._updateRankingAutoScroll(dtMs, now);

      // Flush ranking DOM updates at most once every 500ms so bursts never heat up the phone
      if (this.rankingDirty && now - this.lastRankingRenderMs >= 500) {
        this.rankingDirty = false;
        this.lastRankingRenderMs = now;
        this._renderRanking();
      }

      if (!this.isPaused) {
        // Tick 03:00 countdown timer when connected
        if (this.connectionStatus === "connected") {
          const expired = this.domain.tickTimer(dtMs / 1000);
          if (expired) {
            this.audio.playSfx("calloutReset", 0.95);
            const recap = this.domain.triggerRoundEndRecap();
            this._updateQueueUI();
            this._updateEngagementCountersUI();
            this._renderRanking();

            if (this.gameMode === "insects") {
              // Insect Survival: expand to full-screen museum showcase for Top 10 Insect Collection!
              this.domain.rewardQueue = [];
              if (recap.top10.length > 0) {
                this._setSpotlightMode("full");
                this.insectGame.showTop10Exhibition(recap.top10, 7500, () => {
                  this._setSpotlightMode("none");
                  this.domain.checkReleaseRecapHold(false);
                  this._updateTimerUI();
                });
              } else {
                this.insectGame.pickRandomWorld(true);
                this.domain.checkReleaseRecapHold(false);
              }
            }
          }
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

        if (this.gameMode === "insects") {
          this.insectGame.update(dtMs, now);
        } else if (this.activeDraw) {
          this._updateActiveDrawing(dtMs, now);
        } else {
          this._tryStartNextJob(now);
        }
      }
    };
    window.requestAnimationFrame(tick);
  }
}

/* =========================================================
   HELPERS
   ========================================================= */
function renderRankingRowHtml(p) {
  const topCls = p.rank <= 3 ? `rank-top-${p.rank}` : (p.rank <= 10 ? "rank-top-10" : "");
  const rankLabel = p.rank === 1 ? "🥇" : p.rank === 2 ? "🥈" : p.rank === 3 ? "🥉" : `#${p.rank}`;
  const ptsText = `${formatPoints(p.totalPoints)} pts`;
  const avatarHtml = p.avatarUrl
    ? `<img class="rank-avatar" src="${escapeAttr(p.avatarUrl)}" referrerpolicy="no-referrer" alt="" onerror="this.style.display='none'" />`
    : `<span class="rank-avatar-initial">${escapeHtml(p.username.slice(0, 1).toUpperCase())}</span>`;
  return `
    <li class="ranking-item tier-${p.highestTier} ${topCls}" data-user-key="${escapeAttr(p.key)}">
      <span class="rank-num">${rankLabel}</span>
      ${avatarHtml}
      <div class="rank-info">
        <span class="rank-name">${escapeHtml(p.username)}</span>
        <span class="rank-meta">${ptsText}</span>
      </div>
    </li>
  `;
}

function renderPodiumChipHtml(gifter) {
  const tier = GIFT_TIERS[gifter.category] || GIFT_TIERS.small;
  const crownHtml = gifter.category === "superBig" ? `<span class="podium-crown">👑</span>` : "";
  const streakHtml = gifter.giftStreakCount > 1
    ? `<span class="podium-streak">×${gifter.giftStreakCount}</span>`
    : "";
  const avatarInner = gifter.avatarUrl
    ? `<img class="podium-avatar" src="${escapeAttr(gifter.avatarUrl)}" referrerpolicy="no-referrer" alt="" onerror="this.style.display='none'" />`
    : `<span class="podium-avatar-initial">${escapeHtml(gifter.username.slice(0, 1).toUpperCase())}</span>`;

  // Real TikTok CDN gift icon first, falling back to crisp vector SVG artwork matching the gift name
  const fallbackSvgUri = getGiftSvgDataUri(gifter.giftName);
  const giftSrc = gifter.giftIconUrl || fallbackSvgUri;
  const giftBadgeInner = `<img src="${escapeAttr(giftSrc)}" referrerpolicy="no-referrer" alt="${escapeAttr(gifter.giftName)}" onerror="this.onerror=null;this.src='${escapeAttr(fallbackSvgUri)}'" />`;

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

function stampBrushCircle(ctx, sourceCanvas, cx, cy, radius) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.clip();
  ctx.drawImage(sourceCanvas, 0, 0);
  ctx.restore();
}

function hexToRgba(hex, alpha) {
  const clean = String(hex || "#ffffff").replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16) || 255;
  const g = parseInt(clean.slice(2, 4), 16) || 255;
  const b = parseInt(clean.slice(4, 6), 16) || 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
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

function sleep(ms) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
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
