/**
 * Portrait Sketch & Color Processor (CORS-Free for TikTok CDN Avatars)
 * - Loads TikTok CDN avatars WITHOUT crossOrigin so the browser never blocks them
 * - Never calls getImageData() so tainted canvases work 100% smoothly in Safari & Chrome
 * - Applies crisp B&W charcoal graphite styling using canvas filter + saturation composite
 * - Only falls back to a stylized monogram if the viewer truly has no loadable avatar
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
 * Prepares a square portrait offscreen canvas using the viewer's real TikTok profile picture:
 * - B&W charcoal pencil sketch for free viewers
 * - Warm studio color portrait for gifters
 */
export async function preparePortraitCanvas({ avatarUrl, avatarUrls = [], username, isColor, size = 280 }) {
  const off = document.createElement("canvas");
  off.width = size;
  off.height = size;
  const ctx = off.getContext("2d");

  const candidates = [];
  const seen = new Set();
  for (const url of [avatarUrl, ...(Array.isArray(avatarUrls) ? avatarUrls : [])]) {
    if (typeof url === "string" && /^https?:\/\//i.test(url) && !seen.has(url)) {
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

  if (sourceImg) {
    if (!isColor) {
      drawCharcoalSketch(ctx, sourceImg, size);
    } else {
      drawWarmColorPortrait(ctx, sourceImg, size);
    }
  } else {
    drawStylizedMonogramPortrait(ctx, username, size, isColor);
  }

  // Soft edge vignette so portrait blends naturally onto parchment paper
  const grad = ctx.createRadialGradient(
    size * 0.5,
    size * 0.5,
    size * 0.34,
    size * 0.5,
    size * 0.5,
    size * 0.52
  );
  grad.addColorStop(0, "rgba(0,0,0,0)");
  grad.addColorStop(1, isColor ? "rgba(38,24,12,0.20)" : "rgba(56,42,26,0.26)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  return off;
}

function drawCoverSquare(ctx, img, size) {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  const side = Math.min(iw, ih);
  const sx = (iw - side) * 0.5;
  const sy = (ih - side) * 0.5;
  ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
}

/**
 * Tainted-canvas-safe B&W charcoal graphite sketch (zero getImageData calls).
 * Works across iOS Safari, Android Chrome, and Desktop browsers with TikTok CDN images.
 */
function drawCharcoalSketch(ctx, img, size) {
  ctx.save();
  // Use hardware canvas filter where supported (Chrome, Firefox, Safari 18+)
  if ("filter" in ctx) {
    ctx.filter = "grayscale(100%) contrast(148%) brightness(108%)";
  }
  drawCoverSquare(ctx, img, size);
  ctx.filter = "none";
  ctx.restore();

  // Guaranteed grayscale fallback for older Safari versions where ctx.filter is ignored
  ctx.save();
  ctx.globalCompositeOperation = "saturation";
  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, size, size);
  ctx.restore();

  // Subtle warm paper-charcoal tone
  ctx.save();
  ctx.globalCompositeOperation = "multiply";
  ctx.fillStyle = "rgba(244, 236, 218, 0.32)";
  ctx.fillRect(0, 0, size, size);
  ctx.restore();

  // Fine diagonal pencil shading strokes
  ctx.save();
  ctx.strokeStyle = "rgba(38, 30, 22, 0.09)";
  ctx.lineWidth = 1;
  for (let x = -size; x < size * 2; x += 9) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + size * 0.45, size);
    ctx.stroke();
  }
  ctx.restore();
}

function drawWarmColorPortrait(ctx, img, size) {
  ctx.save();
  if ("filter" in ctx) {
    ctx.filter = "contrast(106%) saturate(112%)";
  }
  drawCoverSquare(ctx, img, size);
  ctx.filter = "none";
  ctx.restore();

  ctx.save();
  ctx.globalCompositeOperation = "soft-light";
  ctx.fillStyle = "rgba(255, 224, 178, 0.14)";
  ctx.fillRect(0, 0, size, size);
  ctx.restore();
}

function drawStylizedMonogramPortrait(ctx, username, size, isColor) {
  const hue = hashString(username || "user") % 360;
  ctx.fillStyle = isColor ? `hsl(${hue}, 58%, 34%)` : "#e7dcc2";
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = isColor ? "rgba(255,255,255,0.92)" : "#33291f";
  ctx.font = `800 ${Math.round(size * 0.40)}px Outfit, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const initials = (username || "?").slice(0, 2).toUpperCase();
  ctx.fillText(initials, size * 0.5, size * 0.52);
}

function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}
