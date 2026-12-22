// the cv as a sheet of paper. It lies flat, as real text, until
// someone lifts it with the button at the end. The text is painted from the laid
// out page, so both match. WebGL lights it; without WebGL the page stays flat.
const sheet = document.querySelector('.sheet');
const button = document.querySelector('.sheet-hint button');
const motion = matchMedia('(prefers-reduced-motion: reduce)');
const FOLD = 0.92, YAW = -0.5, PITCH = 0.5, MARGIN = 110, CAMERA = 1900;
const ROWS = 150, COLS = 44, SHADOWS = 20, GRAIN = 256;
const ease = (t) => t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2;
const smooth = (t) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };

const canvas = document.createElement('canvas');
canvas.className = 'sheet-canvas';
canvas.hidden = true;
canvas.setAttribute('aria-hidden', 'true');
sheet.append(canvas);
const gl = canvas.getContext('webgl2', { antialias: true });

// Positions arrive turned and scaled, in CSS pixels from the canvas centre.
// `spread` slides them down the light onto the desk, once per shadow pass.
const VERTEX = `#version 300 es
in vec3 position, normal; in vec2 paper;
uniform vec2 view; uniform vec3 spread; uniform float desk;
out vec3 n; out vec2 at;
void main() {
  vec3 p = position;
  if (spread.z > 0.0) { p.xy += spread.xy * (p.z + desk); p.z = -desk; }
  float w = (${CAMERA}.0 - p.z) / ${CAMERA}.0;
  gl_Position = vec4(p.x / view.x, -p.y / view.y, -p.z / 3000.0 * w, w);
  n = normal; at = paper;
}`;
// The terrain's 8x8 ordered dither, on its dot size: shade becomes pixels.
const DITHER = `
uniform float dot_;
float bayer() {
  ivec2 p = ivec2(floor(gl_FragCoord.xy / dot_)) & 7;
  int x = p.x ^ p.y, v = 0;
  for (int k = 0; k < 3; k++) v |= (((p.y >> k) & 1) << (4 - 2 * k)) | (((x >> k) & 1) << (5 - 2 * k));
  return (float(v) + 0.5) / 64.0;
}`;
const FRAGMENT = `#version 300 es
precision highp float;
${DITHER}
in vec3 n; in vec2 at;
uniform sampler2D ink, grain;
uniform vec2 size; uniform vec3 base; uniform float lift, shadow, night;
out vec4 color;
const vec3 LIGHT = normalize(vec3(-0.5, -0.62, 0.78));
void main() {
  if (shadow > 0.0) { color = vec4(vec3(0.10, 0.07, 0.03) * shadow, shadow); return; }
  vec3 m = normalize(n);
  float side = m.z < 0.0 ? -1.0 : 1.0;
  float lit = dot(m * side, LIGHT);
  // thin paper lets some light through from behind
  float light = max(lit, 0.0) + 0.3 * max(-lit, 0.0);
  float tone = mix(1.0, 0.68 + 0.33 * light, lift);
  // the first crease is a valley, the second a ridge, seen from the front
  float valley = abs(at.y - size.y / 3.0), ridge = abs(at.y - size.y * 2.0 / 3.0);
  if (side < 0.0) { float t = valley; valley = ridge; ridge = t; }
  tone *= 1.0 - lift * (0.20 * exp(-valley / 45.0) + 0.12 * exp(-valley / 5.0));
  tone += lift * 0.05 * exp(-ridge / 2.5);
  // on black the dots glow instead, dense where the light falls
  float glow = night * lift * step(bayer(), 0.75 * smoothstep(0.66, 1.04, tone));
  // a few flat greys, with dots between them
  tone = mix(tone, 1.0 - floor(max(1.0 - tone, 0.0) / 0.16 + bayer()) * 0.16, lift);
  // both stay as faint marks when the sheet lies flat, as in the page's own dots
  float near = max(0.0, 1.0 - min(valley, ridge) / 24.0);
  float mark = (1.0 - lift) * step(bayer(), 0.62 * near * near);
  tone *= 1.0 - 0.13 * mark * (1.0 - night);
  glow += 0.55 * mark * night;
  tone *= 1.0 - 0.055 * exp(-valley * valley) - 0.055 * exp(-ridge * ridge);
  vec2 rim = min(at, size - at);
  tone *= 1.0 - 0.16 * (1.0 - smoothstep(0.0, 1.2, min(rim.x, rim.y)));
  vec4 fibre = texture(grain, at / ${GRAIN}.0);
  // shade leans warm, as light bouncing off the desk would
  vec3 shade = mix(vec3(tone), pow(vec3(max(tone, 0.0)), vec3(0.94, 1.0, 1.10)), 1.0 - night);
  vec3 face = base * (1.0 - fibre.a) + fibre.rgb + glow * vec3(0.125, 0.12, 0.11);
  vec2 uv = at / size;
  vec4 text = side > 0.0 ? texture(ink, uv, -0.6) : texture(ink, uv, 1.6) * 0.13;
  color = vec4((face * (1.0 - text.a) + text.rgb) * shade, 1.0);
}`;

