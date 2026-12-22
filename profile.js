// 8 x 8 ordered dither: tone comes from how many dots are set, not from their colour
const BAYER = Array.from({ length: 64 }, (_, i) => {
  let v = 0;
  for (let b = 0; b < 3; b++) {
    const x = i >> b & 1, y = i >> (b + 3) & 1;
    v = v * 4 + (x ^ y) * 2 + y;
  }
  return (v + 0.5) / 64;
});

// altitude in metres to rgb, blended between the CSS stops
function altitudeTint(cs) {
  const stops = [[1300, '--forest'], [1700, '--meadow'], [2250, '--rock'], [2650, '--summit']]
    .map(([m, v]) => [m, cs.getPropertyValue(v).trim().match(/\w\w/g).map((c) => parseInt(c, 16))]);
  return (m) => {
    let i = 0;
    while (i < stops.length - 2 && m > stops[i + 1][0]) i++;
    const t = Math.max(0, Math.min(1, (m - stops[i][0]) / (stops[i + 1][0] - stops[i][0])));
    return stops[i][1].map((c, k) => c + (stops[i + 1][1][k] - c) * t);
  };
}

// the sun over the walk, as a direction in the terrain's world (x east, z
// south) and its elevation in radians. Good to a fraction of a degree.
function sunAt(ms) {
  const rad = Math.PI / 180, lat = 46.66 * rad, lon = 7.98 * rad, tilt = 23.4397 * rad;
  const d = ms / 864e5 - 10957.5, M = (357.5291 + 0.98560028 * d) * rad;
  const l = M + (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 102.9372 + 180) * rad;
  const dec = Math.asin(Math.sin(l) * Math.sin(tilt));
  const hour = (280.16 + 360.9856235 * d) * rad + lon - Math.atan2(Math.sin(l) * Math.cos(tilt), Math.cos(l));
  const az = Math.atan2(Math.sin(hour), Math.cos(hour) * Math.sin(lat) - Math.tan(dec) * Math.cos(lat));
  const el = Math.asin(Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(hour));
  return { x: -Math.sin(az), z: Math.cos(az), el };
}

// the shelter from the thunderstorm, one CSS pixel per character, standing on
// x, y. After sunset somebody has left the light on.
const HUT = ['....#....', '..#####..', '.#######.', '#########', '.##ooo##.', '.##ooo##.', '.##ooo##.'];
function hut(ctx, x, y, cs) {
  x = Math.round(x) - 4; y = Math.round(y) - HUT.length;
  const each = (paint) => HUT.forEach((line, r) => [...line].forEach((ch, c) => { if (ch !== '.') paint(x + c, y + r, ch); }));
  ctx.fillStyle = cs.getPropertyValue('--paper');
  each((px, py) => ctx.fillRect(px - 1, py - 1, 3, 3));
  const lamp = sunAt(Date.now()).el < -0.02 ? cs.getPropertyValue('--lamp') : cs.getPropertyValue('--paper');
  each((px, py, ch) => { ctx.fillStyle = ch === 'o' ? lamp : cs.getPropertyValue('--ink'); ctx.fillRect(px, py, 1, 1); });
}

