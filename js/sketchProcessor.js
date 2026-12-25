/**
 * Desktop-Style Portrait Sketch & Color Processor (CORS-Free for TikTok CDN Avatars)
 * - Matches PortraitSketchProcessor.swift:
 *   - Soft feathered alpha edges so portraits blend organically onto parchment (no boxy border)
 *   - Produces both `lineArtCanvas` (light graphite under-sketch for paid tiers) and `sketchCanvas`
 *   - Builds a choreographed artistic anchor path starting from the face/eyes and flowing outward
 * - Never calls getImageData() so TikTok CDN images work 100% cleanly on Safari & Chrome
 */

function loadImageNoCors(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.referrerPolicy = "no-referrer";
    const timer = window.setTimeout(() => {
      reject(new Error("Image load timeout"));
    }, 5500);

    img.onload = () => {
      window.clearTimeout(timer);
      if (img.naturalWidth > 0) {
        resolve(img);
      } else {
        reject(new Error("Empty image"));
      }
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      reject(new Error("Image load failed"));
    };
    img.src = url;
  });
}

/**
 * Prepares desktop-matching portrait canvases:
 * - `sketchCanvas`: Feathered B&W charcoal graphite sketch (viewers) or vibrant feathered color portrait (gifts)
 * - `lineArtCanvas`: Light graphite under-sketch (used in Stage 1 for paid gift tiers)
 * - `anchors`: Choreographed artistic stroke path starting in the eye/face region
 */
export async function preparePortraitSketch({ avatarUrl, avatarUrls = [], username, isColor, size = 320 }) {
  const candidates = [];
  const seen = new Set();
  for (const url of [avatarUrl, ...(Array.isArray(avatarUrls) ? avatarUrls : [])]) {
    if (typeof url === "string" && /^(https?:\/\/|\.\/|\/)/i.test(url) && !seen.has(url)) {
      seen.add(url);
      candidates.push(url);
    }
  }

  let sourceImg = null;
  for (const url of candidates) {
    try {
      sourceImg = await loadImageNoCors(url);
      if (sourceImg) break;
    } catch {
      sourceImg = null;
    }
  }

  const sketchCanvas = document.createElement("canvas");
  sketchCanvas.width = size;
  sketchCanvas.height = size;
  const sCtx = sketchCanvas.getContext("2d");

  let lineArtCanvas = null;

  if (sourceImg) {
    if (!isColor) {
      drawCharcoalSketch(sCtx, sourceImg, size);
    } else {
      drawVibrantColorPortrait(sCtx, sourceImg, size);
      // Stage 1 graphite line-art under-sketch for paid gift tiers
      lineArtCanvas = document.createElement("canvas");
      lineArtCanvas.width = size;
      lineArtCanvas.height = size;
      drawLightLineArt(lineArtCanvas.getContext("2d"), sourceImg, size);
      applyFeatheredEdgeMask(lineArtCanvas.getContext("2d"), size);
    }
  } else {
    drawStylizedBustFallback(sCtx, username, size, isColor);
  }

  // Apply desktop-style soft feathered vignette alpha mask so edges dissolve into parchment paper
  applyFeatheredEdgeMask(sCtx, size);

  const anchors = buildArtisticPortraitAnchors(username || "viewer");

  return {
    sketchCanvas,
    lineArtCanvas,
    anchors,
    width: size,
    height: size
  };
}

function drawCoverSquare(ctx, img, size) {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  const imgRatio = iw / Math.max(1, ih);
  let drawW = size;
  let drawH = size;
  let offX = 0;
  let offY = 0;

  if (imgRatio > 1) {
    drawW = size * imgRatio;
    offX = -(drawW - size) * 0.5;
  } else {
    drawH = size / Math.max(0.01, imgRatio);
    // Slight headroom bias matching desktop PortraitSketchProcessor.swift
    const headroom = imgRatio < 0.92 ? 0.28 : 0.5;
    offY = -(drawH - size) * headroom;
  }
  ctx.drawImage(img, offX, offY, drawW, drawH);
}

/**
 * Tainted-canvas-safe B&W charcoal graphite sketch matching desktop Standard Mode.
 */
function drawCharcoalSketch(ctx, img, size) {
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, size, size);

  ctx.save();
  if ("filter" in ctx) {
    ctx.filter = "grayscale(100%) contrast(155%) brightness(112%)";
  }
  drawCoverSquare(ctx, img, size);
  ctx.filter = "none";
  ctx.restore();

  // Guaranteed grayscale pass for Safari versions without ctx.filter
  ctx.save();
  ctx.globalCompositeOperation = "saturation";
  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, size, size);
  ctx.restore();

  // Subtle hand-drawn graphite cross-hatching texture
  ctx.save();
  ctx.strokeStyle = "rgba(38, 30, 22, 0.085)";
  ctx.lineWidth = 1;
  for (let x = -size; x < size * 2; x += 8) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + size * 0.42, size);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Lighter graphite under-sketch drawn during Stage 1 of paid gift portraits.
 */
