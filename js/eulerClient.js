/**
 * Direct Browser WebSocket Client for EulerStream TikTok LIVE API
 * Connects directly from a static GitHub Pages site to:
 *   wss://ws.eulerstream.com?uniqueId=<username>&apiKey=<apiKey>
 */

const EULER_WS_BASE = "wss://ws.eulerstream.com";

export class EulerTikTokClient {
  constructor({ onStatus, onMemberJoin, onGift, onLike, onComment }) {
    this.onStatus = onStatus || (() => {});
    this.onMemberJoin = onMemberJoin || (() => {});
    this.onGift = onGift || (() => {});
    this.onLike = onLike || (() => {});
    this.onComment = onComment || (() => {});

    this.ws = null;
    this.username = "";
    this.apiKey = "";
    this.manualDisconnect = false;
    this.reconnectTimer = null;
    this.keepaliveTimer = null;
    this.reconnectAttempts = 0;
    this.hasConnectedOnce = false;

    // Exact desktop tiktok-worker.mjs streak/combo coalescing + late repeatEnd dedup
    this.pendingCombos = new Map();
    this.flushedComboKeys = new Map();
  }

  get isConnected() {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  get isActive() {
    return (
      this.ws !== null &&
      (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)
    );
  }

  connect(usernameRaw, apiKeyRaw) {
    const username = String(usernameRaw || "").trim().replace(/^@+/, "");
    const apiKey = String(apiKeyRaw || "").trim();

    if (!username) {
      this.onStatus("error", "Ingresa un usuario de TikTok.");
      return;
    }
    if (!apiKey) {
      this.onStatus("error", "Ingresa tu API Key de EulerStream.");
      return;
    }

    this.disconnect(true);
    this.username = username;
    this.apiKey = apiKey;
    this.manualDisconnect = false;
    this.reconnectAttempts = 0;
    this.hasConnectedOnce = false;

    this._openSocket();
  }

  disconnect(silent = false) {
    this.manualDisconnect = true;
    this._clearReconnectTimer();
    this._clearKeepaliveTimer();
    this._flushAllPendingCombos();

    if (this.ws) {
      try {
        this.ws.onopen = null;
        this.ws.onmessage = null;
        this.ws.onerror = null;
        this.ws.onclose = null;
        this.ws.close(1000, "User disconnected");
      } catch {
        // ignore close errors
      }
      this.ws = null;
    }

    if (!silent) {
      this.onStatus("disconnected", "Desconectado");
    }
  }

  _openSocket() {
    this._clearReconnectTimer();
    const params = new URLSearchParams({
      uniqueId: this.username,
      apiKey: this.apiKey
    });
    const url = `${EULER_WS_BASE}?${params.toString()}`;

    this.onStatus("connecting", `Conectando con @${this.username}…`);

    let socket;
    try {
      socket = new WebSocket(url);
    } catch (err) {
      this.onStatus("error", `No se pudo abrir WebSocket: ${err.message || err}`);
      return;
    }

    this.ws = socket;

    socket.onopen = () => {
      if (this.ws !== socket) return;
      this.reconnectAttempts = 0;
      this.hasConnectedOnce = true;
      this._startKeepaliveTimer();
      this.onStatus("connected", `En vivo con @${this.username}`);
    };

    socket.onmessage = (event) => {
      if (this.ws !== socket) return;
      this._handleRawMessage(event.data);
    };

    socket.onerror = () => {
      if (this.ws !== socket) return;
      // Detailed reason arrives in onclose
    };

    socket.onclose = (event) => {
      if (this.ws !== socket) return;
      this.ws = null;
      this._clearKeepaliveTimer();
      this._flushAllPendingCombos();

      if (this.manualDisconnect) {
        this.onStatus("disconnected", "Desconectado");
        return;
      }

      const reason = interpretCloseEvent(event, this.hasConnectedOnce);
      if (reason.fatal) {
        this.onStatus("error", reason.message);
        return;
      }

      // Silently auto-reconnect with capped backoff so mobile NAT/proxy drops never interrupt the LIVE
      this.reconnectAttempts += 1;
      const delayMs = Math.min(10000, 1500 * Math.min(6, this.reconnectAttempts));
      this.onStatus("connecting", `Reconectando con @${this.username}…`);
      this.reconnectTimer = window.setTimeout(() => {
        if (!this.manualDisconnect) {
          this._openSocket();
        }
      }, delayMs);
    };
  }

  _startKeepaliveTimer() {
    this._clearKeepaliveTimer();
    // Periodic lightweight ping keeps mobile/NAT WebSocket sessions alive past 3-minute idle boundaries
    this.keepaliveTimer = window.setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        try {
          this.ws.send(JSON.stringify({ type: "ping" }));
        } catch {
          // ignore
        }
      }
    }, 25000);
  }

  _clearKeepaliveTimer() {
    if (this.keepaliveTimer !== null) {
      window.clearInterval(this.keepaliveTimer);
      this.keepaliveTimer = null;
    }
  }

  _clearReconnectTimer() {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  _handleRawMessage(raw) {
    if (typeof raw !== "string") return;
    let payload;
    try {
      payload = JSON.parse(raw);
    } catch {
      return;
    }
    if (!payload) return;

    if (Array.isArray(payload.messages)) {
      for (const msg of payload.messages) {
        this._dispatchEvent(msg);
      }
      return;
    }
    if (Array.isArray(payload)) {
      for (const msg of payload) {
        this._dispatchEvent(msg);
      }
      return;
    }
    this._dispatchEvent(payload);
  }

  _dispatchEvent(rawMsg) {
    if (!rawMsg || typeof rawMsg !== "object") return;

    const type = String(rawMsg.type || rawMsg.event || rawMsg.method || "");
    const body = rawMsg.data && typeof rawMsg.data === "object" ? rawMsg.data : rawMsg;

    // 1. Viewer Join (WebcastMemberMessage)
    if (type === "WebcastMemberMessage" || type === "member" || type === "join") {
      const user = extractUser(body);
      if (user.username) {
        this.onMemberJoin(user);
      }
      return;
    }

    // 2. Gift (WebcastGiftMessage)
    if (type === "WebcastGiftMessage" || type === "gift") {
      this._handleGiftMessage(body);
      return;
    }

    // 3. Like (WebcastLikeMessage)
    if (type === "WebcastLikeMessage" || type === "like") {
      const user = extractUser(body);
      const likeCount = Math.max(1, Number(body.likeCount ?? body.count ?? 1));
      const totalLikeCount = Number(body.totalLikeCount ?? body.total ?? 0);
      if (user.username || likeCount > 0) {
        this.onLike({
          username: user.username,
          avatarUrl: user.avatarUrl,
          avatarUrls: user.avatarUrls,
          likeCount,
          totalLikeCount: Number.isFinite(totalLikeCount) && totalLikeCount > 0 ? totalLikeCount : 0
        });
      }
      return;
    }

    // 4. Comment / Chat (WebcastChatMessage)
    if (type === "WebcastChatMessage" || type === "chat" || type === "comment") {
      const user = extractUser(body);
      const comment = String(body.comment || body.content || body.text || "").trim();
      if (user.username) {
        this.onComment({
          username: user.username,
          avatarUrl: user.avatarUrl,
          avatarUrls: user.avatarUrls,
          comment
        });
      }
      return;
    }

    // 5. Stream Ended
    if (type === "WebcastControlMessage" && Number(body.action) === 3) {
      this.manualDisconnect = true;
      this.onStatus("disconnected", "El LIVE de TikTok finalizó.");
      this.disconnect(true);
    }
  }

  _handleGiftMessage(msg) {
    const user = extractUser(msg);
    if (!user.username) return;

    const giftDetails = msg.giftDetails || msg.gift || msg.extendedGiftInfo || {};
    const giftType = Number(msg.giftType ?? giftDetails.giftType ?? giftDetails.type ?? 0);
    const isCombo =
      giftType === 1 ||
      giftDetails.combo === true ||
      msg.combo === true ||
      Boolean(msg.groupId && msg.repeatEnd !== undefined);
    const repeatEnd = Boolean(msg.repeatEnd === 1 || msg.repeatEnd === true);

    const giftId = String(msg.giftId ?? giftDetails.id ?? giftDetails.giftId ?? "gift");
    const giftName = String(
      giftDetails.giftName || giftDetails.name || msg.giftName || msg.extendedGiftInfo?.name || "Regalo"
    );
    const giftIconUrl =
      firstUrl(giftDetails.image) ||
      firstUrl(giftDetails.icon) ||
      firstUrl(giftDetails.giftImage) ||
      firstUrl(msg.extendedGiftInfo?.image) ||
      firstUrl(msg.extendedGiftInfo?.icon) ||
      firstUrl(msg.giftImage) ||
      firstUrl(giftDetails.giftPictureUrl) ||
      firstUrl(msg.giftPictureUrl) ||
      "";
    const unitCoins = resolveUnitCoins(msg, giftDetails);
    const repeatCount = Math.max(1, Number(msg.repeatCount) || Number(msg.comboCount) || 1);

    const payload = {
      username: user.username,
      avatarUrl: user.avatarUrl,
      avatarUrls: user.avatarUrls,
      giftName,
      giftIconUrl,
      repeatCount,
      coins: Math.max(1, unitCoins * repeatCount)
    };

    const groupId = msg.groupId ? String(msg.groupId) : "";
    const comboKey = `${user.username.toLowerCase()}|${giftId || giftName}|${groupId}`;
    const now = Date.now();

    if (this.flushedComboKeys.size > 200) {
      for (const [k, ts] of this.flushedComboKeys.entries()) {
        if (now - ts > 8000) this.flushedComboKeys.delete(k);
      }
    }

    // Mid-streak packet: coalesce until repeatEnd or 1800ms idle failsafe (exact desktop logic)
    if (isCombo && !repeatEnd) {
      const existing = this.pendingCombos.get(comboKey);
      if (existing) {
        window.clearTimeout(existing.timer);
      }
      const mergedPayload = {
        ...payload,
        avatarUrl: payload.avatarUrl || (existing ? existing.payload.avatarUrl : ""),
        avatarUrls: payload.avatarUrls.length > 0 ? payload.avatarUrls : (existing ? existing.payload.avatarUrls : []),
        giftIconUrl: payload.giftIconUrl || (existing ? existing.payload.giftIconUrl : ""),
        repeatCount: Math.max(payload.repeatCount, existing ? existing.payload.repeatCount : 1),
        coins: Math.max(payload.coins, existing ? existing.payload.coins : 1)
      };
      const timer = window.setTimeout(() => {
        this.pendingCombos.delete(comboKey);
        this.flushedComboKeys.set(comboKey, Date.now());
        this.onGift(mergedPayload);
      }, 1800);
      this.pendingCombos.set(comboKey, { timer, payload: mergedPayload });
      return;
    }

    // Streak-end packet: flush immediately, or skip if already emitted by timeout failsafe
    if (isCombo && repeatEnd) {
      const existing = this.pendingCombos.get(comboKey);
      if (existing) {
        window.clearTimeout(existing.timer);
        this.pendingCombos.delete(comboKey);
      } else if (this.flushedComboKeys.has(comboKey) && now - this.flushedComboKeys.get(comboKey) < 6000) {
        // Already emitted via timeout failsafe; skip duplicate late repeatEnd
        return;
      }
      this.flushedComboKeys.set(comboKey, now);
    }

    this.onGift(payload);
  }

  _flushAllPendingCombos() {
    for (const [key, item] of this.pendingCombos.entries()) {
      if (item.timer) window.clearTimeout(item.timer);
      this.pendingCombos.delete(key);
    }
    this.flushedComboKeys.clear();
  }
}

