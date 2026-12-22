// the cv as a sheet of paper: folded like a letter and drawn in dots, it
// unfolds until it lies flat, where the real text takes over. The text is
// painted from the laid out page, so both match to the pixel.
const sheet = document.querySelector('.sheet');
const button = document.querySelector('.sheet-hint button');
const motion = matchMedia('(prefers-reduced-motion: reduce)');
const FOLD = 0.95, YAW = -0.5, PITCH = 0.5, MARGIN = 90;
const BAYER = Array.from({ length: 64 }, (_, i) => {
  let v = 0;
  for (let b = 0; b < 3; b++) {
    const x = i >> b & 1, y = i >> (b + 3) & 1;
    v = v * 4 + (x ^ y) * 2 + y;
  }
  return (v + 0.5) / 64;
});
const word = (r, g, b, a) => new Uint32Array(new Uint8ClampedArray([r, g, b, a]).buffer)[0];
const ease = (t) => t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2;

const canvas = document.createElement('canvas');
canvas.className = 'sheet-canvas';
canvas.hidden = true;
canvas.setAttribute('aria-hidden', 'true');
sheet.append(canvas);
const ctx = canvas.getContext('2d');

let W, H, cw, ch, dpr, dot, img, pixels, depth, tone, gx, gy, white, grey, rim;
let inkX, inkY, inkC; // text: position in sheet pixels and colour
let lift = 0, target = 0, from = 0, start = 0, yaw = YAW, pitch = PITCH, since = 0, swaying = true;
let drag = null, frame = null;

// Paint the page's own text, word by word, and keep every inked pixel.
function print() {
  const box = sheet.getBoundingClientRect();
  W = box.width; H = box.height;
  dpr = devicePixelRatio || 1;
  dot = Math.max(1, Math.round(dpr));
  const paper = document.createElement('canvas');
  paper.width = Math.ceil(W * dpr); paper.height = Math.ceil(H * dpr);
  const p = paper.getContext('2d', { willReadFrequently: true });
  p.scale(dpr, dpr);
  const style = getComputedStyle(sheet);
  const rgb = (name) => style.getPropertyValue(name).trim().match(/\w\w/g).map((v) => parseInt(v, 16));
  const base = rgb('--sheet'), line = rgb('--faint');
  const mix = (c, a) => word(...base.map((v, k) => v + (c[k] - v) * a), 255);
  white = mix(line, 0); grey = mix(line, 0.45); rim = mix(line, 0.7);
  // closed details keep their layout, so their boxes alone do not say they are hidden
  const shut = (el) => el.closest('details:not([open])') && !el.closest('summary');
  const walker = document.createTreeWalker(sheet, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let node; (node = walker.nextNode());) {
    if (shut(node.parentElement)) continue;
    const cs = getComputedStyle(node.parentElement);
    p.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    p.letterSpacing = cs.letterSpacing === 'normal' ? '0px' : cs.letterSpacing;
    p.fillStyle = cs.color;
    const put = (a, b) => {
      range.setStart(node, a); range.setEnd(node, b);
      const rects = range.getClientRects();
      if (rects.length > 1 && b - a > 1) { for (let k = a; k < b; k++) put(k, k + 1); return; }
      if (!rects.length || !rects[0].width) return;
      const r = rects[0], x = r.left - box.left, y = r.top - box.top + p.measureText('x').fontBoundingBoxAscent;
      p.fillText(node.data.slice(a, b), x, y);
      if (cs.textDecorationLine.includes('underline')) p.fillRect(x, y + 2, r.width, 1);
    };
    for (const m of node.data.matchAll(/\S+/g)) put(m.index, m.index + m[0].length);
  }
  for (const li of sheet.querySelectorAll('li')) {
    const r = li.getBoundingClientRect();
    if (!r.height || shut(li)) continue;
    p.fillStyle = getComputedStyle(li).color;
    p.beginPath(); p.arc(r.left - box.left - 9, r.top - box.top + 10, 2, 0, 7); p.fill();
  }
  const data = p.getImageData(0, 0, paper.width, paper.height).data;
  // Some browsers scramble canvas reads; the padding must come back empty.
  for (let k = 3; k < paper.width * 4; k += 4) if (data[k] > 40) return false;
  const xs = [], ys = [], cs = [];
  for (let y = 0, k = 0; y < paper.height; y++) {
    for (let x = 0; x < paper.width; x++, k += 4) {
      if (data[k + 3] < 48) continue;
      xs.push(x / dpr); ys.push(y); cs.push(mix([data[k], data[k + 1], data[k + 2]], data[k + 3] / 255));
    }
  }
  inkX = Float32Array.from(xs); inkY = Uint32Array.from(ys); inkC = Uint32Array.from(cs);

  cw = Math.min(W + 2 * MARGIN, document.documentElement.clientWidth);
  ch = H + 2 * MARGIN;
  canvas.style.cssText = `width:${cw}px;height:${ch}px;left:${(W - cw) / 2}px;top:${-MARGIN}px`;
  canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr);
  img = ctx.createImageData(canvas.width, canvas.height);
  pixels = new Uint32Array(img.data.buffer);
  gx = Math.floor(canvas.width / dot); gy = Math.floor(canvas.height / dot);
  depth = new Float32Array(gx * gy);
  tone = new Float32Array(gx * gy);
  return true;
}

