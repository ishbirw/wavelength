'use strict';

// Shared SVG dial for the host screen and the phones. It is a fan-shaped scale
// with a pivoting needle, styled after the look of the Wavelength board.
//
// Dial.render(container, { needle, target, zones, showTarget })
//   needle      0-100 position of the needle
//   target      0-100 secret target (or null)
//   zones       the zone list from the server (name + halfWidth)
//   showTarget  draw the target and zone wedges (only once revealed, or for the clue-giver)

(function () {
  const CX = 300;
  const CY = 330;
  const R = 280; // outer radius of the dial
  const RIN = 120; // inner radius of the dial band
  const PIVOT_R = 26;
  const COLORS = { bullseye: '#e8673c', near: '#f6c453', outer: '#8fd0bf' };
  // Each zone also has its own edge pattern, so the zones can be told apart without colour.
  const PATTERNS = { bullseye: '', near: '16 9', outer: '4 7' };

  // Value 0 is the far left of the arc, 100 the far right, 50 straight up.
  function point(r, v) {
    const a = Math.PI * (1 - v / 100);
    return [CX + r * Math.cos(a), CY - r * Math.sin(a)];
  }

  // Annular wedge from value v1 to v2 between radii r1 (inner) and r2 (outer).
  function wedge(v1, v2, r1, r2) {
    const [x1, y1] = point(r2, v1);
    const [x2, y2] = point(r2, v2);
    const [x3, y3] = point(r1, v2);
    const [x4, y4] = point(r1, v1);
    return `M${x1},${y1} A${r2},${r2} 0 0 1 ${x2},${y2} L${x3},${y3} A${r1},${r1} 0 0 0 ${x4},${y4} Z`;
  }

  function build(container) {
    container.innerHTML = `
      <svg viewBox="0 0 600 350" class="dial-svg" role="img" aria-label="Wavelength dial">
        <rect x="0" y="0" width="600" height="350" rx="26" class="dial-board"/>
        <path d="${wedge(0, 100, RIN, R)}" class="dial-face"/>
        <g class="dial-zones"></g>
        <g class="dial-target"></g>
        <g class="dial-needle">
          <line x1="${CX}" y1="${CY}" x2="${CX}" y2="${CY - R + 22}" class="dial-needle-line"/>
          <circle cx="${CX}" cy="${CY}" r="${PIVOT_R}" class="dial-pivot"/>
        </g>
      </svg>`;
    container.querySelector('.dial-needle').style.transformOrigin = `${CX}px ${CY}px`;
  }

  function render(container, opts) {
    const { needle = 50, target = null, zones = [], showTarget = false } = opts;
    if (!container.querySelector('svg')) build(container);

    const zoneGroup = container.querySelector('.dial-zones');
    const targetGroup = container.querySelector('.dial-target');

    if (showTarget && target !== null) {
      // Draw the widest zone first so the bullseye sits on top.
      zoneGroup.innerHTML = zones
        .slice()
        .reverse()
        .map((z) => {
          const v1 = Math.max(0, target - z.halfWidth);
          const v2 = Math.min(100, target + z.halfWidth);
          const dash = PATTERNS[z.name] ? ` stroke-dasharray="${PATTERNS[z.name]}"` : '';
          return `<path d="${wedge(v1, v2, RIN, R)}" fill="${COLORS[z.name]}" stroke="#1b1b1b" stroke-width="5"${dash} class="dial-zone"/>`;
        })
        .join('');

      const [ax, ay] = point(RIN - 12, target);
      const [bx, by] = point(R + 12, target);
      const [mx, my] = point((RIN + R) / 2, target);
      targetGroup.innerHTML = `
        <line x1="${ax}" y1="${ay}" x2="${bx}" y2="${by}" class="dial-target-line"/>
        <circle cx="${mx}" cy="${my}" r="13" class="dial-target-dot"/>`;
    } else {
      zoneGroup.innerHTML = '';
      targetGroup.innerHTML = '';
    }

    // Needle points straight up at 50 and rotates clockwise towards 100.
    container.querySelector('.dial-needle').style.transform = `rotate(${(needle - 50) * 1.8}deg)`;
    // Give screen readers the needle position in words, not just the picture
    container.querySelector('.dial-svg').setAttribute(
      'aria-label',
      `Wavelength dial, needle at ${needle} on a scale from 0 (far left) to 100 (far right)`
    );
  }

  // Playful names for each zone, shown on both the projector and the phones.
  const ZONE_TEXT = {
    bullseye: 'Bullseye! Nailed it',
    near: 'So close',
    outer: 'Close enough',
    miss: 'Miss, better luck next time',
  };
  function zoneLabel(zone) {
    return ZONE_TEXT[zone] || zone;
  }

  window.Dial = { render, zoneLabel };
})();