// The shadow is drawn small, then blurred onto the desk by these two.
const COVER = `#version 300 es
out vec2 uv;
void main() {
  uv = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0;
  gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0);
}`;
const BLUR = `#version 300 es
precision highp float;
in vec2 uv;
uniform sampler2D shade; uniform vec2 radius;
${DITHER}
out vec4 color;
void main() {
  vec4 sum = vec4(0.0);
  for (int k = 0; k < 28; k++) {
    float a = float(k) * 2.39996, r = sqrt((float(k) + 0.5) / 28.0);
    sum += texture(shade, uv + vec2(cos(a), sin(a)) * r * radius);
  }
  sum /= 28.0;
  // one dark, more or fewer dots of it
  color = sum.a / 0.42 > bayer() ? vec4(vec3(0.10, 0.07, 0.03), 1.0) * 0.42 : vec4(0.0);
}`;

let program, blur, uniform, blurRadius, dots, buffer, inkMap, grainMap, shadeMap, shadeStencil, shadeFrame, sw, sh;
function link(vertex, fragment) {
  const made = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source); gl.compileShader(shader);
    gl.attachShader(made, shader);
  }
  ['position', 'normal', 'paper'].forEach((name, k) => gl.bindAttribLocation(made, k, name));
  gl.linkProgram(made);
  return gl.getProgramParameter(made, gl.LINK_STATUS) ? made : null;
}
function setup() {
  program = link(VERTEX, FRAGMENT); blur = link(COVER, BLUR);
  if (!program || !blur) return false;
  gl.useProgram(blur);
  gl.uniform1i(gl.getUniformLocation(blur, 'shade'), 2);
  blurRadius = gl.getUniformLocation(blur, 'radius');
  dots = [[blur, gl.getUniformLocation(blur, 'dot_')], [program, gl.getUniformLocation(program, 'dot_')]];
  shadeMap = gl.createTexture(); shadeStencil = gl.createRenderbuffer(); shadeFrame = gl.createFramebuffer();
  gl.useProgram(program);
  uniform = Object.fromEntries(['view', 'spread', 'desk', 'ink', 'grain', 'size', 'base', 'lift', 'shadow', 'night']
    .map((name) => [name, gl.getUniformLocation(program, name)]));
  buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  [3, 3, 2].forEach((n, k) => {
    gl.enableVertexAttribArray(k);
    gl.vertexAttribPointer(k, n, gl.FLOAT, false, 32, [0, 12, 24][k]);
  });
  const index = [];
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const a = r * (COLS + 1) + c, b = a + COLS + 1;
      index.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(index), gl.STATIC_DRAW);
  inkMap = gl.createTexture(); grainMap = gl.createTexture();
  gl.uniform1i(uniform.ink, 0); gl.uniform1i(uniform.grain, 1);
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  return true;
}
function upload(unit, map, source, wrap) {
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, map);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
}

