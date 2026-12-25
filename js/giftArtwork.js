/**
 * Vector SVG Gift Artwork Catalog (ported from GiftArtwork.swift)
 * Used as a crisp fallback whenever TikTok CDN giftPictureUrl is absent or fails to load.
 */

export function getGiftSvgDataUri(rawName) {
  const name = String(rawName || "").trim().toLowerCase();
  let inner = "";

  if (name.includes("rose") || name.includes("rosa")) {
    inner = `
      <path d="M60 66 Q60 92 54 112" stroke="#15803d" stroke-width="6" fill="none" stroke-linecap="round"/>
      <ellipse cx="47" cy="79" rx="11" ry="7" fill="#22c55e" stroke="#14532d" stroke-width="2.5"/>
      <ellipse cx="71" cy="83" rx="11" ry="7" fill="#22c55e" stroke="#14532d" stroke-width="2.5"/>
      <circle cx="60" cy="46" r="25" fill="#e11d48" stroke="#881337" stroke-width="3"/>
      <circle cx="60" cy="44" r="16" fill="#f43f5e" stroke="#9f1239" stroke-width="2.2"/>
      <circle cx="60" cy="43" r="8" fill="#fb7185"/>
    `;
  } else if (name.includes("doughnut") || name.includes("donut") || name.includes("dona")) {
    inner = `
      <circle cx="60" cy="60" r="42" fill="#d97706" stroke="#78350f" stroke-width="4"/>
      <circle cx="60" cy="58" r="36" fill="#f472b6"/>
      <circle cx="60" cy="60" r="15" fill="#0f121c" stroke="#78350f" stroke-width="3"/>
      <rect x="42" y="34" width="10" height="4" rx="2" fill="#fde047" transform="rotate(-20 47 36)"/>
      <rect x="68" y="36" width="10" height="4" rx="2" fill="#38bdf8" transform="rotate(25 73 38)"/>
      <rect x="76" y="64" width="10" height="4" rx="2" fill="#4ade80" transform="rotate(-35 81 66)"/>
      <rect x="38" y="72" width="10" height="4" rx="2" fill="#ffffff" transform="rotate(18 43 74)"/>
    `;
  } else if (name.includes("heart") || name.includes("coraz") || name.includes("love") || name.includes("gg")) {
    inner = `
      <path d="M60 100 C25 75 16 48 30 30 C42 16 58 24 60 36 C62 24 78 16 90 30 C104 48 95 75 60 100 Z"
            fill="#f43f5e" stroke="#881337" stroke-width="4"/>
      <ellipse cx="42" cy="40" rx="8" ry="5" fill="#fda4af" opacity="0.8" transform="rotate(-25 42 40)"/>
    `;
  } else if (name.includes("perfume")) {
    inner = `
      <rect x="48" y="20" width="24" height="14" rx="4" fill="#fde047" stroke="#92400e" stroke-width="3"/>
      <rect x="54" y="34" width="12" height="10" fill="#cbd5e1"/>
      <rect x="30" y="44" width="60" height="58" rx="14" fill="#e879f9" stroke="#701a75" stroke-width="3.5"/>
      <rect x="42" y="58" width="36" height="24" rx="6" fill="#fef3c7"/>
    `;
  } else if (name.includes("sunglasses") || name.includes("gafas") || name.includes("lentes")) {
    inner = `
      <rect x="14" y="44" width="40" height="28" rx="10" fill="#0f172a" stroke="#38bdf8" stroke-width="4"/>
      <rect x="66" y="44" width="40" height="28" rx="10" fill="#0f172a" stroke="#38bdf8" stroke-width="4"/>
      <path d="M54 54 L66 54" stroke="#38bdf8" stroke-width="5"/>
    `;
  } else if (name.includes("galaxy") || name.includes("galaxia") || name.includes("universe") || name.includes("planet")) {
    inner = `
      <circle cx="60" cy="60" r="32" fill="#7c3aed" stroke="#c4b5fd" stroke-width="3"/>
      <ellipse cx="60" cy="60" rx="52" ry="18" fill="none" stroke="#38bdf8" stroke-width="5" transform="rotate(-22 60 60)"/>
      <circle cx="44" cy="48" r="4" fill="#fde047"/>
      <circle cx="78" cy="42" r="3" fill="#ffffff"/>
    `;
  } else if (name.includes("crown") || name.includes("corona") || name.includes("lion") || name.includes("legend")) {
    inner = `
      <path d="M18 86 L26 38 L46 60 L60 28 L74 60 L94 38 L102 86 Z"
            fill="#facc15" stroke="#92400e" stroke-width="4" stroke-linejoin="round"/>
      <rect x="20" y="84" width="80" height="14" rx="5" fill="#eab308" stroke="#92400e" stroke-width="3"/>
      <circle cx="60" cy="62" r="6" fill="#ef4444"/>
    `;
  } else if (name.includes("money") || name.includes("dinero") || name.includes("coin")) {
    inner = `
      <rect x="18" y="34" width="84" height="52" rx="10" fill="#22c55e" stroke="#14532d" stroke-width="4"/>
      <circle cx="60" cy="60" r="16" fill="#86efac" stroke="#14532d" stroke-width="3"/>
      <text x="60" y="67" text-anchor="middle" font-size="22" font-weight="900" fill="#14532d">$</text>
    `;
  } else if (name.includes("tiktok") || name.includes("music") || name.includes("nota")) {
    inner = `
      <path d="M74 22 V76 A18 18 0 1 1 56 58 V70 A8 8 0 1 0 64 76 V22 H74 Z" fill="#22d3ee"/>
      <path d="M70 26 V78 A18 18 0 1 1 52 60 V72 A8 8 0 1 0 60 78 V26 C66 36 78 42 90 42 V32 C80 32 74 28 70 26 Z" fill="#f43f5e"/>
    `;
  } else if (name.includes("ice") || name.includes("helado") || name.includes("cone")) {
    inner = `
      <path d="M40 58 L60 108 L80 58 Z" fill="#d97706" stroke="#78350f" stroke-width="3"/>
      <circle cx="60" cy="46" r="22" fill="#f9a8d4" stroke="#be185d" stroke-width="3"/>
      <circle cx="52" cy="34" r="10" fill="#fef08a"/>
    `;
  } else if (name.includes("confetti") || name.includes("party") || name.includes("fiesta")) {
    inner = `
      <path d="M24 96 L48 36 L86 72 Z" fill="#f59e0b" stroke="#92400e" stroke-width="3.5"/>
      <circle cx="78" cy="30" r="6" fill="#22d3ee"/>
      <circle cx="96" cy="46" r="5" fill="#f43f5e"/>
      <circle cx="62" cy="22" r="5" fill="#a855f7"/>
    `;
  } else {
    // Stylized gift box fallback
    inner = `
      <rect x="24" y="46" width="72" height="54" rx="8" fill="#ec4899" stroke="#831843" stroke-width="3.5"/>
      <rect x="18" y="34" width="84" height="18" rx="5" fill="#f472b6" stroke="#831843" stroke-width="3.5"/>
      <rect x="54" y="34" width="12" height="66" fill="#fde047"/>
      <circle cx="48" cy="28" r="10" fill="none" stroke="#fde047" stroke-width="5"/>
      <circle cx="72" cy="28" r="10" fill="none" stroke="#fde047" stroke-width="5"/>
    `;
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">${inner}</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