function drawLightLineArt(ctx, img, size) {
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, size, size);

  ctx.save();
  ctx.globalAlpha = 0.52;
  if ("filter" in ctx) {
    ctx.filter = "grayscale(100%) contrast(175%) brightness(126%)";
  }
  drawCoverSquare(ctx, img, size);
  ctx.filter = "none";
  ctx.restore();

  ctx.save();
  ctx.globalCompositeOperation = "saturation";
  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, size, size);
  ctx.restore();
}

function drawVibrantColorPortrait(ctx, img, size) {
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, size, size);

  ctx.save();
  if ("filter" in ctx) {
    ctx.filter = "contrast(108%) saturate(118%) brightness(103%)";
  }
  drawCoverSquare(ctx, img, size);
  ctx.filter = "none";
  ctx.restore();
}

/**
 * Feathered rounded-square mask matching desktop PortraitSketchProcessor.computeSquareCornerFade:
 * Keeps portraits shaped as a soft-edged square with rounded corners (NOT a circle!) so they
 * match the rounded-square frame while dissolving gently into the parchment paper.
 */
function applyFeatheredEdgeMask(ctx, size) {
  const maskCanvas = document.createElement("canvas");
  maskCanvas.width = size;
  maskCanvas.height = size;
  const mCtx = maskCanvas.getContext("2d");

  const inset = size * 0.03;
  const innerSize = size - inset * 2;
  const cornerR = size * 0.14;

  // Soft Gaussian feather around a rounded-square silhouette
  mCtx.save();
  if ("filter" in mCtx) {
    mCtx.filter = `blur(${Math.max(4, Math.round(size * 0.028))}px)`;
  }
  mCtx.fillStyle = "#000000";
  roundRectPath(mCtx, inset, inset, innerSize, innerSize, cornerR);
  mCtx.fill();
  mCtx.restore();

  // Fallback soft inner stroke for browsers where ctx.filter is unavailable
  if (!("filter" in mCtx)) {
    mCtx.fillStyle = "#000000";
    roundRectPath(mCtx, inset, inset, innerSize, innerSize, cornerR);
    mCtx.fill();
  }

  ctx.save();
  ctx.globalCompositeOperation = "destination-in";
  ctx.drawImage(maskCanvas, 0, 0);
  ctx.restore();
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

function drawStylizedBustFallback(ctx, username, size, isColor) {
  const hue = hashString(username || "user") % 360;
  ctx.fillStyle = "#f4efe4";
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = isColor ? `hsl(${hue}, 48%, 38%)` : "#4b433b";
  // Head
  ctx.beginPath();
  ctx.ellipse(size * 0.5, size * 0.39, size * 0.18, size * 0.21, 0, 0, Math.PI * 2);
  ctx.fill();
  // Shoulders
  ctx.beginPath();
  ctx.ellipse(size * 0.5, size * 0.84, size * 0.32, size * 0.22, 0, Math.PI, Math.PI * 2);
  ctx.fill();
}

/**
 * Builds an artistic, organic portrait-sketching anchor path matching desktop choreography:
 * Starts at the eyes/brow, flows through nose/cheeks/mouth/jaw, then sweeps hair crown & shoulders.
 */
function buildArtisticPortraitAnchors(seedStr) {
  const seed = hashString(seedStr);
  const jitter = (idx, amp) => {
    const s = Math.sin((seed + idx * 97) * 0.137) * 43758.5453;
    return ((s - Math.floor(s)) * 2 - 1) * amp;
  };

  const baseWaypoints = [
    // Eyes & brows (focal point)
    [0.39, 0.38], [0.46, 0.36], [0.54, 0.36], [0.61, 0.38],
    // Nose bridge & cheeks
    [0.50, 0.45], [0.36, 0.48], [0.64, 0.48], [0.50, 0.53],
    // Mouth & chin
    [0.43, 0.59], [0.57, 0.59], [0.50, 0.66],
    // Jawline & cheekbones sweep
    [0.34, 0.60], [0.28, 0.46], [0.32, 0.30],
    // Hair crown
    [0.44, 0.20], [0.56, 0.20], [0.68, 0.29],
    // Right temple & jaw
    [0.72, 0.46], [0.66, 0.61],
    // Neck & shoulders
    [0.56, 0.72], [0.44, 0.72], [0.28, 0.78], [0.50, 0.82], [0.72, 0.78],
    // Outer artistic shading passes
    [0.78, 0.56], [0.76, 0.32], [0.50, 0.16], [0.24, 0.32], [0.22, 0.58], [0.38, 0.76], [0.62, 0.76]
  ];

  return baseWaypoints.map(([bx, by], idx) => ({
    x: Math.max(0.10, Math.min(0.90, bx + jitter(idx * 2, 0.025))),
    y: Math.max(0.10, Math.min(0.90, by + jitter(idx * 2 + 1, 0.025)))
  }));
}

export function sampleAnchorPath(anchors, progress) {
  if (!anchors || anchors.length === 0) return { x: 0.5, y: 0.5 };
  if (anchors.length === 1) return anchors[0];
  const clamped = Math.max(0, Math.min(1, progress));
  const scaled = clamped * (anchors.length - 1);
  const idx = Math.min(anchors.length - 2, Math.floor(scaled));
  const frac = scaled - idx;
  const a = anchors[idx];
  const b = anchors[idx + 1];
  return {
    x: a.x + (b.x - a.x) * frac,
    y: a.y + (b.y - a.y) * frac
  };
}

function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}