function resolveUnitCoins(msg, details) {
  const candidates = [
    details.diamondCount,
    details.diamond_count,
    msg.diamondCount,
    msg.diamond_count,
    msg.giftInfo?.diamondCount,
    msg.gift?.diamondCount,
    msg.extendedGiftInfo?.diamondCount,
    msg.coins
  ];
  for (const val of candidates) {
    const n = Number(val);
    if (Number.isFinite(n) && n > 0) return Math.round(n);
  }
  return 1;
}

function extractUser(body) {
  // Prioritize explicit viewer objects; only fall back to body if no nested user object exists
  const u = body.user || body.sender || body.liker || body;
  const username = String(
    u.uniqueId || u.unique_id || u.displayId || u.nickname || u.name ||
    body.uniqueId || body.displayId || body.nickname || ""
  )
    .trim()
    .replace(/^@+/, "");

  const avatarUrls = collectAvatarUrls(u);
  const avatarUrl = avatarUrls[0] || "";

  return { username, avatarUrl, avatarUrls };
}

/**
 * Collects all valid HTTP avatar URLs from a TikTok user object (matching desktop tiktok-worker.mjs),
 * prioritizing browser-friendly .jpeg / .jpg / .png / .webp over .heic / .avif.
 */
function collectAvatarUrls(src) {
  if (!src || typeof src !== "object") return [];
  const fields = [
    src.avatarLarger,
    src.avatarLarge,
    src.profilePictureLarge,
    src.avatarMedium,
    src.profilePictureMedium,
    src.profilePictureUrl,
    src.profilePicture,
    src.avatarThumb,
    src.avatar_thumb,
    src.avatar_medium,
    src.avatar_larger,
    src.avatarUrl
  ];

  const seen = new Set();
  const preferred = [];
  const fallback = [];

  for (const field of fields) {
    const urls = extractUrlList(field);
    for (const raw of urls) {
      if (seen.has(raw)) continue;
      seen.add(raw);
      if (/\.(jpe?g|png|webp)(\?|$)/i.test(raw)) {
        preferred.push(raw);
      } else {
        fallback.push(raw);
      }
    }
  }

  return [...preferred, ...fallback];
}

