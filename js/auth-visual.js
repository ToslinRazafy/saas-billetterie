/**
 * Illustration commune aux écrans d'authentification.
 * Aucune image externe : un SVG « billet + QR » est injecté dans
 * chaque élément portant l'attribut [data-auth-art].
 */

const QR_N = 11;
const qrCells = (() => {
  const finder = (x, y) => {
    for (const [zx, zy] of [
      [0, 0],
      [QR_N - 3, 0],
      [0, QR_N - 3],
    ]) {
      const dx = x - zx;
      const dy = y - zy;
      if (dx >= 0 && dx < 3 && dy >= 0 && dy < 3) {
        return (
          dx === 0 ||
          dx === 2 ||
          dy === 0 ||
          dy === 2 ||
          (dx === 1 && dy === 1)
        );
      }
    }
    return null;
  };
  let out = "";
  for (let y = 0; y < QR_N; y++) {
    for (let x = 0; x < QR_N; x++) {
      const found = finder(x, y);
      const on =
        found === null ? (x * 7 + y * 11 + x * y * 3) % 7 < 3 : found;
      if (on) {
        out += `<rect x="${x * 9}" y="${y * 9}" width="7" height="7" rx="1.3"/>`;
      }
    }
  }
  return out;
})();

const star = (x, y, s, o = 0.9) =>
  `<path d="M0 -8 L1.8 -1.8 L8 0 L1.8 1.8 L0 8 L-1.8 1.8 L-8 0 L-1.8 -1.8 Z" fill="#fff" opacity="${o}" transform="translate(${x} ${y}) scale(${s})"/>`;

const ART = `
<svg viewBox="0 0 620 470" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-hidden="true">
  <defs>
    <linearGradient id="av-ticket" x1="120" y1="150" x2="500" y2="380" gradientUnits="userSpaceOnUse">
      <stop stop-color="#ffffff"/>
      <stop offset="1" stop-color="#ece4ff"/>
    </linearGradient>
    <radialGradient id="av-glow" cx="0" cy="0" r="1" gradientTransform="translate(310 240) rotate(90) scale(230)">
      <stop stop-color="#b9a6ff" stop-opacity=".55"/>
      <stop offset="1" stop-color="#b9a6ff" stop-opacity="0"/>
    </radialGradient>
    <filter id="av-shadow" x="-30%" y="-30%" width="160%" height="170%">
      <feDropShadow dx="0" dy="22" stdDeviation="20" flood-color="#140a3a" flood-opacity=".45"/>
    </filter>
    <mask id="av-notch">
      <rect x="80" y="120" width="460" height="260" rx="30" fill="#fff"/>
      <circle cx="80" cy="250" r="16" fill="#000"/>
      <circle cx="540" cy="250" r="16" fill="#000"/>
    </mask>
  </defs>

  <circle cx="310" cy="240" r="235" fill="url(#av-glow)"/>
  <circle cx="310" cy="240" r="186" stroke="#fff" stroke-opacity=".1"/>
  <circle cx="310" cy="240" r="232" stroke="#fff" stroke-opacity=".07" stroke-dasharray="2 12"/>
  ${star(88, 84, 1, 0.85)}
  ${star(540, 120, 0.75, 0.7)}
  ${star(525, 392, 0.9, 0.75)}
  ${star(150, 392, 0.55, 0.55)}

  <g transform="rotate(-7 310 250)" filter="url(#av-shadow)">
    <g mask="url(#av-notch)">
      <rect x="80" y="120" width="460" height="260" rx="30" fill="url(#av-ticket)"/>
      <rect x="81" y="121" width="458" height="258" rx="29" stroke="#d6c9ff" stroke-opacity=".9"/>
    </g>

    <text x="118" y="178" fill="#6d5aa8" font-family="Khand, sans-serif" font-size="13" font-weight="700" letter-spacing="3">BILLET QR</text>
    <text x="116" y="232" fill="#241257" font-family="Khand, sans-serif" font-size="40" font-weight="700" letter-spacing=".5">ADMIT ONE</text>
    <text x="118" y="258" fill="#6d5aa8" font-family="Hind, sans-serif" font-size="12" font-weight="600" letter-spacing="1.5">ENTRÉE UNIQUE · ÉVÉNEMENT 2026</text>

    <path d="M118 284h176" stroke="#b9a6ff" stroke-dasharray="2 6" stroke-linecap="round"/>
    <g fill="#3a22a3" opacity=".9">
      <rect x="118" y="302" width="3" height="34" rx="1.5"/>
      <rect x="125" y="302" width="6" height="34" rx="1.5"/>
      <rect x="135" y="302" width="3" height="34" rx="1.5"/>
      <rect x="142" y="302" width="2" height="34" rx="1"/>
      <rect x="148" y="302" width="6" height="34" rx="1.5"/>
      <rect x="158" y="302" width="3" height="34" rx="1.5"/>
      <rect x="165" y="302" width="2" height="34" rx="1"/>
      <rect x="172" y="302" width="7" height="34" rx="1.5"/>
      <rect x="183" y="302" width="3" height="34" rx="1.5"/>
      <rect x="190" y="302" width="5" height="34" rx="1.5"/>
      <rect x="200" y="302" width="2" height="34" rx="1"/>
      <rect x="207" y="302" width="6" height="34" rx="1.5"/>
    </g>

    <path d="M362 144v224" stroke="#b9a6ff" stroke-dasharray="5 8" stroke-linecap="round"/>

    <g transform="translate(392 176)" fill="#241257">${qrCells}</g>
    <text x="392" y="300" fill="#6d5aa8" font-family="Hind, sans-serif" font-size="11" font-weight="700" letter-spacing="2">SCAN À L'ENTRÉE</text>

    <rect x="392" y="318" width="106" height="26" rx="13" fill="#3a22a3"/>
    <text x="445" y="335" fill="#fff" font-family="Hind, sans-serif" font-size="11" font-weight="700" text-anchor="middle">N° 024 871</text>
  </g>

  <g transform="translate(46 82) rotate(-5)" filter="url(#av-shadow)">
    <rect width="196" height="58" rx="18" fill="#fff"/>
    <circle cx="30" cy="29" r="15" fill="#dcf3e5"/>
    <path d="m23 29 4.5 4.5L37 24" stroke="#0a7a43" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
    <text x="54" y="26" fill="#1c1730" font-family="Hind, sans-serif" font-size="13.5" font-weight="700">Entrée validée</text>
    <text x="54" y="42" fill="#7b7496" font-family="Hind, sans-serif" font-size="10.5">il y a 2 secondes</text>
  </g>

  <g transform="translate(372 366) rotate(5)" filter="url(#av-shadow)">
    <rect width="204" height="58" rx="18" fill="#fff"/>
    <rect x="16" y="14" width="30" height="30" rx="7" fill="#ebe5fd"/>
    <g stroke="#5b3bd8" stroke-width="2.2" stroke-linecap="round" fill="none">
      <path d="M24 22v-2a2 2 0 0 1 2-2h2M34 18h2a2 2 0 0 1 2 2v2M38 36v2a2 2 0 0 1-2 2h-2M28 40h-2a2 2 0 0 1-2-2v-2M22 30h16"/>
    </g>
    <text x="56" y="26" fill="#1c1730" font-family="Hind, sans-serif" font-size="13.5" font-weight="700">Contrôle à l'entrée</text>
    <text x="56" y="42" fill="#7b7496" font-family="Hind, sans-serif" font-size="10.5">scanner depuis un téléphone</text>
  </g>
</svg>`;

for (const el of document.querySelectorAll("[data-auth-art]")) {
  el.innerHTML = ART;
}