function draw(t) {
  // three panels, alternately tilted, with creases that are slightly round
  const rows = Math.ceil(H * dpr), step = 1 / dpr;
  const Y = new Float32Array(rows), Z = new Float32Array(rows), A = new Float32Array(rows);
  let y = 0, z = 0, minZ = 0, maxZ = 0;
  for (let k = 0; k < rows; k++) {
    const wave = Math.sin(3 * Math.PI * (k + 0.5) / rows);
    const a = FOLD * lift * wave / Math.sqrt(wave * wave + 0.03);
    Y[k] = y; Z[k] = z; A[k] = a;
    y += Math.cos(a) * step; z += Math.sin(a) * step;
    minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
  }
  const oy = y / 2, oz = (minZ + maxZ) / 2;
  const sway = swaying ? Math.sin((t - since) / 2600) * 0.12 : 0;
  const cy = Math.cos((yaw + sway) * lift), sy = Math.sin((yaw + sway) * lift);
  const cp = Math.cos(pitch * lift), sp = Math.sin(pitch * lift);
  const s = 1 - lift * (1 - Math.min(0.92, (cw - 24) / (W * 1.12)));
  const cx = cw / 2 / (dot / dpr), cyy = ch / 2 / (dot / dpr), u = s * dpr / dot;
  // screen right, down and toward the viewer, per sheet pixel along a row
  const dx = cy * u, dy = -sy * sp * u, dz = -sy * cp;
  pixels.fill(0); depth.fill(-Infinity);
  const out = pixels, iw = img.width, ds = dot;
  const place = (k) => {
    const v = Y[k] - oy, w = Z[k] - oz;
    return [cx + w * sy * u, cyy + (v * cp + w * cy * sp) * u, w * cy * cp - v * sp];
  };
  const set = (colour, c, r) => {
    for (let yy = 0, at = (r * iw + c) * ds; yy < ds; yy++, at += iw) {
      for (let xx = 0; xx < ds; xx++) out[at + xx] = colour;
    }
  };
  // the paper: nearest point wins its cell, then its tone decides on a dot of shade
  const wide = Math.ceil(W);
  for (let k = 0; k < rows; k += Math.max(1, Math.floor(dpr))) {
    const [x0, y0, z0] = place(k);
    // light from the upper left, fixed while the sheet turns
    const ny = -Math.sin(A[k]), nz = Math.cos(A[k]);
    const X = nz * sy, Q = nz * cy, facing = Q * cp - ny * sp;
    const lit = (X * -0.45 + (ny * cp + Q * sp) * -0.55 + facing * 0.7) * Math.sign(facing || 1);
    const shade = lift * Math.max(0, Math.min(0.6, 0.5 - 0.62 * lit));
    const end = k < dpr || k >= rows - dpr;
    for (let i = 0; i <= wide; i += 0.75) {
      const q = Math.min(i, W) - W / 2;
      const c = Math.floor(x0 + q * dx), r = Math.floor(y0 + q * dy);
      if (c < 0 || r < 0 || c >= gx || r >= gy) continue;
      const g = r * gx + c, d = z0 + q * dz;
      if (d > depth[g]) { depth[g] = d; tone[g] = end || i === 0 || i >= wide - 0.75 ? 2 : shade; }
    }
  }
  for (let r = 0, g = 0; r < gy; r++) {
    for (let c = 0; c < gx; c++, g++) {
      let from = g;
      if (depth[g] === -Infinity) {
        // a turned sheet can miss a cell; close it from a neighbour
        if (r > 0 && r < gy - 1 && depth[g - gx] > -Infinity && depth[g + gx] > -Infinity) from = g - gx;
        else if (c > 0 && c < gx - 1 && depth[g - 1] > -Infinity && depth[g + 1] > -Infinity) from = g - 1;
        else continue;
      }
      set(tone[from] === 2 ? rim : tone[from] > BAYER[(r & 7) * 8 + (c & 7)] ? grey : white, c, r);
    }
  }
  // the text, at full resolution, hidden where the paper folds over it
  let row = -1, x0 = 0, y0 = 0, z0 = 0, back = false;
  for (let n = 0; n < inkX.length; n++) {
    if (inkY[n] !== row) {
      row = Math.min(rows - 1, inkY[n]);
      [x0, y0, z0] = place(row);
      back = Math.cos(A[row]) * cy * cp + Math.sin(A[row]) * sp < 0;
    }
    const q = inkX[n] - W / 2, px = x0 + q * dx, py = y0 + q * dy;
    const c = Math.floor(px), r = Math.floor(py);
    if (c < 0 || r < 0 || c >= gx || r >= gy || z0 + q * dz < depth[r * gx + c] - 2.5) continue;
    if (back && (c + r) % 3) continue; // shows through the paper, only just
    out[Math.floor(py * ds) * iw + Math.floor(px * ds)] = inkC[n];
  }
  ctx.putImageData(img, 0, 0);
}

