/**
 * Desktop-Matching Fake Portrait Placeholder Scheduler
 * Ported from FakePortraitPlaceholder.swift:
 * - Uses believable non-famous portrait photos + usernames copied from desktop plotter-portraits/
 * - NEVER enqueued into real viewerQueue or giftQueue
 * - NEVER scored in Ranking, Podium, or Likes/Comments
 * - ONLY draws when the real portrait queue is completely empty (real portraits always have priority!)
 */

import { GIFT_TIERS } from "./domain.js?v=20";

const FAKE_PORTRAIT_PREF_KEY = "mystic_live_scroll_web_fake_portraits_v1";

const FAKE_PORTRAIT_FILES = [
  "alex.mendez.jpg",
  "andy.guzman.jpg",
  "ari_castro.jpg",
  "ash.herrera.jpg",
  "cam_ortiz.jpg",
  "casey.ibarra.jpg",
  "charlie_v.jpg",
  "chris_vega.jpg",
  "dani.flores.jpg",
  "drew_rios.jpg",
  "eli.vargas.jpg",
  "fer_ramirez.jpg",
  "fran.silva.jpg",
  "gaby_navarro.jpg",
  "jordan.soto.jpg",
  "jules.diaz.jpg",
  "kairo.mx.jpg",
  "kim.delgado.jpg",
  "kris.lopez.jpg",
  "lu_aguilar.jpg",
  "mar_perez88.jpg",
  "max_romero.jpg",
  "milo_gomez.jpg",
  "nico.cruz21.jpg",
  "noa_medina.jpg",
  "nova_craft.jpg",
  "pat.ruiz.jpg",
  "pixel_nomad.jpg",
  "ren.castillo.jpg",
  "river.waves.jpg",
  "ro_sanchez.jpg",
  "sam_torres94.jpg",
  "sasha_luna.jpg",
  "sky.drifter22.jpg",
  "sol.coffee.jpg",
  "sunny_days09.jpg",
  "tavo.m95.jpg",
  "toni.reyes.jpg",
  "val.morales.jpg",
  "vibe_luna.jpg"
];

export function loadFakePortraitsEnabled() {
  try {
    return localStorage.getItem(FAKE_PORTRAIT_PREF_KEY) === "1";
  } catch {
    return false;
  }
}

export function saveFakePortraitsEnabled(enabled) {
  try {
    localStorage.setItem(FAKE_PORTRAIT_PREF_KEY, enabled ? "1" : "0");
  } catch {
    // ignore storage errors
  }
}

export class FakePortraitPlaceholderScheduler {
  constructor() {
    this.lastPickedIndex = -1;
    this.samples = FAKE_PORTRAIT_FILES.map((file) => ({
      username: file.replace(/\.jpg$/i, ""),
      avatarUrl: `./assets/fake-portraits/${file}`
    }));
  }

  shouldDrawPlaceholder({ enabled, realQueueIsEmpty, isManuallyPaused, isRecapHold }) {
    return Boolean(enabled && realQueueIsEmpty && !isManuallyPaused && !isRecapHold);
  }

  nextPlaceholderJob() {
    if (this.samples.length === 0) return null;

    let idx = Math.floor(Math.random() * this.samples.length);
    if (this.samples.length > 1 && idx === this.lastPickedIndex) {
      idx = (idx + 1) % this.samples.length;
    }
    this.lastPickedIndex = idx;

    const sample = this.samples[idx];
    const now = Date.now();
    return {
      id: `placeholder_${idx}_${now}`,
      key: `placeholder_${idx}`,
      username: sample.username,
      avatarUrl: sample.avatarUrl,
      avatarUrls: [sample.avatarUrl],
      tier: GIFT_TIERS.viewer,
      coins: 0,
      giftName: "",
      giftIconUrl: "",
      repeatCount: 1,
      isPlaceholder: true,
      createdAt: now
    };
  }
}