// Fibres pressed into the paper: a tile shared by the flat page and the sheet.
function fibres(rgb) {
  const tile = document.createElement('canvas');
  tile.width = tile.height = GRAIN;
  const p = tile.getContext('2d');
  let seed = 7;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let k = 0; k < 1500; k++) {
    const x = random() * GRAIN, y = random() * GRAIN, a = random() * Math.PI, l = 2 + random() * 9, bend = (random() - 0.5) * 5;
    p.strokeStyle = `rgb(${rgb.join(' ')} / ${0.02 + random() * 0.05})`;
    p.lineWidth = 0.4 + random() * 0.7;
    for (const ox of [0, -GRAIN, GRAIN]) {
      for (const oy of [0, -GRAIN, GRAIN]) {
        p.beginPath(); p.moveTo(x + ox, y + oy);
        p.quadraticCurveTo(x + ox + Math.cos(a) * l / 2 + bend, y + oy + Math.sin(a) * l / 2, x + ox + Math.cos(a) * l, y + oy + Math.sin(a) * l);
        p.stroke();
      }
    }
  }
  return tile;
}

// The flat page's own dots: shade along the creases and a shadow at two edges.
function dotTile(w, h, rgb, alpha, share) {
  const size = Math.max(1, Math.round(devicePixelRatio || 1)), css = size / (devicePixelRatio || 1);
  const tile = document.createElement('canvas');
  tile.width = w * size; tile.height = h * size;
  const p = tile.getContext('2d');
  p.fillStyle = `rgb(${rgb.join(' ')} / ${alpha})`;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = 0;
      for (let k = 0; k < 3; k++) v |= ((y >> k & 1) << (4 - 2 * k)) | (((x ^ y) >> k & 1) << (5 - 2 * k));
      if (share(x, y) > (v + 0.5) / 64) p.fillRect(x * size, y * size, size, size);
    }
  }
  return [`url(${tile.toDataURL()})`, `${w * css}px ${h * css}px`];
}
function restingDots() {
  const night = colour('--sheet')[0] < 128, ink = night ? [0, 0, 0] : [26, 18, 8];
  const fade = (d) => 0.7 * Math.max(0, 1 - d / 16) ** 1.6, start = (d) => Math.min(1, d / 24);
  const set = (name, [image, size]) => {
    sheet.style.setProperty(`--${name}`, image); sheet.style.setProperty(`--${name}-size`, size);
  };
  set('fold', dotTile(8, 48, night ? colour('--faint') : ink, night ? 0.16 : 0.13, (x, y) => 0.62 * Math.max(0, 1 - Math.abs(y - 23.5) / 24) ** 2));
  set('below', dotTile(8, 16, ink, 0.42, (x, y) => fade(y)));
  set('beside', dotTile(16, 8, ink, 0.42, (x) => fade(x)));
  set('corner', dotTile(16, 16, ink, 0.42, (x, y) => fade(Math.hypot(x, y))));
}

let W, H, cw, ch, dpr;
const colour = (name) => getComputedStyle(sheet).getPropertyValue(name).trim().match(/\w\w/g).map((v) => parseInt(v, 16));
function texturePage() {
  const tile = fibres(colour('--faint'));
  sheet.style.setProperty('--grain', `url(${tile.toDataURL()})`);
  restingDots();
  return tile;
}