// each .profile carries its data as attributes: altitude and heart rate
// per art column, total distance in km. tools/profile.py generates them.
// data-shelter is a place beside the track: its position across and down the
// terrain as fractions, and the art column where the track passes it.
document.querySelectorAll('.profile').forEach((wrap) => {
  const prof = JSON.parse(wrap.dataset.prof);
  const bpm = wrap.dataset.bpm ? JSON.parse(wrap.dataset.bpm) : null;
  const KM = parseFloat(wrap.dataset.km);
  const shelter = wrap.dataset.shelter ? wrap.dataset.shelter.split(',').map(Number) : null;
  const W = prof.length;
  const pre = wrap.querySelector('pre');
  const hair = wrap.querySelector('.hairline');
  const out = wrap.querySelector('.readout');
  let charW = 0;
  let replay = null;
  let cursor = -1; // place on the track in (fractional) art columns, mirrored onto the terrain
  let invalidate = () => {};

  const measure = () => {
    const s = document.createElement('span');
    s.textContent = '0'.repeat(W);
    s.style.cssText = 'position:absolute;visibility:hidden;white-space:pre';
    pre.appendChild(s);
    charW = s.getBoundingClientRect().width / W;
    s.remove();
  };

  const show = (at) => {
    at = Math.max(0, Math.min(W - 1, at));
    const col = Math.round(at);
    hair.style.left = ((at + 0.5) * charW - pre.scrollLeft) + 'px';
    hair.style.display = 'block';
    out.textContent = ((at + 0.5) / W * KM).toFixed(1) + ' km · '
      + (shelter && Math.abs(at - shelter[2]) < 0.8 ? 'the storm shelter'
        : prof[col] + ' m' + (bpm ? ' · ' + bpm[col] + ' bpm' : ''));
    out.style.display = 'block';
    cursor = at;
    invalidate();
  };

  const hide = () => {
    hair.style.display = 'none';
    out.style.display = 'none';
    cursor = -1;
    invalidate();
  };

  const endReplay = () => {
    if (replay) cancelAnimationFrame(replay);
    replay = null;
    pre.style.clipPath = '';
    hide();
  };

  // replay the recording once: the pen sweeps, the curve draws in behind it
  const startReplay = () => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    measure();
    const D = 2800;
    const artW = W * charW;
    const t0 = performance.now();
    pre.style.clipPath = 'inset(0 100% 0 0)';
    const tick = (t) => {
      if (!replay) return;
      const p = Math.min(1, (t - t0) / D);
      const x = p * artW;
      pre.style.clipPath = 'inset(0 ' + Math.max(0, pre.clientWidth - x) + 'px 0 0)';
      show(x / charW - 0.5);
      if (p < 1) replay = requestAnimationFrame(tick);
      else endReplay();
    };
    replay = requestAnimationFrame(tick);
  };

  const move = (e) => {
    if (replay) endReplay();
    if (!charW) measure();
    const left = pre.getBoundingClientRect().left - pre.scrollLeft;
    show((e.clientX - left) / charW - 0.5);
  };

  pre.addEventListener('pointermove', move);
  pre.addEventListener('pointerdown', move);
  pre.addEventListener('pointerleave', () => { if (!replay) hide(); });
  pre.addEventListener('scroll', () => { if (cursor >= 0) show(cursor); });
  addEventListener('resize', () => { charW = 0; });
  stipple(pre, prof, bpm, shelter);
  const canvas = wrap.parentNode.querySelector('.terrain');
  const colX = (c) => { if (!charW) measure(); return (c + 0.5) * charW; };
  // pointing at the map drives the profile the same way pointing at the profile does
  const pick = (col) => {
    if (replay) endReplay();
    if (!charW) measure();
    if (col < 0) hide(); else show(col);
  };
  const init = async () => {
    if (!canvas || !wrap.dataset.dem) { startReplay(); return; }
    let dem = wrap.dataset.dem.split(','), route = JSON.parse(wrap.dataset.route);
    const figure = wrap.parentNode;
    canvas.dataset.source = 'Terrarium';
    if (figure.dataset.terrainSrc) {
      try {
        const response = await fetch(figure.dataset.terrainSrc, { signal: AbortSignal.timeout(8000) });
        if (!response.ok) throw new Error(`Terrain data: ${response.status}`);
        const data = await response.json();
        const [w, h, lo, hi, cell] = data.dem;
        if (![w, h, lo, hi, cell, ...data.route].every(Number.isFinite)
          || w < 2 || h < 2 || hi <= lo || cell <= 0 || data.dem[6] !== 'u16'
          || atob(data.dem[5]).length !== w * h * 2 || data.route.length !== W * 8) {
          throw new Error('Invalid terrain data');
        }
        dem = data.dem; route = data.route;
        canvas.dataset.source = data.source;
        const credit = document.createElement('a');
        credit.className = 'terrain-source';
        credit.href = 'https://www.swisstopo.admin.ch/en/height-model-swissalti3d';
        credit.textContent = '©swisstopo';
        figure.querySelector('figcaption').insertBefore(credit, figure.querySelector('.terrain-hint'));
      } catch (error) {
        // The embedded original keeps the figure usable offline or if fetching fails.
        console.warn('Using embedded terrain:', error.message);
      }
    }
    invalidate = terrain(canvas, dem, route, pre, colX, () => cursor, pick, startReplay, shelter);
    canvas.dataset.ready = 'true';
  };
  init();
});

