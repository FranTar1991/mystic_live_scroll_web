/**
 * Portrait Sketch & Color Processor + Feathered Brush Reveal
 * - Loads TikTok avatar with CORS anonymous when allowed
 * - Falls back cleanly to a hand-drawn charcoal/color monogram portrait if CDN blocks pixel reads
 * - Produces crisp offscreen canvases ready for progressive brush reveal on the parchment sheet
 */

const DEFAULT_PORTRAIT_SRC = "./assets/default-portrait.jpg";

let fallbackImgPromise = null;

function loadImage(url, anonymous = true) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (anonymous) {
      img.crossOrigin = "anonymous";
    }
    const timer = window.setTimeout(() => {
      reject(new Error("Image load timeout"));
    }, 4500);

    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      reject(new Error("Image load failed"));
    };
    img.src = url;
  });
}

function getDefaultPortraitImage() {
  if (!fallbackImgPromise) {
    fallbackImgPromise = loadImage(DEFAULT_PORTRAIT_SRC, false).catch(() => null);
  }
  return fallbackImgPromise;
}

/**
 * Prepares a square portrait offscreen canvas (B&W charcoal sketch for viewers,
 * vibrant warm portrait for gifters).
 */
export async function preparePortraitCanvas({ avatarUrl, username, isColor, size = 280 }) {
  const off = document.createElement("canvas");
  off.width = size;
  off.height = size;
  const ctx = off.getContext("2d", { willReadFrequently: !isColor });

  let sourceImg = null;
  if (avatarUrl) {
    try {
      sourceImg = await loadImage(avatarUrl, true);
    } catch {
      sourceImg = null;
    }
  }

  if (!sourceImg) {
    sourceImg = await getDefaultPortraitImage();
  }

  if (sourceImg && sourceImg.naturalWidth > 0) {
    drawCoverSquare(ctx, sourceImg, size);
    if (!isColor) {
      applyCharcoalSketchFilter(ctx, size);
    } else {
      applyWarmColorFinish(ctx, size);
    }
  } else {
    drawStylizedMonogramPortrait(ctx, username, size, isColor);
  }

  // Soft vignette frame so portrait blends naturally onto parchment
  const grad = ctx.createRadialGradient(
    size * 0.5,
    size * 0.5,
    size * 0.34,
    size * 0.5,
    size * 0.5,
    size * 0.52
  );
  grad.addColorStop(0, "rgba(0,0,0,0)");
  grad.addColorStop(1, isColor ? "rgba(38,24,12,0.22)" : "rgba(56,42,26,0.28)");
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

function applyCharcoalSketchFilter(ctx, size) {
  try {
    const imgData = ctx.getImageData(0, 0, size, size);
    const data = imgData.data;

    // Convert to high-contrast warm graphite sketch
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      let lum = 0.299 * r + 0.587 * g + 0.114 * b;

      // Boost sketch contrast and paper highlights
      lum = (lum - 128) * 1.42 + 138;
      lum = Math.max(18, Math.min(246, lum));

      // Slight warm charcoal tint so it sits organically on cream parchment
      data[i] = Math.min(255, lum * 1.02);
      data[i + 1] = lum * 0.99;
      data[i + 2] = lum * 0.93;
    }

    ctx.putImageData(imgData, 0, 0);

    // Subtle diagonal pencil cross-hatch overlay
    ctx.save();
    ctx.strokeStyle = "rgba(42, 33, 24, 0.09)";
    ctx.lineWidth = 1;
    for (let x = -size; x < size * 2; x += 9) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + size * 0.45, size);
      ctx.stroke();
    }
    ctx.restore();
  } catch {
    // Tainted canvas fallback: apply grayscale via CSS-like composite
    ctx.save();
    ctx.globalCompositeOperation = "saturation";
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, size, size);
    ctx.restore();
  }
}

function applyWarmColorFinish(ctx, size) {
  ctx.save();
  ctx.globalCompositeOperation = "soft-light";
  ctx.fillStyle = "rgba(255, 224, 178, 0.16)";
  ctx.fillRect(0, 0, size, size);
  ctx.restore();
}

function drawStylizedMonogramPortrait(ctx, username, size, isColor) {
  const hue = hashString(username || "user") % 360;
  ctx.fillStyle = isColor ? `hsl(${hue}, 58%, 34%)` : "#e7dcc2";
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = isColor ? "rgba(255,255,255,0.92)" : "#33291f";
  ctx.font = `800 ${Math.round(size * 0.42)}px Outfit, sans-serif`;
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
