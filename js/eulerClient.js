/**
 * Direct Browser WebSocket Client for EulerStream TikTok LIVE API
 * Connects directly from a static GitHub Pages site to:
 *   wss://ws.eulerstream.com?uniqueId=<username>&apiKey=<apiKey>
 */

const EULER_WS_BASE = "wss://ws.eulerstream.com";

export class EulerTikTokClient {
  constructor({ onStatus, onMemberJoin, onGift }) {
    this.onStatus = onStatus || (() => {});
    this.onMemberJoin = onMemberJoin || (() => {});
    this.onGift = onGift || (() => {});

    this.ws = null;
    this.username = "";
    this.apiKey = "";
    this.manualDisconnect = false;
    this.reconnectTimer = null;
    this.reconnectAttempts = 0;

    // Coalesce TikTok streak/combo gifts before emitting
    this.pendingCombos = new Map();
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

    this._openSocket();
  }

  disconnect(silent = false) {
    this.manualDisconnect = true;
    this._clearReconnectTimer();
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
      this.onStatus("connected", `En vivo con @${this.username}`);
    };

    socket.onmessage = (event) => {
      if (this.ws !== socket) return;
      this._handleRawMessage(event.data);
    };

    socket.onerror = () => {
      if (this.ws !== socket) return;
      // Detailed reason will arrive in onclose
    };

    socket.onclose = (event) => {
      if (this.ws !== socket) return;
      this.ws = null;
      this._flushAllPendingCombos();

      if (this.manualDisconnect) {
        this.onStatus("disconnected", "Desconectado");
        return;
      }

      const reason = interpretCloseEvent(event);
      if (reason.fatal) {
        this.onStatus("error", reason.message);
        return;
      }

      this.reconnectAttempts += 1;
      if (this.reconnectAttempts > 5) {
        this.onStatus("error", `${reason.message} (reintentos agotados)`);
        return;
      }

      const delayMs = Math.min(12000, 1800 * this.reconnectAttempts);
      this.onStatus("connecting", `${reason.message} · Reintentando…`);
      this.reconnectTimer = window.setTimeout(() => {
        if (!this.manualDisconnect) {
          this._openSocket();
        }
      }, delayMs);
    };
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

    // EulerStream typically wraps events in { messages: [...] }, or sends a single event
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

    // 3. Stream Ended
    if (type === "WebcastControlMessage" && Number(body.action) === 3) {
      this.manualDisconnect = true;
      this.onStatus("disconnected", "El LIVE de TikTok finalizó.");
      this.disconnect(true);
    }
  }

  _handleGiftMessage(msg) {
    const user = extractUser(msg);
    if (!user.username) return;

    const giftDetails = msg.giftDetails || msg.gift || {};
    const giftType = Number(giftDetails.giftType ?? msg.giftType ?? 0);
    const giftId = String(msg.giftId ?? giftDetails.id ?? giftDetails.giftId ?? "gift");
    const giftName = String(
      giftDetails.giftName || giftDetails.name || msg.giftName || "Regalo"
    );
    const unitCoins = Number(
      giftDetails.diamondCount ?? msg.diamondCount ?? msg.coins ?? 1
    );
    const repeatCount = Math.max(1, Number(msg.repeatCount ?? msg.combo ?? 1));
    const repeatEnd = Boolean(msg.repeatEnd === 1 || msg.repeatEnd === true);

    // Non-streakable gift (giftType !== 1) -> emit immediately
    if (giftType !== 1) {
      this.onGift({
        username: user.username,
        avatarUrl: user.avatarUrl,
        giftName,
        repeatCount,
        coins: Math.max(1, unitCoins * repeatCount)
      });
      return;
    }

    // Streakable gift -> coalesce until repeatEnd or 2.2s idle
    const comboKey = `${user.username.toLowerCase()}::${giftId}`;
    const prev = this.pendingCombos.get(comboKey);
    if (prev && prev.timer) {
      window.clearTimeout(prev.timer);
    }

    const record = {
      username: user.username,
      avatarUrl: user.avatarUrl || (prev ? prev.avatarUrl : ""),
      giftName,
      repeatCount: Math.max(repeatCount, prev ? prev.repeatCount : 1),
      unitCoins: Math.max(1, unitCoins),
      timer: null
    };

    if (repeatEnd) {
      this.pendingCombos.delete(comboKey);
      this.onGift({
        username: record.username,
        avatarUrl: record.avatarUrl,
        giftName: record.giftName,
        repeatCount: record.repeatCount,
        coins: Math.max(1, record.unitCoins * record.repeatCount)
      });
    } else {
      record.timer = window.setTimeout(() => {
        const latest = this.pendingCombos.get(comboKey);
        if (!latest) return;
        this.pendingCombos.delete(comboKey);
        this.onGift({
          username: latest.username,
          avatarUrl: latest.avatarUrl,
          giftName: latest.giftName,
          repeatCount: latest.repeatCount,
          coins: Math.max(1, latest.unitCoins * latest.repeatCount)
        });
      }, 2200);
      this.pendingCombos.set(comboKey, record);
    }
  }

  _flushAllPendingCombos() {
    for (const [key, item] of this.pendingCombos.entries()) {
      if (item.timer) window.clearTimeout(item.timer);
      this.pendingCombos.delete(key);
    }
  }
}

function extractUser(body) {
  const u = body.user || body.sender || body;
  const username = String(
    u.uniqueId || u.nickname || body.uniqueId || body.nickname || ""
  )
    .trim()
    .replace(/^@+/, "");

  const avatarUrl =
    firstUrl(u.profilePicture?.urlList) ||
    firstUrl(u.profilePicture?.urls) ||
    firstUrl(u.avatarThumb?.urlList) ||
    firstUrl(u.avatarMedium?.urlList) ||
    u.profilePictureUrl ||
    body.profilePictureUrl ||
    "";

  return { username, avatarUrl };
}

function firstUrl(list) {
  if (!Array.isArray(list) || list.length === 0) return "";
  const valid = list.find((item) => typeof item === "string" && item.startsWith("http"));
  return valid || "";
}

function interpretCloseEvent(event) {
  const code = event?.code || 0;
  const rawReason = String(event?.reason || "").trim();

  if (code === 4001 || code === 4003 || code === 4401 || code === 4403) {
    return {
      fatal: true,
      message: rawReason || "API Key de EulerStream inválida o sin permisos."
    };
  }
  if (code === 4004 || code === 4404 || /offline|not live/i.test(rawReason)) {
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