// Paint the page's own text, word by word, and hand it to the graphics card.
function print() {
  const box = sheet.getBoundingClientRect();
  W = box.width; H = box.height;
  dpr = Math.min(devicePixelRatio || 1, 3);
  const scale = Math.min(dpr * 1.5, gl.getParameter(gl.MAX_TEXTURE_SIZE) / Math.max(W, H));
  const paper = document.createElement('canvas');
  paper.width = Math.ceil(W * scale); paper.height = Math.ceil(H * scale);
  const p = paper.getContext('2d');
  p.scale(paper.width / W, paper.height / H);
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
  upload(0, inkMap, paper, gl.CLAMP_TO_EDGE);
  upload(1, grainMap, texturePage(), gl.REPEAT);

  cw = Math.min(W + 2 * MARGIN, document.documentElement.clientWidth);
  ch = H + 2 * MARGIN;
  canvas.style.cssText = `width:${cw}px;height:${ch}px;left:${(W - cw) / 2}px;top:${-MARGIN}px`;
  canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr);
  sw = Math.ceil(cw / 3); sh = Math.ceil(ch / 3);
  gl.activeTexture(gl.TEXTURE2);
  gl.bindTexture(gl.TEXTURE_2D, shadeMap);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, sw, sh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.bindRenderbuffer(gl.RENDERBUFFER, shadeStencil);
  gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH24_STENCIL8, sw, sh);
  gl.bindFramebuffer(gl.FRAMEBUFFER, shadeFrame);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, shadeMap, 0);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.RENDERBUFFER, shadeStencil);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  for (const [owner, at] of dots) { gl.useProgram(owner); gl.uniform1f(at, Math.max(1, Math.round(dpr))); }
  gl.uniform2f(uniform.view, cw / 2, ch / 2);
  gl.uniform2f(uniform.size, W, H);
  const base = colour('--sheet');
  gl.uniform3f(uniform.base, ...base.map((v) => v / 255));
  gl.uniform1f(uniform.night, base[0] < 128 ? 1 : 0);
}

let lift = 0, target = 0, from = 0, start = 0, yaw = YAW, pitch = PITCH, since = 0, swaying = false, span = 900;
let drag = null, frame = null;

const vertices = new Float32Array((ROWS + 1) * (COLS + 1) * 8);
const heights = new Float32Array((ROWS + 1) * (COLS + 1));
function shape(t) {
  // Along the page: three panels tilted in turn. The crease is tight, and
  // each panel bows a little because paper resists the fold.
  const Y = [0], Z = [0], breath = swaying ? Math.sin((t - since) / 1900) * 0.02 : 0;
  const fine = 6, step = H / ROWS / fine;
  let y = 0, z = 0;
  for (let k = 0; k < ROWS * fine; k++) {
    // the outer ends stay straight: only the two folds bend
    const v = (k + 0.5) / (ROWS * fine) * 3, wave = Math.sin(Math.PI * Math.max(0.5, Math.min(2.5, v)));
    const a = lift * ((FOLD + breath) * wave / Math.sqrt(wave * wave + 0.012) - 0.2 * Math.sin(2 * Math.PI * v));
    y += Math.cos(a) * step; z += Math.sin(a) * step;
    if (k % fine === fine - 1) { Y.push(y); Z.push(z); }
  }
  const oy = y / 2, oz = (Math.min(...Z) + Math.max(...Z)) / 2;
  const sway = swaying ? Math.sin((t - since) / 2600) * 0.12 : 0;
  const cy = Math.cos((yaw + sway) * lift), sy = Math.sin((yaw + sway) * lift);
  const cp = Math.cos(pitch * lift), sp = Math.sin(pitch * lift);
  const s = 1 - lift * (1 - Math.min(0.92, (cw - 24) / (W * 1.12)));
  const turn = (x, y, z) => {
    const z1 = -x * sy + z * cy;
    return [x * cy + z * sy, y * cp + z1 * sp, z1 * cp - y * sp];
  };
  // Across it: a slack curve that changes down the page, and two loose corners.
  const curl = (x, r) => {
    const u = x / W * 2, v = r / ROWS;
    const loose = smooth(1 - ((1 - u) * W / 2 + v * H) / 110) * 30 + smooth(1 - ((1 + u) * W / 2 + (1 - v) * H) / 90) * 22;
    return lift * (u * u * 13 * Math.sin(2.4 + v * 5) + u * 5 * Math.sin(v * 7) + loose);
  };
  const wide = COLS + 1, xs = (c) => (c / COLS - 0.5) * W;
  for (let r = 0; r <= ROWS; r++) for (let c = 0; c <= COLS; c++) heights[r * wide + c] = Z[r] - oz + curl(xs(c), r);
  let low = Infinity;
  for (let r = 0, k = 0; r <= ROWS; r++) {
    for (let c = 0; c <= COLS; c++, k += 8) {
      const c0 = Math.max(0, c - 1), c1 = Math.min(COLS, c + 1), r0 = Math.max(0, r - 1), r1 = Math.min(ROWS, r + 1);
      const px = xs(c1) - xs(c0), pz = heights[r * wide + c1] - heights[r * wide + c0];
      const qy = Y[r1] - Y[r0], qz = heights[r1 * wide + c] - heights[r0 * wide + c];
      const n = turn(-pz * qy, -px * qz, px * qy);
      const o = turn(xs(c), Y[r] - oy, heights[r * wide + c]).map((v) => v * s);
      low = Math.min(low, o[2]);
      vertices.set(o, k); vertices.set(n, k + 3);
      vertices[k + 6] = c / COLS * W; vertices[k + 7] = r / ROWS * H;
    }
  }
  return low;
}

