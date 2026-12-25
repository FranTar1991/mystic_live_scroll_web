const STORAGE_KEY = "mystic_live_scroll_web_credentials_v1";
const MAX_PROFILES = 10;

export function normalizeUsername(raw) {
  return String(raw || "")
    .trim()
    .replace(/^@+/, "")
    .replace(/\s+/g, "");
}

export function loadCredentialsState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return { lastUsername: "", lastApiKey: "", profiles: [] };
    }
    const parsed = JSON.parse(raw);
    const profiles = Array.isArray(parsed.profiles)
      ? parsed.profiles.filter((p) => p && typeof p.username === "string" && p.username.trim())
      : [];
    return {
      lastUsername: typeof parsed.lastUsername === "string" ? parsed.lastUsername : "",
      lastApiKey: typeof parsed.lastApiKey === "string" ? parsed.lastApiKey : "",
      profiles
    };
  } catch {
    return { lastUsername: "", lastApiKey: "", profiles: [] };
  }
}

export function saveCredentials(usernameRaw, apiKeyRaw) {
  const username = normalizeUsername(usernameRaw);
  const apiKey = String(apiKeyRaw || "").trim();
  const state = loadCredentialsState();

  state.lastUsername = username;
  state.lastApiKey = apiKey;

  if (username) {
    const lower = username.toLowerCase();
    const filtered = state.profiles.filter((p) => p.username.toLowerCase() !== lower);
    filtered.unshift({
      username,
      apiKey,
      updatedAt: Date.now()
    });
    state.profiles = filtered.slice(0, MAX_PROFILES);
  }

  persistState(state);
  return state;
}

export function removeSavedProfile(usernameRaw) {
  const lower = normalizeUsername(usernameRaw).toLowerCase();
  const state = loadCredentialsState();
  state.profiles = state.profiles.filter((p) => p.username.toLowerCase() !== lower);
  if (state.lastUsername.toLowerCase() === lower) {
    const next = state.profiles[0];
    state.lastUsername = next ? next.username : "";
    state.lastApiKey = next ? next.apiKey : "";
  }
  persistState(state);
  return state;
}

function persistState(state) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore private browsing quota errors
  }
}