function loop(t) {
  frame = null;
  const p = Math.min(1, (t - start) / 1300);
  lift = from + (target - from) * ease(Math.max(0, p));
  if (p === 1 && target === 0) {
    canvas.hidden = true; sheet.classList.remove('lifted');
    return;
  }
  draw(t);
  if (p < 1 || swaying) wake();
}
function wake() { if (frame === null) frame = requestAnimationFrame(loop); }

function label() { button.textContent = target ? 'lay it flat' : 'lift the page'; }

function move(to, delay = 0) {
  if (canvas.hidden) {
    if (!print()) { button.parentNode.hidden = true; return; }
    canvas.hidden = false; sheet.classList.add('lifted');
    yaw = YAW; pitch = PITCH;
  }
  from = lift; target = to;
  start = performance.now() + delay;
  if (motion.matches) { from = to; start -= 1300; swaying = false; }
  else if (to) { swaying = true; since = start; }
  label(); wake();
}

button.addEventListener('click', () => move(target ? 0 : 1));
canvas.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  drag = { x: e.clientX, y: e.clientY, far: 0 };
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const x = e.clientX - drag.x, y = e.clientY - drag.y;
  if (swaying) { yaw += Math.sin((performance.now() - since) / 2600) * 0.12; swaying = false; }
  drag.far += Math.hypot(x, y); drag.x = e.clientX; drag.y = e.clientY;
  yaw += x * 0.009;
  pitch = Math.max(-1.2, Math.min(1.2, pitch - y * 0.007));
  wake();
});
canvas.addEventListener('pointerup', () => {
  if (drag && drag.far < 5) move(target ? 0 : 1);
  drag = null;
});
canvas.addEventListener('pointercancel', () => { drag = null; });
const relay = () => { if (!canvas.hidden) { print(); wake(); } };
addEventListener('resize', relay);
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', relay);
addEventListener('beforeprint', () => { canvas.hidden = true; sheet.classList.remove('lifted'); lift = target = 0; label(); });

for (const d of sheet.querySelectorAll('details')) {
  d.addEventListener('toggle', () => { d.querySelector('.more').textContent = d.open ? 'less' : 'more'; });
}
button.parentNode.hidden = false;
label();
document.fonts.ready.then(() => {
  if (motion.matches) return;
  lift = 1; move(0, 700);
});