// the ASCII curve redrawn in the terrain's dots: a cut through the mountain
// with the track (red) as its edge. Dots are denser where the heart beat
// faster. The text keeps the axis and the size, and stays whole without JS.
function stipple(pre, prof, bpm, shelter) {
  const W = prof.length, lines = pre.innerHTML.split('\n');
  const axis = lines.findIndex((line) => line.startsWith("'"));
  const summit = pre.querySelector('.summit');
  if (axis < 0 || !summit) return;
  const peak = prof.indexOf(Math.max(...prof));
  lines[0] = ' '.repeat(peak) + summit.outerHTML;
  for (let k = 1; k < axis; k++) lines[k] = '';
  pre.innerHTML = lines.join('\n');
  const canvas = document.createElement('canvas');
  pre.append(canvas);
  const mark = document.createElement('canvas'); // the shelter, standing on the curve
  if (shelter) pre.append(mark);

  const lo = Math.min(...prof), hi = Math.max(...prof);
  const slow = bpm ? Math.min(...bpm) : 0, fast = bpm ? Math.max(...bpm) : 1;
  // Catmull-Rom through the column means, which sit at the column centres
  const curve = (values, x) => {
    x = Math.max(0, Math.min(W - 1, x * W - 0.5));
    const i = Math.min(W - 2, Math.floor(x)), t = x - i;
    const [a, b, c, d] = [-1, 0, 1, 2].map((o) => values[Math.max(0, Math.min(W - 1, i + o))]);
    return b + t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a))) / 2;
  };

  const draw = () => {
    const cs = getComputedStyle(pre), lineH = parseFloat(cs.lineHeight);
    const ruler = document.createElement('span');
    ruler.textContent = '0'.repeat(W);
    pre.append(ruler);
    const cw = ruler.getBoundingClientRect().width;
    ruler.remove();
    // from under the summit label down to the axis
    const ch = lineH * (axis - 0.75), dpr = devicePixelRatio || 1, dot = Math.max(1, Math.round(dpr));
    canvas.style.cssText = `position:absolute;left:0;top:${lineH * 1.25}px;width:${cw}px;height:${ch}px`;
    canvas.width = Math.round(cw * dpr);
    canvas.height = Math.round(ch * dpr);
    const gx = Math.floor(canvas.width / dot), gy = Math.floor(canvas.height / dot);
    const ctx = canvas.getContext('2d'), tint = altitudeTint(cs);
    const top = 2, foot = gy * 0.82; // the lowest point still stands on some ground
    const row = (m) => foot - (m - lo) / (hi - lo) * (foot - top);
    for (let c = 0; c < gx; c++) {
      const x = (c + 0.5) / gx, edge = row(curve(prof, x));
      const effort = bpm ? Math.max(0, Math.min(1, (curve(bpm, x) - slow) / (fast - slow))) : 0.5;
      for (let r = Math.max(0, Math.ceil(edge)); r < gy; r++) {
        const depth = (r - edge) / gy;
        if ((0.12 + 0.88 * effort) * (1 - 0.75 * depth) < BAYER[(r & 7) * 8 + (c & 7)]) continue;
        const [R, G, B] = tint(lo + (foot - r) / (foot - top) * (hi - lo));
        ctx.fillStyle = `rgb(${R | 0} ${G | 0} ${B | 0} / 0.85)`;
        ctx.fillRect(c * dot, r * dot, dot, dot);
      }
    }
    ctx.beginPath();
    for (let c = 0; c <= gx; c++) ctx.lineTo(c * dot, row(curve(prof, c / gx)) * dot);
    ctx.strokeStyle = cs.getPropertyValue('--red');
    ctx.lineWidth = 1.5 * dpr;
    ctx.lineJoin = 'round';
    ctx.stroke();
    if (shelter) {
      const x = (shelter[2] + 0.5) / W, y = lineH * 1.25 + row(curve(prof, x)) * dot / dpr;
      mark.width = 11 * dpr; mark.height = 9 * dpr;
      mark.style.cssText = `position:absolute;left:${Math.round(x * cw) - 5}px;top:${Math.round(y) - 9}px;width:11px;height:9px`;
      const m = mark.getContext('2d');
      m.scale(dpr, dpr);
      hut(m, 5, 8, cs);
    }
  };
  draw();
  addEventListener('resize', draw);
  if (shelter) setInterval(draw, 3e5); // the lamp follows the sun
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', draw);
}