function draw(t) {
  const desk = 26 * lift - shape(t), count = ROWS * COLS * 6;
  gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.DYNAMIC_DRAW);
  gl.clearColor(0, 0, 0, 0);
  gl.uniform1f(uniform.lift, lift);
  gl.uniform1f(uniform.desk, desk);
  // A broad light: faint shadows, each covering a pixel only once, that drift
  // apart the higher the paper is above the desk.
  gl.bindFramebuffer(gl.FRAMEBUFFER, shadeFrame);
  gl.viewport(0, 0, sw, sh);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
  gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, null);
  gl.disable(gl.DEPTH_TEST); gl.enable(gl.STENCIL_TEST);
  gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
  gl.uniform1f(uniform.shadow, 0.4 / SHADOWS);
  for (let k = 0; k < SHADOWS; k++) {
    const a = k * 2.39996, r = 0.26 * Math.sqrt((k + 0.5) / SHADOWS);
    gl.stencilFunc(gl.NOTEQUAL, k + 1, 255);
    gl.uniform3f(uniform.spread, 0.18 + Math.cos(a) * r, 0.28 + Math.sin(a) * r, 1);
    gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, 0);
  }
  gl.disable(gl.STENCIL_TEST);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.bindTexture(gl.TEXTURE_2D, shadeMap);
  gl.useProgram(blur);
  const soft = 4 + 20 * lift;
  gl.uniform2f(blurRadius, soft / cw, soft / ch);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.useProgram(program);
  gl.enable(gl.DEPTH_TEST);
  gl.uniform1f(uniform.shadow, 0);
  gl.uniform3f(uniform.spread, 0, 0, 0);
  gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, 0);
}

function flat() { canvas.hidden = true; sheet.classList.remove('lifted'); }
function loop(t) {
  frame = null;
  if (canvas.hidden) return;
  const p = Math.max(0, Math.min(1, (t - start) / span));
  lift = from + (target - from) * ease(p);
  if (p === 1 && target === 0) { flat(); return; }
  draw(t);
  if (p < 1 || swaying) wake();
}
function wake() { if (frame === null) frame = requestAnimationFrame(loop); }
function label() { button.textContent = target ? 'lay it flat' : 'lift the page'; }

function move(to, time = to ? 900 : 550) {
  if (canvas.hidden) {
    print();
    canvas.hidden = false; sheet.classList.add('lifted');
    yaw = YAW; pitch = PITCH;
  }
  from = lift; target = to; span = time;
  start = performance.now();
  if (motion.matches) { from = to; start -= span; swaying = false; }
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
canvas.addEventListener('webglcontextlost', () => { lift = target = 0; flat(); button.parentNode.hidden = true; });

for (const d of sheet.querySelectorAll('details')) {
  d.addEventListener('toggle', () => { d.querySelector('.more').textContent = d.open ? 'less' : 'more'; });
}
texturePage();
if (gl && setup()) {
  const relay = () => { if (canvas.hidden) texturePage(); else { print(); wake(); } };
  addEventListener('resize', relay);
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', relay);
  addEventListener('beforeprint', () => { lift = target = 0; flat(); label(); });
  button.parentNode.hidden = false;
  label();
}