function extractUrlList(field) {
  if (!field) return [];
  if (typeof field === "string") {
    return /^https?:\/\//i.test(field) ? [field] : [];
  }
  if (Array.isArray(field)) {
    return field.filter((item) => typeof item === "string" && /^https?:\/\//i.test(item));
  }
  if (typeof field === "object") {
    const candidates = [
      field.urlList,
      field.url,
      field.urls,
      field.urlListList,
      field.url_list
    ];
    const out = [];
    for (const c of candidates) {
      if (typeof c === "string" && /^https?:\/\//i.test(c)) {
        out.push(c);
      } else if (Array.isArray(c)) {
        for (const item of c) {
          if (typeof item === "string" && /^https?:\/\//i.test(item)) {
            out.push(item);
          }
        }
      }
    }
    return out;
  }
  return [];
}

function firstUrl(list) {
  const urls = extractUrlList(list);
  return urls.find((u) => /\.(jpe?g|png|webp)(\?|$)/i.test(u)) || urls[0] || "";
}

function interpretCloseEvent(event, hasConnectedOnce = false) {
  const code = event?.code || 0;
  const rawReason = String(event?.reason || "").trim();

  if (code === 4001 || code === 4003 || code === 4401 || code === 4403) {
    return {
      fatal: true,
      message: rawReason || "API Key de EulerStream inválida o sin permisos."
    };
  }
  if (!hasConnectedOnce && (code === 4004 || code === 4404 || /offline|not live/i.test(rawReason))) {
    return {
      fatal: true,
      message: rawReason || "El usuario no está en LIVE en este momento."
    };
  }
  if (code === 4029 || code === 4429) {
    return {
      fatal: true,
      message: rawReason || "Límite de peticiones de EulerStream alcanzado."
    };
  }
  return {
    fatal: false,
    message: rawReason || `Conexión cerrada (${code || "red"})`
  };
}