// the country around the route as a dotted heightfield, tinted by altitude
// and hill-shaded, fading out with distance from the track (red). it rises
// from flat when scrolled into view. Dragging freely turns the relief;
// unfolding flattens the same geometry into a north-up contour map.
// Pointing near the track drives the profile in either representation.
// data-dem is gw,gh,lo,hi,cell_m,base64 of one byte per cell (north row
// first); an optional seventh field 'u16' selects little-endian 16-bit heights.
// data-route is gx,gy pairs, four per art column.
// tools/profile.py --terrain generates both.
function terrain(canvas, dem, route, pre, colX, getCursor, pick, reveal, shelter) {
  const [gw, gh, lo, hi, cellM] = dem.slice(0, 5).map(Number);
  const raw = atob(dem[5]);
  const fine = dem[6] === 'u16';
  const EX = 1.6; // vertical exaggeration
  const H = new Float32Array(gw * gh);
  for (let k = 0; k < H.length; k++) {
    const height = fine ? (raw.charCodeAt(k * 2) | raw.charCodeAt(k * 2 + 1) << 8) / 65535 : raw.charCodeAt(k) / 255;
    H[k] = height * (hi - lo) / cellM * EX;
  }
  const at = (x, y) => {
    x = Math.max(0, Math.min(gw - 1.001, x));
    y = Math.max(0, Math.min(gh - 1.001, y));
    const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, k = j * gw + i;
    return (H[k] * (1 - fx) + H[k + 1] * fx) * (1 - fy) + (H[k + gw] * (1 - fx) + H[k + gw + 1] * fx) * fy;
  };

  // distance from every cell to the track, for the fade
  const R0 = fine ? 400 / cellM : 4, R1 = fine ? 2400 / cellM : 24;
  const dist = new Float32Array(gw * gh);
  const squared = new Float64Array(gw * gh).fill(R1 * R1);
  // Cells farther than R1 are invisible. Visit each route point's local
  // neighbourhood instead of comparing every cell with the whole route.
  for (let k = 0; k < route.length; k += 2) {
    const x = route[k], y = route[k + 1];
    const left = Math.max(0, Math.ceil(x - R1)), right = Math.min(gw - 1, Math.floor(x + R1));
    const top = Math.max(0, Math.ceil(y - R1)), bottom = Math.min(gh - 1, Math.floor(y + R1));
    for (let j = top; j <= bottom; j++) {
      for (let i = left; i <= right; i++) {
        const g = j * gw + i, d = (x - i) ** 2 + (y - j) ** 2;
        if (d < squared[g]) squared[g] = d;
      }
    }
  }
  // Keep the world-space dot spacing comparable across source resolutions.
  const subdivisions = cellM / 14;
  const samples = (i, n) => Math.max(0,
    Math.min(Math.floor((n - 1) * subdivisions), Math.ceil((i + 0.5) * subdivisions) - 1)
    - Math.max(0, Math.ceil((i - 0.5) * subdivisions)) + 1);
  let count = 0;
  for (let j = 0; j < gh; j++) {
    for (let i = 0; i < gw; i++) {
      const g = j * gw + i;
      dist[g] = Math.sqrt(squared[g]);
      if (dist[g] < R1) count += samples(i, gw) * samples(j, gh);
    }
  }

  // world: x east, y up, z south (toward the viewer), centred on the track.
  // Slopes and fades are known up front, and the light only changes every few
  // minutes; split arrays keep the per-frame passes on tightly packed memory.
  const W = route.length / 8, rx0 = route[2], rx1 = route[(W - 1) * 8 + 2];
  let oz = 0;
  for (let k = 1; k < route.length; k += 2) oz += route[k] / (route.length / 2);
  const ox = (rx0 + rx1) / 2, mid = (hi - lo) / cellM * EX / 2;
  const PT = new Float32Array(count * 3), st = 1 / subdivisions; // x, y, z
  const fades = new Float32Array(count), density = new Float32Array(count), level = new Uint8Array(count);
  const slopeX = new Float32Array(count), slopeZ = new Float32Array(count);
  let n = 0;
  for (let row = 0; row <= (gh - 1) * subdivisions; row++) {
    const y = row * st;
    for (let column = 0; column <= (gw - 1) * subdivisions; column++) {
      const x = column * st;
      const f = Math.min(1, 1 - (dist[Math.round(y) * gw + Math.round(x)] - R0) / (R1 - R0));
      if (f <= 0) continue;
      const h = at(x, y);
      const nx = at(x - 0.5, y) - at(x + 0.5, y), nz = at(x, y - 0.5) - at(x, y + 0.5);
      PT[n * 3] = x - ox; PT[n * 3 + 1] = h - mid; PT[n * 3 + 2] = y - oz;
      fades[n] = f * f * (3 - 2 * f);
      slopeX[n] = nx; slopeZ[n] = nz;
      level[n++] = Math.round(h / (2 * mid) * 255);
    }
  }
  // The real sun, now, over the real place. Low light casts long shadows, and
  // after dusk only a faint moon from the north-west keeps the shapes readable.
  const cast = new Float32Array(gw * gh);
  const light = () => {
    const sun = sunAt(Date.now()), dark = matchMedia('(prefers-color-scheme: dark)').matches;
    const up = Math.max(0, Math.min(1, (sun.el + 0.1) / 0.17)), day = up * up * (3 - 2 * up);
    const el = Math.max(0.12, sun.el), tan = Math.tan(el) * EX, reach = Math.min(gw, (hi - lo) / cellM * EX / tan);
    cast.fill(0);
    for (let g = 0; day > 0 && g < cast.length; g++) {
      if (dist[g] >= R1) continue;
      const i = g % gw, j = (g - i) / gw;
      for (let d = 1.5, over = 0; d < reach && over < 1; d += 1 + d * 0.02) {
        const x = Math.round(i + sun.x * d), y = Math.round(j + sun.z * d);
        if (x < 0 || y < 0 || x >= gw || y >= gh) break;
        over = (H[y * gw + x] - H[g] - tan * d) / (0.2 + 0.03 * d);
        if (over > cast[g]) cast[g] = Math.min(1, over);
      }
    }
    const beam = [Math.cos(el) * sun.x, Math.sin(el), Math.cos(el) * sun.z], moon = [-0.536, 0.717, -0.444];
    const level0 = 0.35 + 0.25 * Math.min(1, el / 0.8); // how bright level ground is
    for (let k = 0; k < count; k++) {
      const nx = slopeX[k], nz = slopeZ[k], len = Math.sqrt(nx * nx + 1 + nz * nz);
      const g = Math.round(PT[k * 3 + 2] + oz) * gw + Math.round(PT[k * 3] + ox);
      const sunny = Math.max(0, Math.min(1, level0 + ((nx * beam[0] + beam[1] + nz * beam[2]) / len - beam[1]) * 1.6)) * (1 - 0.8 * cast[g]);
      const sky = Math.max(0, Math.min(1, ((nx * moon[0] + moon[1] + nz * moon[2]) / len - 0.3) * 1.6));
      // some sky light by day too, or a sun behind the viewer flattens everything
      const lit = 0.4 * sky * (1 - day) + (0.6 * sunny + 0.4 * sky * (0.35 + 0.65 * sunny)) * day;
      // Share of dots set: ink gathers in the shadows, but on black the dots
      // are the light.
      density[k] = fades[k] * (dark ? 0.1 + 0.85 * lit : 1 - 0.9 * lit);
    }
  };
  const step0 = 16, first = 8; // track points per art column, and column 0's
  const trk = [];
  for (let k = 0; k + 3 < route.length; k += 2) {
    for (let f = 0; f < 1; f += 0.25) {
      const x = route[k] + (route[k + 2] - route[k]) * f, y = route[k + 1] + (route[k + 3] - route[k + 1]) * f;
      trk.push(x - ox, at(x, y) - mid + 0.3, y - oz);
    }
  }

  const seen = new Float32Array(trk.length / 3 * 2); // the track on screen, for picking
  const place = shelter && [shelter[0] * (gw - 1) - ox, at(shelter[0] * (gw - 1), shelter[1] * (gh - 1)) - mid, shelter[1] * (gh - 1) - oz];
  const door = [NaN, NaN];

  const PITCH = 0.75, SWAY = 0.3, RISE = 2800;
  // A row's convex hull fits the figure at any rotation without scanning every dot.
  const boundsPoints = [];
  for (let start = 0; start < PT.length;) {
    let end = start + 3;
    while (end < PT.length && PT[end + 2] === PT[start + 2]) end += 3;
    const upper = [], lower = [];
    const turn = (a, b, c) => (PT[b] - PT[a]) * (PT[c + 1] - PT[a + 1])
      - (PT[b + 1] - PT[a + 1]) * (PT[c] - PT[a]);
    for (let k = start; k < end; k += 3) {
      if (fades[k / 3] < 0.3) continue;
      while (upper.length > 1 && turn(upper.at(-2), upper.at(-1), k) >= 0) upper.pop();
      while (lower.length > 1 && turn(lower.at(-2), lower.at(-1), k) <= 0) lower.pop();
      upper.push(k); lower.push(k);
    }
    boundsPoints.push(...upper, ...lower);
    start = end;
  }
  // Marching squares, generated once. Eight paths group major/minor contours
  // and edge fade, so a frame needs only eight strokes, not one per segment.
  const contours = Array.from({ length: 8 }, () => []);
  for (let j = 0; j < gh - 1; j++) {
    for (let i = 0; i < gw - 1; i++) {
      const d = dist[j * gw + i], fade = Math.max(0, Math.min(1, (R1 - d) / (R1 - R0)));
      if (fade < 0.12) continue;
      const heights = [H[j * gw + i], H[j * gw + i + 1], H[(j + 1) * gw + i + 1], H[(j + 1) * gw + i]];
      const bottom = Math.min(...heights) * cellM / EX + lo;
      const top = Math.max(...heights) * cellM / EX + lo;
      for (let metres = Math.ceil(bottom / 100) * 100; metres < top; metres += 100) {
        const h = (metres - lo) / cellM * EX;
        const corners = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]], edges = [];
        for (let a = 0; a < 4; a++) {
          const b = (a + 1) % 4;
          if ((heights[a] >= h) === (heights[b] >= h)) continue;
          const f = (h - heights[a]) / (heights[b] - heights[a]);
          edges.push([corners[a][0] + (corners[b][0] - corners[a][0]) * f - ox,
            corners[a][1] + (corners[b][1] - corners[a][1]) * f - oz]);
        }
        // Resolve saddle cells consistently using the height at the cell centre.
        if (edges.length === 4 && ((heights.reduce((a, b) => a + b) / 4 >= h) === (heights[0] >= h))) {
          edges.push(edges.shift());
        }
        const group = (metres % 500 === 0 ? 4 : 0) + Math.min(3, Math.floor(fade * 4));
        for (let e = 0; e + 1 < edges.length; e += 2) {
          contours[group].push(...edges[e], ...edges[e + 1], h - mid);
        }
      }
    }
  }
  // Flat on the map a pan or zoom only moves these, so they need no projecting.
  const flat = contours.map((segments) => {
    const path = new Path2D();
    for (let k = 0; k < segments.length; k += 5) {
      path.moveTo(segments[k], segments[k + 1]);
      path.lineTo(segments[k + 2], segments[k + 3]);
    }
    return path;
  });
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let still = motion.matches;
  let ctx, img, pixels, dpr, dot, P, cw, ch, s, cx, cy0, gx, gy, zbuf, win, red, ink, paper, style;
  const colors = new Uint32Array(256);
  const bytes = new Uint8Array(colors.buffer);

  const tints = () => {
    const cs = getComputedStyle(document.body);
    const tint = altitudeTint(cs);
    for (let b = 0; b < 256; b++) {
      bytes.set(tint(lo + b / 255 * (hi - lo)), b * 4);
    }
    red = cs.getPropertyValue('--red');
    ink = cs.getPropertyValue('--faint');
    paper = cs.getPropertyValue('--paper');
    style = cs;
    light();
  };

  const size = () => {
    cw = canvas.clientWidth;
    // A stable canvas prevents layout shifts while the relief unfolds.
    // The DEM is about 2.1:1, so half the width still fits the unfolded map.
    ch = Math.round(Math.max(220, Math.min(360, cw * 0.5)));
    dpr = devicePixelRatio || 1;
    dot = Math.max(1, Math.round(dpr)); // whole device pixels, so dots stay crisp
    P = dot / dpr;
    canvas.width = Math.round(cw * dpr);
    canvas.height = Math.round(ch * dpr);
    canvas.style.height = ch + 'px';
    ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    img = ctx.createImageData(canvas.width, canvas.height);
    pixels = new Uint32Array(img.data.buffer);
    gx = Math.floor(canvas.width / dot);
    gy = Math.floor(canvas.height / dot);
    zbuf = new Float32Array(gx * gy);
    win = new Int32Array(gx * gy);
  };

  // view state. the hand sets values directly; keys, clicks and the wheel set
  // a target that each value eases toward with a damped spring
  const spring = (v) => ({ v, to: v, vel: 0 });
  const hold = (a, v) => { a.v = a.to = v; a.vel = 0; };
  // `frames` is the time passed in 120 Hz frames, so every display eases alike
  const step = (a, frames, k = 0.06, damp = 0.78) => {
    if (still) { a.v = a.to; a.vel = 0; return false; }
    for (; frames > 0; frames--) {
      const f = Math.min(1, frames);
      a.vel = (a.vel + (a.to - a.v) * k * f) * damp ** f;
      a.v += a.vel * f;
    }
    // Below a small fraction of a pixel, settle exactly so the loop can sleep.
    if (Math.abs(a.to - a.v) < 0.00001 && Math.abs(a.vel) < 0.00001) { a.v = a.to; a.vel = 0; }
    return a.v !== a.to || a.vel !== 0;
  };
  const yaw = spring(0), pitch = spring(PITCH), calm = spring(1);
  const unfold = spring(0), zoom = spring(1), panX = spring(0), panY = spring(0);
  let drag = null, pinch = null;
  const pointers = new Map();
  let visible = false, t0 = null, frame = null, last = null, sway = 0;
  const wake = () => {
    if (visible && !document.hidden && frame === null) frame = requestAnimationFrame(loop);
  };
  const sleep = () => {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = last = null;
  };

  const draw = (rise) => {
    const map = Math.max(0, Math.min(1, unfold.v));
    const Y = (sway * calm.v + yaw.v) * (1 - map);
    const angle = pitch.v * (1 - map) + Math.PI / 2 * map;
    const cy = Math.cos(Y), sy = Math.sin(Y), cp = Math.cos(angle), sp = Math.sin(angle);
    let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
    for (const k of boundsPoints) {
      const x = PT[k] * cy + PT[k + 2] * sy;
      const y = PT[k + 1] * (1 - map) * cp - (-PT[k] * sy + PT[k + 2] * cy) * sp;
      left = Math.min(left, x); right = Math.max(right, x);
      top = Math.min(top, y); bottom = Math.max(bottom, y);
    }
    s = Math.min((cw - 32) / (right - left), (ch - 32) / (bottom - top)) * zoom.v;
    cx = cw / 2 - (left + right) * s / 2 + panX.v * cw;
    cy0 = ch / 2 + (top + bottom) * s / 2 + panY.v * ch;
    rise *= 1 - map;
    let px = 0, py = 0, pz = 0;
    const proj = (X, Yw, Z) => {
      Yw *= rise;
      const x1 = X * cy + Z * sy, z1 = -X * sy + Z * cy;
      px = cx + x1 * s;
      py = cy0 - (Yw * cp - z1 * sp) * s;
      pz = Yw * sp + z1 * cp;
      const c = Math.floor(px / P), r = Math.floor(py / P);
      return c < 0 || r < 0 || c >= gx || r >= gy ? -1 : r * gx + c;
    };
    zbuf.fill(-Infinity);
    const width = gx | 0, height = gy | 0, depth = zbuf, winner = win;
    const xx = cy * s / P, xz = sy * s / P, x0 = cx / P;
    const yx = -sy * sp * s / P, yy = -rise * cp * s / P, yz = cy * sp * s / P, y0 = cy0 / P;
    const zx = -sy * cp, zy = rise * sp, zz = cy * cp;
    // Keep the dense point pass local. The route below also needs the exact
    // projected coordinates, but terrain points only need a cell and depth.
    for (let n = 0, k = 0; n < count; n++, k += 3) {
      const X = PT[k], Yw = PT[k + 1], Z = PT[k + 2];
      const c = Math.floor(x0 + X * xx + Z * xz) | 0;
      const r = Math.floor(y0 + X * yx + Yw * yy + Z * yz) | 0;
      if (c < 0 || r < 0 || c >= width || r >= height) continue;
      const g = (r * width + c) | 0, z = X * zx + Yw * zy + Z * zz;
      if (z > depth[g]) { depth[g] = z; winner[g] = n; }
    }
    // dots straight into a pixel buffer, one colour per altitude byte
    for (let b = 3; b < bytes.length; b += 4) bytes[b] = 217 * (1 - 0.82 * map);
    const out = pixels, iw = img.width, ds = dot, tone = colors, bayer = BAYER;
    out.fill(0);
    for (let r = 0, g = 0; r < height; r++) {
      for (let c = 0; c < width; c++, g++) {
        let from = g;
        if (depth[g] === -Infinity) {
          // Steep slopes leave pinholes between points; close them from a neighbour.
          if (r > 0 && r < height - 1 && depth[g - width] > -Infinity && depth[g + width] > -Infinity) from = g - width;
          else if (c > 0 && c < width - 1 && depth[g - 1] > -Infinity && depth[g + 1] > -Infinity) from = g - 1;
          else continue;
        }
        const n = winner[from];
        if (density[n] < bayer[(r & 7) * 8 + (c & 7)]) continue;
        const rgba = tone[level[n]];
        for (let yy = 0, row = (r * iw + c) * ds; yy < ds; yy++, row += iw) {
          for (let xx = 0; xx < ds; xx++) out[row + xx] = rgba;
        }
      }
    }
    ctx.putImageData(img, 0, 0);
    if (map > 0.01) {
      ctx.strokeStyle = ink;
      for (let group = 0; group < contours.length; group++) {
        const segments = contours[group];
        ctx.globalAlpha = map * map * (group >= 4 ? 0.7 : 0.38) * ((group % 4 + 1) / 4);
        ctx.lineWidth = group >= 4 ? 0.85 : 0.55;
        if (map === 1) {
          ctx.save();
          ctx.transform(s, 0, 0, s, cx, cy0);
          ctx.lineWidth /= s;
          ctx.stroke(flat[group]);
          ctx.restore();
          continue;
        }
        ctx.beginPath();
        for (let k = 0; k < segments.length; k += 5) {
          const ax = segments[k], ay = segments[k + 1], bx = segments[k + 2], by = segments[k + 3], h = segments[k + 4];
          const cell = proj((ax + bx) / 2, h, (ay + by) / 2);
          if (cell < 0 || pz + 0.6 < zbuf[cell]) continue;
          proj(ax, h, ay); ctx.moveTo(px, py);
          proj(bx, h, by); ctx.lineTo(px, py);
        }
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = red;
    for (let k = 0; k < trk.length; k += 3) {
      if (proj(trk[k], trk[k + 1], trk[k + 2]) >= 0) ctx.fillRect(px - 0.75, py - 0.75, 1.5, 1.5);
      seen[k / 3 * 2] = px; seen[k / 3 * 2 + 1] = py;
    }
    const col = getCursor();
    if (place && map > 0) { // only on the map; the relief stays bare
      proj(...place);
      door[0] = px; door[1] = py - 7; // stands just above its spot, clear of the walker
      ctx.globalAlpha = map;
      hut(ctx, px, door[1], style);
      ctx.globalAlpha = 1;
    }
    if (col >= 0) {
      const i = Math.min(seen.length / 2 - 2, col * step0 + first), k = Math.floor(i), f = i - k;
      const mx = seen[k * 2] + (seen[k * 2 + 2] - seen[k * 2]) * f, my = seen[k * 2 + 1] + (seen[k * 2 + 3] - seen[k * 2 + 1]) * f;
      const disc = (r, fill) => { ctx.fillStyle = fill; ctx.beginPath(); ctx.arc(mx, my, r, 0, 7); ctx.fill(); };
      disc(5.5, paper); disc(4, red);
      // connector down to the profile's hairline
      const hx = pre.getBoundingClientRect().left - canvas.getBoundingClientRect().left + colX(col) - pre.scrollLeft;
      ctx.globalAlpha = 0.4;
      ctx.beginPath();
      ctx.moveTo(mx, my + 5.5);
      ctx.lineTo(hx, ch);
      ctx.strokeStyle = red;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  };

  // Direct manipulation only: drag to turn, tap to unfold, pinch to zoom.
  // The camera stays where it was left; lighting stays fixed to the landscape.
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const engage = () => { calm.to = 0; wake(); };
  // Taking hold keeps the angle the idle sway had reached, so nothing but the
  // hand moves the view from here on.
  const grab = () => {
    yaw.v += sway * calm.v; yaw.to += sway * calm.v;
    hold(calm, 0); wake();
    if (getCursor() >= 0) pick(-1);
  };
  const hint = canvas.parentNode.querySelector('.terrain-hint');
  const updateHint = () => {
    const tap = matchMedia('(pointer: coarse)').matches ? 'tap' : 'click';
    if (hint) hint.textContent = unfold.to ? `drag to move · ${tap} to lift` : `drag to turn · ${tap} to unfold`;
    canvas.dataset.view = unfold.to ? 'map' : 'relief';
    canvas.setAttribute('aria-label', `${unfold.to ? 'Contour map' : 'Interactive relief'} of the walk from Schynige Platte to First. Press Enter to ${unfold.to ? 'lift the relief' : 'unfold the map'}. Arrow keys turn or move the view, shift and arrow keys move it, plus and minus zoom, and Home resets it.`);
  };
  const toggle = () => {
    // Drop full turns while flat or upright; halfway they would show as a jump.
    if (unfold.v === 0 || unfold.v === 1) {
      const turns = Math.round(yaw.v / (2 * Math.PI)) * 2 * Math.PI;
      yaw.v -= turns; yaw.to -= turns;
    }
    unfold.to = unfold.to ? 0 : 1;
    updateHint(); engage();
  };
  const reset = () => {
    yaw.to = 0; pitch.to = PITCH; zoom.to = 1;
    panX.to = panY.to = unfold.to = 0;
    updateHint(); engage();
  };
  const pan = (x, y) => {
    panX.to = clamp(panX.to + x, -0.65, 0.65);
    panY.to = clamp(panY.to + y, -0.65, 0.65);
  };
  const dragPan = (x, y) => {
    hold(panX, clamp(panX.v + x / cw, -0.65, 0.65));
    hold(panY, clamp(panY.v + y / ch, -0.65, 0.65));
  };
  const local = (e) => {
    const r = canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  canvas.addEventListener('pointermove', (e) => {
    const [x, y] = local(e);
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, [x, y]);
    if (pointers.size >= 2) {
      const [a, b] = [...pointers.values()];
      const next = { distance: Math.hypot(a[0] - b[0], a[1] - b[1]), x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2 };
      if (pinch && pinch.distance > 0) {
        hold(zoom, clamp(zoom.v * next.distance / pinch.distance, 0.7, 2.5));
        dragPan(next.x - pinch.x, next.y - pinch.y);
      }
      pinch = next; drag.moved = true;
      grab(); return;
    }
    if (drag && pointers.has(e.pointerId)) {
      // The distance only tells a drag from a click; the view follows at once.
      drag.moved ||= Math.hypot(x - drag.startX, y - drag.startY) > 4;
      grab();
      if (e.shiftKey || unfold.to === 1) dragPan(x - drag.x, y - drag.y);
      else {
        hold(yaw, yaw.v + (x - drag.x) * 0.009);
        hold(pitch, clamp(pitch.v + (y - drag.y) * 0.007, 0.15, Math.PI / 2));
      }
      drag.x = x; drag.y = y;
      return;
    }
    let best = -1, bd = 24 * 24;
    for (let k = 0; k < seen.length; k += 2) {
      const dd = (seen[k] - x) ** 2 + (seen[k + 1] - y) ** 2;
      if (dd < bd) { bd = dd; best = Math.max(0, (k / 2 - first) / step0); }
    }
    if (place && unfold.v > 0.5 && Math.hypot(door[0] - x, door[1] - 4 - y) < 9) best = shelter[2];
    pick(best);
  });
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const [x, y] = local(e);
    pointers.set(e.pointerId, [x, y]);
    if (!drag) drag = { x, y, startX: x, startY: y, moved: false };
    if (pointers.size >= 2) {
      const [a, b] = [...pointers.values()];
      pinch = { distance: Math.hypot(a[0] - b[0], a[1] - b[1]), x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2 };
      drag.moved = true;
    }
    canvas.setPointerCapture(e.pointerId);
  });
  const release = (e) => {
    if (!pointers.delete(e.pointerId)) return;
    if (!pointers.size) {
      if (drag && !drag.moved && e.type === 'pointerup') toggle();
      drag = pinch = null;
    } else {
      const [x, y] = [...pointers.values()][0];
      drag = { x, y, startX: x, startY: y, moved: true };
      pinch = null;
    }
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    wake();
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('lostpointercapture', release);
  canvas.addEventListener('pointerleave', () => {
    if (drag !== null) return;
    pick(-1);
  });
  canvas.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') toggle();
    else if (e.key === 'Home' || e.key.toLowerCase() === 'r') reset();
    else if (e.key === '+' || e.key === '=') { zoom.to = clamp(zoom.to * 1.2, 0.7, 2.5); engage(); }
    else if (e.key === '-') { zoom.to = clamp(zoom.to / 1.2, 0.7, 2.5); engage(); }
    else if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
      const x = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
      const y = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
      if (e.shiftKey || unfold.to === 1) pan(x * 0.05, y * 0.05);
      else { yaw.to += x * 0.15; pitch.to = clamp(pitch.to + y * 0.1, 0.15, Math.PI / 2); }
      engage();
    } else return;
    e.preventDefault();
  });
  canvas.addEventListener('wheel', (e) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    // A trackpad pinch sends small deltas and is followed directly; a mouse
    // wheel sends whole notches, which still ease.
    if (Math.abs(e.deltaY) < 30) hold(zoom, clamp(zoom.v * Math.exp(-e.deltaY * 0.005), 0.7, 2.5));
    else zoom.to = clamp(zoom.to * Math.exp(-e.deltaY * 0.005), 0.7, 2.5);
    engage();
  }, { passive: false });

  updateHint();
  size();
  tints();
  addEventListener('resize', () => { size(); wake(); });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { tints(); wake(); });
  setInterval(() => { light(); wake(); }, 3e5);
  motion.addEventListener('change', () => { still = motion.matches; wake(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) sleep(); else wake(); });
  new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    if (visible && t0 === null) { t0 = performance.now(); reveal(); }
    if (visible) wake(); else sleep();
  }, { threshold: 0.05 }).observe(canvas);
  const loop = (t) => {
    frame = null;
    if (!visible || document.hidden) return;
    // One frame after waking, and never a leap after a stall.
    const frames = last === null ? 1 : Math.min(8, (t - last) * 0.12);
    last = t;
    let moving = step(yaw, frames);
    moving = step(pitch, frames) || moving;
    moving = step(calm, frames, 0.02, 0.9) || moving;
    moving = step(unfold, frames, 0.018, 0.82) || moving;
    moving = step(zoom, frames) || moving;
    moving = step(panX, frames) || moving;
    moving = step(panY, frames) || moving;
    const p = still ? 1 : Math.min(1, (t - t0) / RISE);
    sway = still ? 0 : SWAY * Math.sin((t - t0) / 18000 * 2 * Math.PI);
    draw(1 - (1 - p) ** 3);
    if (moving || (!still && (p < 1 || calm.v !== 0))) wake();
    else last = null;
  };
  return wake;
}
