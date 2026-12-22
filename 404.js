// The morning after the storm, in first person. The land is the terrain from
// the homepage at its real size, drawn with plain WebGL into a small picture
// that is then turned into dots. The missing page is on one of the planes.
// BAYER, altitudeTint, sunAt and hut come from profile.js.
(async () => {
  const view = document.querySelector('.view'), canvas = view.querySelector('canvas'), status = view.querySelector('.spotted');
  const calm = matchMedia('(prefers-reduced-motion: reduce)'), dark = matchMedia('(prefers-color-scheme: dark)'), touch = matchMedia('(pointer: coarse)').matches;
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
  if (!gl) return; // the text is a whole page without the view
  const map = async (name) => { const r = await fetch(`/terrain/${name}.json`, { signal: AbortSignal.timeout(12000) }); if (!r.ok) throw new Error(name); return r.json(); };
  let source, beyond; // the walk, and the big peaks around it
  try { [source, beyond] = await Promise.all([map('schynige-platte'), map('oberland')]); } catch { return; }

  const TAU = 2 * Math.PI, TALL = 1.2, SHELTER = [313.15, 89.66]; // heights are drawn a little taller than they are
  const DAWN = Date.UTC(2026, 7, 2, 3, 56), MORNING = 100 * 60, HURRY = 20; // an August day, twenty times as fast
  const DUSK = Date.UTC(2026, 7, 1, 19, 32), EVENING = 100 * 60; // the evening before, if you sleep in the tent: 21:32, blue, one light on. Later on, night
  const FLIGHTS = [
    ['A319', 'Madrid', 'Lunch there is at three.'],
    ['A320', 'Lisbon', 'Window seats on the left get the Alps.'],
    ['A330', 'New York', 'Eight more hours of this.'],
    ['A320', 'Palma', 'Somebody up there is already wearing the hat.'],
    ['737', 'Reykjavík', 'Everyone on board packed a second jumper.'],
    ['A321', 'Istanbul', 'Most of them are only changing planes.'],
    ['A320', 'Naples', 'The coffee gets better from here.'],
    ['A350', 'Singapore', 'It lands tomorrow.'],
    ['A321', 'Athens', 'The Alps, then sea, then done.'],
    ['A220', 'Zurich', 'Tray tables up, ten minutes to go.'],
    ['A220', 'Helsinki', 'Nobody on board is talking, and everybody is fine with it.'],
    ['737', 'Edinburgh', 'They have been told about the weather.'],
    ['A380', 'Dubai', 'Two floors, and still no legroom.'],
    ['ATR 72', 'Florence', 'Small plane, big mountains, good view.'],
  ];

  /* ---------- the land, in metres around the shelter: x east, y up, z south ---------- */
  const [gw, gh, lo, hi, cell, data] = source.dem, raw = atob(data);
  const H = Float32Array.from({ length: gw * gh }, (_, k) => (raw.charCodeAt(k * 2) | raw.charCodeAt(k * 2 + 1) << 8) / 65535 * (hi - lo) * TALL);
  const [ww, wh, wlo, whi, wcell, wdata] = beyond.dem, wraw = atob(wdata), [WX, WZ] = beyond.origin;
  const WIDE = Float32Array.from({ length: ww * wh }, (_, k) => ((wraw.charCodeAt(k * 2) | wraw.charCodeAt(k * 2 + 1) << 8) / 65535 * (whi - wlo) + wlo - lo) * TALL);
  // Bachalpsee and the small lake below it are perfectly level in the data.
  // Their beds are dug out, and water put back on top.
  const lakes = [[350, 94], [358, 102]].map(([i, j]) => {
    const level = H[j * gw + i], todo = [j * gw + i], bed = new Set(todo), shore = new Set();
    while (todo.length) { const k = todo.pop(); for (const n of [k - 1, k + 1, k - gw, k + gw]) if (!bed.has(n) && Math.abs(H[n] - level) < 0.45) { bed.add(n); todo.push(n); } }
    for (const k of bed) for (const n of [-1, 1, -gw, gw, -gw - 1, -gw + 1, gw - 1, gw + 1]) if (!bed.has(k + n)) shore.add(k + n);
    for (const k of bed) H[k] -= 3.5;
    for (const k of shore) H[k] = Math.max(H[k], level + 1.6); // a bank, where the land beyond is lower than the lake
    return { level: level - 0.1, bed, near: new Set([...bed, ...shore]) };
  });
  const wet = (x, z) => { const k = Math.round(z / cell + SHELTER[1]) * gw + Math.round(x / cell + SHELTER[0]); return lakes.some((l) => l.near.has(k) && heightAt(x, z) < l.level - 0.25); };
  const weights = (t) => [(1 - t) ** 3 / 6, (3 * t ** 3 - 6 * t * t + 4) / 6, (-3 * t ** 3 + 3 * t * t + 3 * t + 1) / 6, t ** 3 / 6];
  const bumps = (x, z) => 0.22 * Math.sin(x * 0.31 + 1.7 * Math.sin(z * 0.17)) + 0.16 * Math.sin(z * 0.43 + 1.3 * Math.sin(x * 0.23));
  const heightAt = (x, z) => {
    const gx = x / cell + SHELTER[0], gz = z / cell + SHELTER[1], i = Math.floor(gx), j = Math.floor(gz), a = weights(gx - i), b = weights(gz - j);
    let h = 0;
    for (let n = 0; n < 4; n++) for (let m = 0; m < 4; m++) h += H[Math.max(0, Math.min(gh - 1, j + n - 1)) * gw + Math.max(0, Math.min(gw - 1, i + m - 1))] * a[m] * b[n];
    return h + bumps(x, z);
  };
  const path = []; // the recorded walk, rounded off between its points
  { const p = [], r = source.route;
    for (let k = 0; k < r.length; k += 2) p.push([(r[k] - SHELTER[0]) * cell, (r[k + 1] - SHELTER[1]) * cell]);
    for (let i = 0; i < p.length - 1; i++) for (let f = 0; f < 6; f++) {
      const t = f / 6, [a, b, c, d] = [-1, 0, 1, 2].map((o) => p[Math.max(0, Math.min(p.length - 1, i + o))]);
      path.push([0, 1].map((n) => b[n] + t * (c[n] - a[n] + t * (2 * a[n] - 5 * b[n] + 4 * c[n] - d[n] + t * (3 * (b[n] - c[n]) + d[n] - a[n]))) / 2));
    }
    path.push(p.at(-1)); }

  /* ---------- shaders ---------- */
  const COMMON = `#version 300 es
  precision highp float; precision highp int; precision highp sampler2D;
  uniform mat4 camera; uniform vec3 eye; uniform float time, dark, day, dusk, night, torch; uniform vec3 sun, gaze; uniform vec4 fire, camp;
  uniform sampler2D heights, ground, peaks, peakGround; uniform vec4 trail[24];
  uniform vec3 forest, meadow, rock, summit, ink, faint, red, lamp, lake;
  const vec2 HOME = vec2(${SHELTER}); const float CELL = ${cell.toFixed(4)}; const ivec2 SIZE = ivec2(${gw}, ${gh});
  float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f *= f * (3. - 2. * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.), f.x), f.y); }
  vec4 bend(float t) { float s = 1. - t; return vec4(s * s * s, 3. * t * t * t - 6. * t * t + 4., -3. * t * t * t + 3. * t * t + 3. * t + 1., t * t * t) / 6.; }
  float heightAt(vec2 p) {
    vec2 g = p / CELL + HOME; ivec2 i = ivec2(floor(g)); vec4 a = bend(fract(g.x)), b = bend(fract(g.y)); float h = 0.;
    for (int n = 0; n < 4; n++) for (int m = 0; m < 4; m++) h += texelFetch(heights, clamp(i + ivec2(m, n) - 1, ivec2(0), SIZE - 1), 0).r * a[m] * b[n];
    return h + .22 * sin(p.x * .31 + 1.7 * sin(p.y * .17)) + .16 * sin(p.y * .43 + 1.3 * sin(p.x * .23));
  }
  vec4 groundAt(vec2 p) { return texture(ground, (p / CELL + HOME + .5) / vec2(SIZE)); } // light, slope east, slope south
  const vec3 WIDE = vec3(${WX.toFixed(1)}, ${WZ.toFixed(1)}, ${wcell.toFixed(1)}); const ivec2 SPAN = ivec2(${ww}, ${wh});
  bool within(vec2 p, float rim) { vec2 g = p / CELL + HOME; return all(greaterThan(g, vec2(rim))) && all(lessThan(g, vec2(SIZE) - 1. - rim)); }
  float scree(vec2 p) { return smoothstep(.55, .7, noise(p * .017 + 3.)) * (1. - smoothstep(500., 1100., length(p))); } // loose stone below the shelter
  float offTrail(vec2 p) { float d = 1e9; for (int i = 0; i < 24; i++) { vec2 a = trail[i].xy, b = trail[i].zw - a, q = p - a; q -= b * clamp(dot(q, b) / max(dot(b, b), .01), 0., 1.); d = min(d, dot(q, q)); } return sqrt(d); }
  `;
  // colour and how many dots: ink gathers in the shadows on paper, light on black
  const SHADE = `
  out vec4 dots;
  vec4 shade(vec3 at, vec3 colour, float light) {
    float far = distance(at, eye), glow = fire.w * 1.5 / (1. + pow(distance(at, fire.xyz) / 3.2, 2.)) + camp.w / (1. + pow(distance(at, camp.xyz) / 2.2, 2.));
    float beam = torch * smoothstep(.87, .985, dot(normalize(at - eye), gaze)) / (1. + pow(far / 16., 2.)); // the headlamp
    light = clamp(clamp(light, 0., 1.) * (1. - .62 * night) + beam * (.55 + .6 * light), 0., 1.); colour = mix(colour, vec3(1., .95, .82), beam * .35);
    float many = dark > .5 ? .05 + .95 * light : 1. - .92 * light;
    vec2 rim = min(at.xz - WIDE.xy, WIDE.xy + vec2(SPAN - 1) * WIDE.z - at.xz);
    many *= smoothstep(0., 3500., min(rim.x, rim.y)) * (1. - .5 * smoothstep(300., 18000., far));
    colour = mix(colour, vec3(.5, .52, .86), dusk * (.12 + .4 * smoothstep(300., 7000., far)) * (1. - beam));
    glow = clamp(glow, 0., 1.) * (.45 + .55 * clamp(light * 1.6, 0., 1.));
    return vec4(mix(colour, lamp, clamp(glow * 1.7, 0., 1.)), clamp(max(many, glow * .9), 0., 1.));
  }`;
  const LAND_V = COMMON + `
  uniform vec4 patch_; uniform int across; out vec3 at;
  void main() {
    vec2 p = patch_.xy + vec2(gl_VertexID % across, gl_VertexID / across) * patch_.z;
    at = vec3(p, 0.).xzy; at.y = heightAt(p); gl_Position = camera * vec4(at, 1.);
  }`;
  const LAND_F = COMMON + SHADE + `
  uniform vec3 hole; in vec3 at;
  void main() {
    vec2 h = abs(at.xz - hole.xy); if (max(h.x, h.y) < hole.z) discard; // a finer piece covers this
    vec4 g = groundAt(at.xz); vec2 lean = (g.yz - .5) * 4.; float flat_ = 1. / sqrt(1. + dot(lean, lean)), far = distance(at, eye);
    float high = at.y / ${TALL.toFixed(2)} + ${lo.toFixed(1)}, near = 1. - smoothstep(20., 110., far);
    float green = smoothstep(.66, .84, flat_ + (noise(at.xz * .05) - .5) * .2) * (1. - smoothstep(2560., 2720., high));
    vec3 colour = mix(mix(rock, summit, smoothstep(2350., 2700., high)), mix(forest, meadow, noise(at.xz * .035) * .7 + .3 * noise(at.xz * .6)), green);
    float loose = scree(at.xz); colour = mix(colour, mix(rock, summit, noise(at.xz * 1.7)), loose * .8);
    float light = g.x + (noise(at.xz * .045) - .5) * .16 + near * ((noise(at.xz * 1.3) - .5) * .22 + (noise(at.xz * 7.) - .5) * .2);
    float mark = 0.; if (far < 260.) { float off = offTrail(at.xz), worn = 1. - smoothstep(.3, .8, off + (noise(at.xz * 2.1) - .5) * .5); colour = mix(colour, summit, worn); light += worn * .3;
      float wide = max(.05, far * .0016); mark = (1. - smoothstep(wide * .8, wide * 1.2, off + (noise(at.xz * 9.) - .5) * .03)) * (1. - smoothstep(170., 230., far)); }
    dots = shade(at, colour, light); dots = mix(dots, vec4(red, .95), mark); // the line on the map, up close
    // fog left over in the valleys
    float fog = (1. - smoothstep(1350., 1750., high + 260. * (noise(at.xz * .0016 + time * .004) - .5))) * smoothstep(900., 2600., far);
    dots = mix(dots, vec4(mix(lake, summit, .55 + .3 * day), dark > .5 ? .26 + .3 * day - .13 * night : .12 + .2 * night), fog);
  }`;
  const GRASS_V = COMMON + `
  uniform int across; uniform float apart; uniform vec3 part; out vec3 at; out vec3 tint; out float light;
  void main() {
    ivec2 n = ivec2(gl_InstanceID % int(part.z), gl_InstanceID / int(part.z)) + ivec2(part.xy); vec2 c = floor(eye.xz / apart) + vec2(n);
    float a = hash(c), b = hash(c + 71.3), reach = float(across) * apart * .5; vec2 p = (c + vec2(a, b)) * apart;
    float far = distance(p, eye.xz), size = 1. - smoothstep(reach * .62, reach * .95, far); gl_Position = vec4(0, 0, 2, 1); if (size <= 0.) return; vec4 g = groundAt(p); vec2 lean = (g.yz - .5) * 4.;
    if (dot(lean, lean) > .9 || length(p) < 4.6 || distance(p, fire.xz) < 1.5 || offTrail(p) < .75 || (gl_VertexID > 17 && b >= .06)) return;
    size *= (.45 + .9 * noise(p * .11)) * (1. - scree(p) * .9);
    int blade = gl_VertexID / 3, corner = gl_VertexID % 3; float t = hash(c + float(blade) * 3.7), turn = t * 6.283, wind = sin(time * 1.1 + p.x * .25 + p.y * .13) * .06 + .03 * sin(time * 2.7 + a * 9.);
    vec2 side = vec2(cos(turn), sin(turn)); at = vec3(p, 0.).xzy; at.xz += side.yx * (.03 + .13 * t); light = g.x;
    float tall = (.1 + .26 * hash(c + float(blade))) * size;
    tint = mix(forest, meadow, .35 + .65 * t); at.y = heightAt(at.xz) - .02;
    if (blade < 6) { if (corner == 2) { at.y += tall; at.xz += side * tall * .4 + vec2(wind, wind * .5) * tall * 4.; light += .28; } else at.xz += side.yx * vec2(1, -1) * (corner == 0 ? .016 : -.016); }
    else { // now and then a flower
      t = 0.; at.xz = p; at.y = heightAt(p); float one = b < .06 ? size : 0.; at.y += .2 * one; at.xz += wind * .6; tint = a < .35 ? lamp : a < .7 ? vec3(.55, .49, .78) : summit; light = .95;
      vec3 right = normalize(vec3(camera[0][0], camera[1][0], camera[2][0])); at += (right * (corner == 0 ? -1. : corner == 1 ? 1. : 0.) + vec3(0, corner == 2 ? (blade == 6 ? 1. : -1.) : 0., 0)) * .028 * one;
    }
    gl_Position = camera * vec4(at, 1.);
  }`;
  const PLAIN_F = COMMON + SHADE + `in vec3 at; in vec3 tint; in float light; void main() { dots = shade(at, tint, light); }`;
  const ROCK_V = COMMON + `
  uniform int across; uniform float apart; uniform vec3 part; out vec3 at; out vec4 tint;
  const vec3 P[6] = vec3[6](vec3(1, 0, 0), vec3(0, 0, 1), vec3(-1, 0, 0), vec3(0, 0, -1), vec3(0, 1, 0), vec3(0, -1, 0));
  const int F[24] = int[24](0, 4, 1, 1, 4, 2, 2, 4, 3, 3, 4, 0, 1, 5, 0, 2, 5, 1, 3, 5, 2, 0, 5, 3);
  void main() {
    ivec2 n = ivec2(gl_InstanceID % int(part.z), gl_InstanceID / int(part.z)) + ivec2(part.xy); vec2 c = floor(eye.xz / apart) + vec2(n);
    float a = hash(c + 5.1), b = hash(c + 17.7), s = hash(c + 31.); vec2 p = (c + vec2(a, b)) * apart;
    float loose = max(scree(p) * .85, .55 * (1. - smoothstep(10., 45., length(p)))), some = .3 + .6 * loose; s = s < some && length(p) > 7. && distance(p, fire.xz) > 4. && offTrail(p) > 1.2 ? .14 + .2 * loose + 1.1 * pow(s / some, 5.) * smoothstep(12., 40., length(p)) : 0.;
    s *= 1. - smoothstep(.8, 1., distance(p, eye.xz) / (float(across) * apart * .5));
    if (s <= 0.) { gl_Position = vec4(0, 0, 2, 1); return; }
    int k = F[gl_VertexID]; vec3 v = P[k]; v *= .7 + .6 * hash(c + float(k) * 9.1); v.y *= .35 + .4 * a; float t = a * 6.; v.xz = mat2(cos(t), sin(t), -sin(t), cos(t)) * v.xz;
    at = vec3(p.x, heightAt(p) + s * .12, p.y) + v * s; tint = vec4(mix(rock, summit, b), 0.); gl_Position = camera * vec4(at, 1.);
  }`;
  const THING_V = COMMON + `layout(location = 0) in vec3 p; layout(location = 1) in vec4 c; out vec3 at; out vec4 tint; void main() { at = p; tint = c; gl_Position = camera * vec4(p, 1.); }`;
  const SOLID_F = COMMON + SHADE + `
  in vec3 at; in vec4 tint;
  void main() {
    vec3 n = normalize(cross(dFdx(at), dFdy(at))); if (dot(n, eye - at) < 0.) n = -n;
    float sky = clamp(dot(n, vec3(-.45, .75, -.4)), 0., 1.), light = mix(.12 + .34 * sky, .2 + .3 * sky + .5 * max(0., dot(n, sun)) * groundAt(at.xz).x * 2., day);
    light += ((tint.a > 0. ? 0. : step(.86, fract(at.y * 3.2))) * -.16 + (noise(at.xz * 5. + at.y * 7.) - .5) * .12) * step(abs(n.y), .5);
    dots = shade(at, tint.rgb, light);
    if (tint.a < 0.) dots = vec4(tint.rgb, 1.); // print, not lit
    else if (tint.a > .01) dots = vec4(mix(tint.rgb, lamp, tint.a * tint.a), tint.a * (1. - .3 * day) * (.96 + .04 * sin(time * 1.3)));
  }`;
  const SKY_V = `#version 300 es
  void main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4. - 1., 1., 1.); }`;
  const SKY = `
  uniform vec2 bolt;
  vec4 skyAt(vec3 d) {
    vec4 dots;
    float el = asin(d.y), az = atan(d.x, -d.z), off = acos(clamp(dot(normalize(d.xz), normalize(sun.xz)), -1., 1.)), low = asin(sun.y);
    float dawn = smoothstep(-.17, -.03, low) * (1. - .75 * smoothstep(.12, .4, low));
    float glow = dawn * exp(-pow(max(el, 0.) / .2, 2.)) * (.25 + .75 * exp(-pow(off / .95, 2.)));
    vec3 blue = mix(mix(lake, vec3(.545, .494, .784), .3 + .3 * dawn), vec3(.27, .4, .86), dusk * .85), warm = mix(lamp, red, smoothstep(.02, .17, el));
    float many = (dark > .5 ? .16 : .1) + (dark > .5 ? .05 : .04) * smoothstep(.0, 1., el) + .06 * day + dusk * mix(.1, .3, smoothstep(-.24, -.08, low)) * (1. - .45 * smoothstep(.1, 1.1, el));
    many = mix(many, dark > .5 ? .075 : .5, night); blue = mix(blue, dark > .5 ? vec3(.24, .3, .6) : vec3(.17, .21, .42), night * .85);
    dots = vec4(mix(blue, warm, clamp(glow * 2.6, 0., 1.)), many + glow * (dark > .5 ? .55 : .42));
    float disc = acos(clamp(dot(d, sun), -1., 1.)); dots = mix(dots, vec4(lamp, .95), smoothstep(.026, .022, disc)); dots.a += .3 * exp(-pow(disc / .09, 2.)) * smoothstep(-.03, .02, low);
    vec3 cellAt = d * 150., box = floor(cellAt); vec2 id = box.xy + box.z * vec2(17.3, 41.7); // stars
    if (hash(id) > .985 && length(fract(cellAt) - .5) < .24 && el > .0) dots = mix(dots, vec4(ink, (dark > .5 ? 1. : .5 * (1. - night)) * (.55 + .45 * sin(time * .7 + hash(id + 3.) * 40.))), 1. - smoothstep(-.09, .02, low));
    if (night > 0. && el > 0.) { // the Milky Way, from the south over your head to the north east. On paper the stars are left blank
      float b = dot(d, vec3(-.883, .342, -.321)), a = dot(d, vec3(-.27, 0., .96)); vec2 w = vec2(a * 5., b * 9.);
      float body = exp(-pow(b / .2, 2.)) * (.3 + .55 * noise(w) + .45 * noise(w * 3.1 + 5.)), rift = exp(-pow((b - .02 + .12 * (noise(w * .8 + 9.) - .5)) / .055, 2.)) * smoothstep(.25, .7, noise(w * 1.7 + 2.));
      float milk = clamp(body * (1. - .8 * rift), 0., 1.) * night * smoothstep(0., .3, el);
      dots = vec4(mix(dots.rgb, dark > .5 ? vec3(.74, .73, .9) : dots.rgb, milk * .8), dots.a + (dark > .5 ? .3 : -.34) * milk);
      vec3 fine = d * 190., b3 = floor(fine); vec2 star = b3.xy + b3.z * vec2(23.1, 57.9); float h = hash(star + 40.);
      if (h > mix(.988, .945, milk) && length(fract(fine) - .5) < .32) dots = mix(dots, vec4(mix(ink, vec3(.75, .82, 1.), hash(star + 7.) * .6), dark > .5 ? .5 + .5 * hash(star + 9.) : 0.), night);
    }
    if (dusk > .5 && el > 0. && el < .34) { // what is left of the storm: a few clouds caught on the peaks
      vec2 q = vec2(az + time * .0006, el * 1.7); q = mat2(.88, .47, -.47, .88) * (q + .035 * vec2(noise(q * 24.), noise(q * 24. + 9.)));
      float mass = noise(vec2(az * 5. + time * .004, 2.)) * .45 + noise(q * 15.) * .28 + noise(q * 37.) * .17 + noise(q * 83.) * .1;
      float body = smoothstep(.5, .66, mass + .12 - abs(el - .15) * 2.6) * smoothstep(1.4, 1.9, az) * smoothstep(3.6, 3.1, az);
      dots = mix(dots, vec4(mix(vec3(.62, .6, .9), vec3(.97, .86, .93), smoothstep(.1, .2, el + mass * .06)), (dark > .5 ? .5 + .45 * mass : .16) * mix(.6, 1., smoothstep(-.24, -.08, low))), body * .9 * (1. - .65 * night));
    }
    // the storm, on its way out in the north east
    float u = az - .42 + time * .0004, edge = (1. - smoothstep(.3, .62, abs(u))) * (1. - dusk);
    if (edge > 0.) {
      float puff = noise(vec2(u * 9., el * 13.) + 4.) * .55 + noise(vec2(u * 21. + time * .01, el * 30.)) * .3 + noise(vec2(u * 50., el * 70.)) * .15;
      float body = smoothstep(.34, .62, puff * edge + .3 * edge - abs(el - .3) * 1.5), veil = edge * edge * smoothstep(.0, .1, el) * smoothstep(.3, .2, el) * (.6 + .4 * sin(u * 90. + el * 26. + time * .25));
      float flash = bolt.x * exp(-pow((u - bolt.y) / .11, 2.) - pow((el - .27) / .07, 2.));
      dots = mix(dots, vec4(mix(faint, ink, dark > .5 ? .1 + .5 * puff : .2), dark > .5 ? .13 + .4 * puff * puff : .72 - .35 * puff), body * .92);
      dots = mix(dots, vec4(faint, dark > .5 ? .3 : .4), veil * .5 * (1. - body)); dots = mix(dots, vec4(lamp, .85), clamp(flash * body, 0., 1.));
    }
    return clamp(dots, 0., 1.);
  }`;
  const SKY_F = COMMON + SKY + `
  uniform vec3 ahead, right, above; uniform vec2 window; out vec4 dots;
  void main() { vec2 s = gl_FragCoord.xy / window * 2. - 1.; dots = skyAt(normalize(ahead + right * s.x + above * s.y)); }`;
  // the ring of peaks outside the walk's own map
  const PEAKS_V = COMMON + `
  out vec3 at;
  void main() { ivec2 n = ivec2(gl_VertexID % SPAN.x, gl_VertexID / SPAN.x); at = vec3(WIDE.xy + vec2(n) * WIDE.z, texelFetch(peaks, n, 0).r).xzy; gl_Position = camera * vec4(at, 1.); }`;
  const PEAKS_F = COMMON + SHADE + `
  in vec3 at;
  void main() {
    if (within(at.xz, 2.)) discard;
    vec4 g = texture(peakGround, ((at.xz - WIDE.xy) / WIDE.z + .5) / vec2(SPAN)); vec2 lean = (g.yz - .5) * 4.; float flat_ = 1. / sqrt(1. + dot(lean, lean));
    float high = at.y / ${TALL.toFixed(2)} + ${lo.toFixed(1)}, rough = noise(at.xz * .006) * .6 + noise(at.xz * .02) * .4, far = distance(at, eye);
    vec3 colour = mix(mix(forest, meadow, smoothstep(1300., 2100., high)), mix(rock, summit, .35), max(smoothstep(2150., 2550., high), 1. - smoothstep(.6, .8, flat_)));
    float snow = smoothstep(2750., 3150., high + (rough - .5) * 700.) * smoothstep(.46, .66, flat_ + (rough - .5) * .25);
    dots = shade(at, mix(colour, vec3(.9, .93, 1.), snow), g.x * (.8 + .4 * rough) + snow * (.3 + .2 * day + .2 * dusk - .12 * night));
    float fog = 1. - smoothstep(1250., 1700., high + 300. * (noise(at.xz * .0011 + time * .004) - .5));
    dots = mix(dots, vec4(mix(lake, summit, .55 + .3 * day), dark > .5 ? .26 + .3 * day - .13 * night : .12 + .2 * night), fog * smoothstep(900., 2600., far));
  }`;
  // still water: the sky and the mountains upside down
  const WATER_V = COMMON + `layout(location = 0) in vec3 p; out vec3 at; void main() { at = p; gl_Position = camera * vec4(at, 1.); }`;
  const WATER_F = COMMON + SKY + SHADE + `
  in vec3 at; uniform vec4 rings[12];
  void main() {
    float far = distance(at, eye), calm = 1. / (1. + far * .004); vec2 p = at.xz;
    vec2 ripple = vec2(noise(p * vec2(.9, 2.3) + time * .35) + noise(p * 3.1 - time * .5) * .4 - .7, noise(p * vec2(2.1, .8) - time * .3) + noise(p * 2.7 + time * .4) * .4 - .7) * .05 * calm;
    vec3 look = normalize(at - eye), back = reflect(look, normalize(vec3(ripple.x, 1., ripple.y))); back.y = max(back.y, .01);
    vec4 seen = skyAt(back); float t = 25.;
    for (int i = 0; i < 38; i++) {
      vec3 q = at + back * t; if (q.y > ${((Math.max(hi, whi) - lo) * TALL).toFixed(1)}) break; bool here = within(q.xz, 1.); ivec2 n = here ? ivec2(q.xz / CELL + HOME + .5) : ivec2((q.xz - WIDE.xy) / WIDE.z + .5);
      if (!here && (any(lessThan(n, ivec2(0))) || any(greaterThanEqual(n, SPAN)))) break;
      if ((here ? texelFetch(heights, n, 0).r : texelFetch(peaks, n, 0).r) > q.y) {
        float light = here ? texelFetch(ground, n, 0).r : texelFetch(peakGround, n, 0).r; vec3 tint = q.y / ${TALL.toFixed(2)} + ${lo.toFixed(1)} > 2500. ? summit : mix(forest, rock, .4);
        seen = vec4(mix(tint, lake, .25), dark > .5 ? .05 + .6 * light : .85 - .6 * light); break;
      }
      t *= 1.19;
    }
    float graze = pow(1. - max(0., -look.y), 3.);
    dots = mix(vec4(lake * .75, dark > .5 ? .14 : .62), seen, .3 + .65 * graze);
    float glow = camp.w * 2. / (1. + pow(distance(at, camp.xyz) / 14., 2.)); dots.a = clamp(dots.a + (noise(p * vec2(.5, 6.) + time * .2) - .5) * .1, 0., 1.); dots = mix(dots, vec4(lamp, .8), clamp(glow * .25, 0., .6));
    for (int i = 0; i < 12; i++) { // where a stone touched
      float age = time - rings[i].z; if (rings[i].w <= 0. || age < 0. || age > 6.) continue;
      float d = distance(p, rings[i].xy), wide = .09 + age * .05, wave = exp(-pow((d - age * .9) / wide, 2.)) + .6 * exp(-pow((d - age * .5) / wide, 2.));
      dots = mix(dots, dark > .5 ? vec4(summit, .95) : vec4(lake * .55, .95), clamp(wave * rings[i].w * (1. - age / 6.), 0., 1.));
    }
  }`;
  // everything that always faces you: 0 flames, 1 smoke, 2 plane, 3 trail, 4 the page, 5 the thread above it, 6 a light far away, 7 a shooting star
  const CARD_V = COMMON + `uniform vec3 place, wide, tall; out vec2 uv; void main() { uv = vec2(gl_VertexID & 1, gl_VertexID >> 1); gl_Position = camera * vec4(place + wide * (uv.x - .5) + tall * uv.y, 1.); }`;
  const CARD_F = COMMON + `
  uniform int kind; uniform float chosen, seed; uniform vec2 shift; in vec2 uv; out vec4 dots;
  const int PLANE[5] = int[5](24, 508, 511, 3, 1); // rows from below, nine dots wide
  void main() {
    float x = uv.x * 2. - 1.;
    if (kind == 0) {
      float n = noise(vec2(x * 3. + 7., uv.y * 3. - time * 2.1)) * .6 + noise(vec2(x * 7., uv.y * 6. - time * 3.4)) * .4, body = 1.15 - uv.y - pow(abs(x) * (1.1 + uv.y * .9), 1.5) + (n - .5) * .85 * (uv.y + .25) - .9 * smoothstep(.55, 1., uv.y);
      if (body < .2) discard; dots = vec4(mix(red, mix(lamp, vec3(1., .96, .8), smoothstep(.75, 1.1, body)), smoothstep(.3, .6, body)), .97);
    } else if (kind == 1) {
      float c = sin(uv.y * 5. - time * .5) * .22 * uv.y, n = noise(vec2(x * 3., uv.y * 8. - time * .5)); float t = (1. - uv.y) * smoothstep(.12 + uv.y * .7, 0., abs(x - c)) * n * .75;
      if (t < hash(floor(gl_FragCoord.xy) + shift) * .6 + .03) discard; dots = vec4(faint, .8);
    } else if (kind == 2) {
      if (night > .5) { // at night only its lights
        vec2 q = uv * vec2(9, 5); float on = fract(time * .75 + seed); bool strobe = on < .07 || (on > .14 && on < .2);
        if (length(q - vec2(4.5, 2.5)) < (strobe ? 1.5 : .75)) { dots = vec4(mix(dark > .5 ? vec3(1.) : ink, red, chosen), 1.); return; }
        if (length(q - vec2(1., 2.5)) < .6) { dots = vec4(red, 1.); return; } if (length(q - vec2(8., 2.5)) < .6) { dots = vec4(.35, .75, .45, 1.); return; } discard;
      }
      ivec2 p = ivec2(uv * vec2(9, 5)); if ((PLANE[p.y] >> p.x & 1) == 0) discard; dots = vec4(mix(ink, red, chosen), 1.);
    } else if (kind == 3) {
      float t = uv.x, w = .12 + .8 * t, y = abs(uv.y * 2. - 1. + sin(t * 9.) * .15 * t); if (y > w || (1. - .8 * night) * (1. - t) * (1. - y / w * .6) < hash(floor(gl_FragCoord.xy) + shift) + .05) discard; dots = vec4(mix(dark > .5 ? summit : faint, red, chosen), .85);
    } else if (kind == 4) {
      vec2 p = uv * vec2(14, 18); bool fold = p.x > 9. && p.y > 13. && p.x + p.y > 27.; if (fold) discard;
      bool line = min(p.x, 14. - p.x) < 1. || min(p.y, 18. - p.y) < 1.; dots = line ? vec4(vec3(.06), 1.) : vec4(vec3(1.), 1.);
    } else if (kind == 7) { if (abs(uv.y - .5) > .1 + .4 * uv.x || uv.x * chosen < hash(floor(gl_FragCoord.xy) + shift)) discard; dots = dark > .5 ? vec4(1., .98, .9, 1.) : vec4(0.);
    } else if (kind == 6) { float d = length(uv * 2. - 1.); if (d > 1. || (1. - d) * 1.3 < hash(floor(gl_FragCoord.xy) + shift)) discard; dots = vec4(lamp, 1.);
    } else { if (fract(uv.y * 30. - time * .3) > .4) discard; dots = vec4(red, .9); }
  }`;
  // drawn a little nearer than it is, so the ground doesn't swallow it, but never so much that it shows through a mountain
  const LINE_V = COMMON + `layout(location = 0) in vec3 p; out float far; void main() { far = distance(p, eye); vec3 q = p - vec3(0, 1.7 * (1. - smoothstep(120., 500., far)), 0); gl_Position = camera * vec4(q + (eye - q) / far * min(far * .005 + far * far * 2.5e-7, 45.), 1.); }`;
  const LINE_F = COMMON + `in float far; out vec4 dots; void main() { if (far < 130.) discard; dots = vec4(red, 1.); }`;
  // grass and stones thinner than a dot would blink while you walk: each picture is blended with the last one, moved to where things are now
  const STEADY_F = COMMON + `
  uniform sampler2D picture, depth, past; uniform vec3 ahead, right, above; uniform vec2 window; uniform mat4 before; uniform float keep; out vec4 dots;
  const ivec2 NEXT[4] = ivec2[4](ivec2(1, 0), ivec2(-1, 0), ivec2(0, 1), ivec2(0, -1));
  void main() {
    ivec2 p = ivec2(gl_FragCoord.xy), top = textureSize(depth, 0) - 1; dots = texelFetch(picture, p, 0); if (keep <= 0.) return;
    vec2 s = gl_FragCoord.xy / window * 2. - 1.; float z = .25 / (1. - texelFetch(depth, p, 0).r * (1. - .25 / 45000.));
    vec4 q = before * vec4(eye + (ahead + right * s.x + above * s.y) * z, 1.); vec2 uv = q.xy / q.w * .5 + .5;
    if (q.w <= 0. || any(lessThan(uv, vec2(0))) || any(greaterThan(uv, vec2(1)))) return;
    vec4 low = dots, high = dots; for (int k = 0; k < 4; k++) { vec4 c = texelFetch(picture, clamp(p + NEXT[k], ivec2(0), top), 0); low = min(low, c); high = max(high, c); }
    vec4 old = clamp(textureLod(past, uv, 0.), low, high), change = dots - old; dots = old + change * (1. - keep) + sign(change) * min(abs(change) * keep, .5 / 255.); // the last bit gets there too
  }`;
  const DOTS_F = `#version 300 es
  precision highp float; uniform sampler2D picture, depth; uniform vec3 paper, ink; uniform vec2 shift; uniform float dark, below, veil; out vec4 colour;
  float bayer(ivec2 p) { int v = 0; for (int b = 0; b < 3; b++) { int x = p.x >> b & 1, y = p.y >> b & 1; v = v * 4 + (x ^ y) * 2 + y; } return (float(v) + .5) / 64.; }
  float away(ivec2 p) { float z = texelFetch(depth, p, 0).r; return .25 / (1. - z * (1. - .25 / 45000.)); }
  void main() {
    ivec2 p = ivec2(gl_FragCoord.xy), top = textureSize(depth, 0) - 1; vec4 c = texelFetch(picture, p, 0); float z = away(p);
    // an outline wherever something stands in front of something far behind it
    if (z > 14. && z < 40000.) { float b = max(max(away(min(p + ivec2(1, 0), top)), away(max(p - ivec2(1, 0), ivec2(0)))), away(min(p + ivec2(0, 1), top)));
      if (b > z * 1.16 + 3.) { c.rgb = mix(c.rgb, ink, dark > .5 ? .25 : .5); c.a = max(c.a, .9 - .4 * smoothstep(500., 20000., z)); } }
    c.a *= 1. - .8 * smoothstep(below, below * .55, gl_FragCoord.y); // quiet ground under the caption
    c.a *= 1. - veil;
    colour = vec4(c.a > bayer((p + ivec2(shift)) & 7) ? c.rgb : paper, 1.);
  }`;
  const programs = {};
  const program = (name, vs, fs) => {
    const p = gl.createProgram();
    for (const [type, text] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type); gl.shaderSource(s, text); gl.compileShader(s); gl.attachShader(p, s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`${name}: ${gl.getShaderInfoLog(s)}`);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`${name}: ${gl.getProgramInfoLog(p)}`);
    const at = {};
    for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const u = gl.getActiveUniform(p, i), n = u.name.replace('[0]', ''); at[n] = [gl.getUniformLocation(p, u.name), u.type]; }
    programs[name] = { p, at };
  };
  try {
    program('land', LAND_V, LAND_F); program('grass', GRASS_V, PLAIN_F); program('rocks', ROCK_V, SOLID_F); program('things', THING_V, SOLID_F);
    program('sky', SKY_V, SKY_F); program('peaks', PEAKS_V, PEAKS_F); program('water', WATER_V, WATER_F); program('card', CARD_V, CARD_F); program('line', LINE_V, LINE_F); program('steady', SKY_V, STEADY_F); program('dots', SKY_V, DOTS_F);
  } catch (error) { console.warn('The view could not start.', error.message); return; }
  let using;
  const use = (name) => { using = programs[name]; gl.useProgram(using.p); for (const n in using.at) if (n in shared) give(using.at[n], shared[n]); };
  const give = ([l, type], v) => {
      if (type === gl.FLOAT) gl.uniform1f(l, v); else if (type === gl.FLOAT_VEC2) gl.uniform2fv(l, v); else if (type === gl.FLOAT_VEC3) gl.uniform3fv(l, v);
      else if (type === gl.FLOAT_VEC4) gl.uniform4fv(l, v); else if (type === gl.FLOAT_MAT4) gl.uniformMatrix4fv(l, false, v); else gl.uniform1i(l, v);
  };
  const set = (values) => { for (const n in values) if (using.at[n]) give(using.at[n], values[n]); };
  const texture = (unit, format, w, h, layout, type, pixels, filter) => {
    const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, format, w, h, 0, layout, type, pixels);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    return t;
  };
  texture(0, gl.R32F, gw, gh, gl.RED, gl.FLOAT, H, gl.NEAREST);

  texture(4, gl.R32F, ww, wh, gl.RED, gl.FLOAT, WIDE, gl.NEAREST);

  /* ---------- light, by the same rules as the homepage, a few rows at a time ---------- */
  let sun, day, night = 0, clock = 0, row = 0, evening = false, since = 0;
  const position = () => { const gone = (clock - since) * HURRY * (evening ? 1.5 : 1); sun = sunAt(evening ? DUSK + (calm.matches ? 0 : Math.min(EVENING, gone)) * 1000 : DAWN + (calm.matches ? 50 * 60 : Math.min(MORNING, gone)) * 1000); const t = Math.max(0, Math.min(1, (sun.el + 0.1) / 0.17)); day = t * t * (3 - 2 * t); const n = evening ? Math.max(0, Math.min(1, (-sun.el - 0.12) / 0.15)) : 0; night = n * n * (3 - 2 * n); };
  const maps = [{ H, w: gw, h: gh, cell, unit: 1 }, { H: WIDE, w: ww, h: wh, cell: wcell, unit: 5 }].map((m) => ({ ...m, lit: new Uint8Array(m.w * m.h * 4) }));
  const steepest = Math.max(hi, whi) - lo;
  const lightRow = ({ H: h, w, h: tall, cell: size, lit }, j) => {
    const el = Math.max(0.12, sun.el), tan = Math.tan(el) * size * TALL, reach = Math.min(w, steepest * TALL / tan), level = 0.35 + 0.25 * Math.min(1, el / 0.8);
    const beam = [Math.cos(el) * sun.x, Math.sin(el), Math.cos(el) * sun.z];
    for (let i = 0, g = j * w; i < w; i++, g++) {
      let shadow = 0;
      for (let d = 1.5; day > 0 && d < reach && shadow < 1; d += 1 + d * 0.03) {
        const x = Math.round(i + sun.x * d), y = Math.round(j + sun.z * d);
        if (x < 0 || y < 0 || x >= w || y >= tall) break;
        shadow = Math.max(shadow, Math.min(1, (h[y * w + x] - h[g] - tan * d) / size / (0.2 + 0.03 * d)));
      }
      const nx = (h[g - (i > 0)] - h[g + (i < w - 1)]) / 2 / size, nz = (h[g - (j > 0) * w] - h[g + (j < tall - 1) * w]) / 2 / size, len = Math.sqrt(nx * nx + 1 + nz * nz);
      const sunny = Math.max(0, Math.min(1, level + ((nx * beam[0] + beam[1] + nz * beam[2]) / len - beam[1]) * 1.6)) * (1 - 0.8 * shadow);
      const sky = Math.max(0, Math.min(1, ((nx * -0.536 + 0.717 + nz * -0.444) / len - 0.3) * 1.6));
      lit[g * 4] = 255 * Math.min(1, 0.5 * sky * (1 - day) + (0.65 * sunny + 0.4 * sky * (0.35 + 0.65 * sunny)) * day);
      lit[g * 4 + 1] = 255 * Math.max(0, Math.min(1, nx / 4 + 0.5)); lit[g * 4 + 2] = 255 * Math.max(0, Math.min(1, nz / 4 + 0.5));
    }
  };
  const light = (rows) => { for (; rows-- && row < gh + wh; row++) if (row < gh) lightRow(maps[0], row); else lightRow(maps[1], row - gh); };
  position(); light(gh + wh);
  for (const m of maps) texture(m.unit, gl.RGBA8, m.w, m.h, gl.RGBA, gl.UNSIGNED_BYTE, m.lit, gl.LINEAR);

  const show = (m, from, to) => { if (to <= from) return; gl.activeTexture(gl.TEXTURE0 + m.unit); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, from, m.w, to - from, gl.RGBA, gl.UNSIGNED_BYTE, m.lit, from * m.w * 4); };
  let due = gh + wh; // rows still to do; none once the sun stands still
  const follow = () => { // the light follows the sun row by row: all at once is a jolt through the whole picture
    const was = sun.el, from = row; position(); if (sun.el !== was) due = gh + wh; if (due <= 0) return;
    light(2); due -= 2; show(maps[0], from, Math.min(row, gh)); show(maps[1], Math.max(0, from - gh), row - gh); if (row >= gh + wh) row = 0;
  };
  const relight = () => { for (const m of maps) { gl.activeTexture(gl.TEXTURE0 + m.unit); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, m.w, m.h, gl.RGBA, gl.UNSIGNED_BYTE, m.lit); } row = 0; position(); };
  const settle = () => { row = 0; position(); light(gh + wh); relight(); };
  const sleep = () => { evening = !evening; since = clock; settle(); shared.dusk = evening ? 1 : 0; };
  const sit = (minutes) => { since -= minutes * 60 / HURRY / (evening ? 1.5 : 1); settle(); };
  const oClock = () => { const gone = (clock - since) * HURRY * (evening ? 1.5 : 1); return new Date((evening ? DUSK + Math.min(EVENING, gone) * 1000 : DAWN + Math.min(MORNING, gone) * 1000) + 72e5).toISOString().slice(11, 16); };

  /* ---------- shapes ---------- */
  const buffer = (type, values) => { const b = gl.createBuffer(); gl.bindBuffer(type, b); gl.bufferData(type, values, gl.STATIC_DRAW); return b; };
  const sheet = (w, h) => { // a grid of w x h points
    const index = new Uint32Array((w - 1) * (h - 1) * 6), tiles = []; let k = 0;
    for (let v = 0; v < h - 1; v += TILE) for (let u = 0; u < w - 1; u += TILE) { // in tiles, so that those behind you can be left out
      const from = k; for (let j = v; j < Math.min(h - 1, v + TILE); j++) for (let i = u; i < Math.min(w - 1, u + TILE); i++, k += 6) { const a = j * w + i; index.set([a, a + w, a + 1, a + 1, a + w, a + w + 1], k); }
      tiles.push([u + TILE / 2, v + TILE / 2, from, k - from]);
    }
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao); buffer(gl.ELEMENT_ARRAY_BUFFER, index); gl.bindVertexArray(null);
    return { vao, tiles };
  };
  const TILE = 32, NEAR = 129, near = sheet(NEAR, NEAR), all = sheet(gw, gh), around = sheet(ww, wh), empty = gl.createVertexArray();
  const FIRE = [-5.5, 0, 6.5]; FIRE[1] = heightAt(FIRE[0], FIRE[2]);
  const TENT = [1440.3, 0, 343.4]; TENT[1] = heightAt(TENT[0], TENT[2]); // 46.66796, 8.02364, between the two lakes
  const SIGN = [637.8, -18.3], signTurn = 1.344; // 46.67121, 8.01314, on the way down to the lake
  const START = [-14.5, 8.5];
  let colour = {}, things;
  const BOOK = [-413.3 + 0.932 * 3.2 - 0.37 * 0.7, 0, -429.3 + 0.37 * 3.2 + 0.93 * 0.7]; BOOK[1] = heightAt(BOOK[0], BOOK[2]); // on the Faulhorn
  const WING = [-407.6, 0, -430.2]; WING[1] = heightAt(WING[0], WING[2]); // beside the book, the way down
  const marmots = [[230, -7], [380, -55], [-271, -296]].map(([x, z]) => ({ x, z, y: heightAt(x, z), gone: false, sunk: 0 }));
  const kit = () => {
    const out = [], tri = (a, b, c, tint, glow = 0) => [a, b, c].forEach((p, i) => out.push(...p, ...colour[tint], glow[i] ?? glow));
    const quad = (a, b, c, d, tint, glow) => { tri(a, b, c, tint, glow?.length ? [glow[0], glow[1], glow[2]] : glow); tri(a, c, d, tint, glow?.length ? [glow[0], glow[2], glow[3]] : glow); };
    const box = (at, turn, [w, h, l], tint) => { // standing on `at`
      const p = (x, y, z) => [at[0] + x * Math.cos(turn) - z * Math.sin(turn), at[1] + y, at[2] + x * Math.sin(turn) + z * Math.cos(turn)], [x, z] = [w / 2, l / 2];
      quad(p(-x, 0, z), p(x, 0, z), p(x, h, z), p(-x, h, z), tint); quad(p(x, 0, -z), p(-x, 0, -z), p(-x, h, -z), p(x, h, -z), tint);
      quad(p(x, 0, z), p(x, 0, -z), p(x, h, -z), p(x, h, z), tint); quad(p(-x, 0, -z), p(-x, 0, z), p(-x, h, z), p(-x, h, -z), tint); quad(p(-x, h, z), p(x, h, z), p(x, h, -z), p(-x, h, -z), tint);
      return p;
    };
    const limb = (a, b, [w, h], tint) => { // a square beam from a to b
      const d = b.map((v, i) => v - a[i]), l = Math.hypot(...d) || 1, flat = Math.hypot(d[0], d[2]), s = flat > 0.001 ? [-d[2] / flat, 0, d[0] / flat] : [0, 0, 1], u = [(d[1] * s[2] - d[2] * s[1]) / l, (d[2] * s[0] - d[0] * s[2]) / l, (d[0] * s[1] - d[1] * s[0]) / l];
      const c = (e, i, j) => e.map((v, k) => v + s[k] * i * w / 2 + u[k] * j * h / 2), A = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
      A.forEach(([i, j], k) => { const [m, n] = A[(k + 1) % 4]; quad(c(a, i, j), c(a, m, n), c(b, m, n), c(b, i, j), tint, 0.005); });
      for (const e of [a, b]) quad(...A.map(([i, j]) => c(e, i, j)), tint, 0.005);
    };
    return { out, tri, quad, box, limb };
  };
  const attach = (vao, out, usage = gl.STATIC_DRAW) => {
    gl.bindVertexArray(vao.id); gl.bindBuffer(gl.ARRAY_BUFFER, vao.data); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(out), usage); vao.count = out.length / 7;
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 28, 0); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 28, 12);
  };
  const holder = () => ({ id: gl.createVertexArray(), data: gl.createBuffer(), count: 0 });
  things = holder(); const live = holder();
  const marmot = ({ limb }, m) => {
    const t = Math.atan2(me.z - m.z, me.x - m.x), B = 1.6, p = (x, h, z) => [m.x + B * (x * Math.cos(t) - z * Math.sin(t)), m.y + B * (h - 0.62 * m.sunk), m.z + B * (x * Math.sin(t) + z * Math.cos(t))]; // larger than life, or nobody sees it
    limb(p(-0.02, 0, 0), p(0, 0.36, 0), [0.32, 0.304], 'fur'); limb(p(0.075, 0.05, 0), p(0.085, 0.32, 0), [0.208, 0.08], 'hide'); limb(p(-0.03, 0.42, 0), p(0.13, 0.41, 0), [0.224, 0.208], 'fur'); limb(p(0.13, 0.39, 0), p(0.17, 0.385, 0), [0.06, 0.05], 'black');
    limb(p(-0.08, 0.03, 0), p(-0.3, 0.05, 0.05), [0.112, 0.096], 'umber'); for (const s of [-1, 1]) { limb(p(0.06, 0.28, s * 0.07), p(0.15, 0.22, s * 0.04), [0.064, 0.064], 'umber'); limb(p(-0.01, 0.48, s * 0.055), p(-0.01, 0.52, s * 0.06), [0.048, 0.064], 'fur'); }
  };
  const glider = ({ quad, limb }, h) => { // the one above you, its lines, and your boots
    const C = Math.cos(h), S = Math.sin(h), p = (r, u, f) => [me.x + C * r + S * f, me.y + 1.68 + u, me.z + S * r - C * f], cell_ = (i, f) => { const a = i * 0.15; return p(5.6 * Math.sin(a), 5.6 * Math.cos(a) - 0.4, f - i * i * 0.02); };
    for (let i = -6; i < 6; i++) { quad(cell_(i, 2.3), cell_(i + 1, 2.3), cell_(i + 1, -0.1), cell_(i, -0.1), i % 2 ? 'white' : 'rot', 0.005); if (i % 2) for (const f of [2, 0.5]) limb(p(Math.sign(i + 0.5) * 0.44, 0.8, 0.6), cell_(i + 0.5, f), [0.014, 0.014], 'steel'); }
    for (const s of [-1, 1]) { limb(p(s * 0.4, -0.5, 0.6), p(s * 0.44, 0.8, 0.6), [0.014, 0.014], 'navy'); limb(p(s * 0.13, -0.8, 0.1), p(s * 0.15, -0.88, 0.62), [0.14, 0.14], 'navy'); limb(p(s * 0.15, -0.85, 0.6), p(s * 0.15, -1.25, 0.78), [0.11, 0.11], 'navy'); limb(p(s * 0.15, -1.27, 0.7), p(s * 0.17, -1.2, 1), [0.12, 0.13], 'umber'); }
  };
  const build = () => {
    const { out, tri, quad, box, limb } = kit();
    { // the shelter: stone below, wood above, a light on inside
      const floor = Math.max(...[[-3, -2], [3, -2], [-3, 2], [3, 2]].map(([x, z]) => heightAt(x, z))) + 0.05, turn = 0.35;
      box([0, floor - 4, 0], turn, [6.5, 4.15, 4.9], 'rock');
      const p = box([0, floor, 0], turn, [6, 2.3, 4.4], 'wood'), eave = 2.15, ridge = 4;
      for (const s of [-1, 1]) {
        tri(p(3 * s, 2.3, -2.2), p(3 * s, 2.3, 2.2), p(3 * s, ridge - 0.1, 0), 'wood');
        quad(p(-3.5, eave, 2.75 * s), p(3.5, eave, 2.75 * s), p(3.5, ridge, 0), p(-3.5, ridge, 0), 'rock');
        quad(p(-3.5, eave - 0.14, 2.75 * s), p(3.5, eave - 0.14, 2.75 * s), p(3.5, eave, 2.75 * s), p(-3.5, eave, 2.75 * s), 'summit');
      }
      const pane = (x0, x1, y0, y1, glow) => quad(p(x0, y0, 2.23), p(x1, y0, 2.23), p(x1, y1, 2.23), p(x0, y1, 2.23), 'lamp', glow);
      pane(-0.5, 0.5, 0.1, 2, 0.62); pane(-2.3, -1.72, 0.95, 1.65, 0.95); pane(-1.62, -1.04, 0.95, 1.65, 0.95); pane(1.2, 1.78, 0.95, 1.65, 0.95); pane(1.88, 2.46, 0.95, 1.65, 0.95);
      quad(p(-3.03, 0.95, -0.5), p(-3.03, 0.95, 0.5), p(-3.03, 1.6, 0.5), p(-3.03, 1.6, -0.5), 'lamp', 0.9);
      box(p(0, 0, 3), turn, [2.6, 0.06, 1.6], 'wood');
    }
    for (let i = 0; i < 9; i++) { const a = i / 9 * 6.283; box([FIRE[0] + Math.cos(a) * 0.72, heightAt(FIRE[0] + Math.cos(a) * 0.72, FIRE[2] + Math.sin(a) * 0.72) - 0.08, FIRE[2] + Math.sin(a) * 0.72], a * 1.7, [0.3, 0.26, 0.24], 'summit'); }
    for (let i = 0; i < 4; i++) box([FIRE[0], FIRE[1] + 0.02 + i * 0.06, FIRE[2]], i * 0.8, [0.95, 0.1, 0.1], 'wood');
    for (const [x, z, t] of [[-2.1, -1.2, 1.1], [0.6, 2.3, 0.1]]) box([FIRE[0] + x, heightAt(FIRE[0] + x, FIRE[2] + z) - 0.05, FIRE[2] + z], t, [2, 0.42, 0.38], 'wood'); // to sit on
    box([FIRE[0] + 0.3, heightAt(FIRE[0] + 0.6, FIRE[2] + 2.3) + 0.37, FIRE[2] + 2.3], 0.4, [0.1, 0.13, 0.1], 'summit'); // the coffee
    // our tent: a long dome with pointed ends, the fly a little off the ground
    const dome = (x, z, turn, [long, wide, tall], fly, floor, glow) => {
      const base = heightAt(x, z) - 0.03, N = 24, R = 7;
      const p = (a, v, s = 1, y = Math.sin(v * Math.PI / 2) * tall) => {
        const c = Math.cos(a), n = Math.sin(a), k = Math.cos(v * Math.PI / 2) ** 0.75 * s, tip = 1 + 0.28 * Math.abs(c) ** 10 * (1 - v), u = c * long / 2 * k * tip, w = n * wide / 2 * k;
        return [x + u * Math.cos(turn) - w * Math.sin(turn), base + y, z + u * Math.sin(turn) + w * Math.cos(turn)];
      };
      for (const [from, to] of [[0.6, 0.6 + Math.PI], [-0.6, Math.PI - 0.6]]) for (let k = 0; k < 24; k++) { // two poles over the top
        const on = (t, side) => { const u = t * 2, v = u < 1 ? u : 2 - u, q = p(u < 1 ? from : to, v, 1.015); q[1] += 0.012; q[0] += side * 0.022; q[2] += side * 0.022; return q; };
        quad(on(k / 24, -1), on(k / 24, 1), on((k + 1) / 24, 1), on((k + 1) / 24, -1), 'pole');
      }
      for (let k = 0; k < 12; k++) { // the arch of the door, on the long side
        const on = (t, d) => { const u = Math.PI / 2 + Math.cos(t * Math.PI) * (0.62 - d), v = 0.14 + Math.sin(t * Math.PI) * (0.42 - d); return p(u, v, 1.02); };
        quad(on(k / 12, 0), on((k + 1) / 12, 0), on((k + 1) / 12, 0.05), on(k / 12, 0.05), 'pole');
      }
      for (let i = 0; i < N; i++) {
        const a = i / N * TAU, b = (i + 1) / N * TAU;
        quad(p(a, 0, 0.93, 0), p(b, 0, 0.93, 0), p(b, 0.24, 0.95), p(a, 0.24, 0.95), floor, glow * 0.5);
        for (let r = 0; r < R; r++) { const v = 0.17 + r / R * 0.83, w = 0.17 + (r + 1) / R * 0.83, g = (q) => glow && glow * (0.34 + 0.58 * q); quad(p(a, v), p(b, v), p(b, w), p(a, w), fly, [g(v), g(v), g(w), g(w)]); }
      }
    };
    dome(TENT[0], TENT[2], 3.7, [3.5, 2.3, 1.2], 'gold', 'red', 1);
    dome(TENT[0] + 13, TENT[2] + 9, 1.3, [2.4, 1.7, 1.05], 'teal', 'teal', 0); // the neighbours by the water
    for (const [x, z, w, h, t] of [[2.5, 0.7, 0.7, 0.5, 'navy'], [2.9, 1.2, 0.6, 0.35, 'red'], [2.3, 1.4, 0.75, 0.3, 'navy'], [3.2, 0.5, 0.4, 0.5, 'teal']]) box([TENT[0] + x, heightAt(TENT[0] + x, TENT[2] + z) - 0.05, TENT[2] + z], x * 3, [w, h, 0.45], t);
    // red and white posts along the trail
    for (let i = 4; i < path.length - 1; i += 5) {
      const [a, b] = [path[i], path[i + 1]], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, x = a[0] - (b[1] - a[1]) / l * 1.7, z = a[1] + (b[0] - a[0]) / l * 1.7, y = heightAt(x, z) - 0.2;
      box([x, y, z], i, [0.13, 1.1, 0.13], 'wood'); box([x, y + 1.1, z], i, [0.15, 0.13, 0.15], 'white'); box([x, y + 1.23, z], i, [0.15, 0.13, 0.15], 'red'); box([x, y + 1.36, z], i, [0.15, 0.13, 0.15], 'white');
    }
    { // the signpost above the lake, and what somebody left on it
      const base = heightAt(...SIGN) - 0.3;
      box([SIGN[0], base, SIGN[1]], signTurn, [0.115, 2.4, 0.115], 'steel');
      const p = box([SIGN[0], base, SIGN[1]], signTurn, [0.12, 1.5, 0.12], 'white');
      for (const [y, tint] of [[1.74, 'white'], [1.84, 'red'], [1.94, 'white']]) box(p(-0.2, 0.3 + y, 0.08), signTurn, [0.72, 0.1, 0.03], tint);
      // the sticker: rows of runs, one byte each, colour in the top three bits and length in the rest
      const runs = atob('mEKFY6IgX8MCwJnAQcCCZKDAX0HAAMMAwJtBwmOgwF9DxADAnMGgQKBhoiBfQcYAnWKjwCBfQ8UAnMBkQKBfRcQBmcFloUAiRCJaAMQAlsBpoMAgQCBAIUIhW8QAwJXAaaFAIEAgX0MAxACWwGihIF9GwgLAlsFnoEAgQCFBI13CAMBAwJVpoUAjQyJcwADElMBpoUAhRyJUxwDDlWfAgKFAJEYhWMACwAHAlWbAgaFAI0AgRyBYwAHAAcCVwGSBYqBAIEAhQCBfQgPBlsKBwGOhJ19AAkDAoJrAZKFAIEAhQCBfQcABQMBAmcBmoMBAIl9DwAHCmcBnoMAgQCBRIEDCAsJGwAJAwJpnoiBAIksgQcEAwgDAQsFEwALBm2ehQCBAIEogQMADwEDAQSBAwKHAAMFBwAHAAZvAZ6IgQMBGIUDCAsAgwUDCAcEAwAXCnMBnocFAIEAgQSFAAkAhQCFAAMFAwADAAcADwQLBnWigwCRAIEDDIUAgQSDAAUAhwADDRASeZqFAJcAAwCRBIEEEw0fAAkCfYsKgQCRAwALAI0DHBMBGwAFBn4ShJEDBAMEBwEAgwADAQCRBwAXBA0Kfg8CgQCNAwECgIUDAA8BAIUYgQMFAxUSdwGDBgaFAIkDAQSBAwAHBAMAhQCFCIETBIEmdZIChI8AAwEDAA8ABI6DAAsFQnsFhwKBAIsACwEAgwADBAEAhQAhPm8BgwIPAoEAhwwDBQMGgAEAhwApOmmPAgqEhQACiIEQAwCHAAkAhQAVMwJplwIChIcGhwEGgwQDAIUABwCDBQCDABMBIwABBmmehIQCgYKLAQMABIgIgwAHAIEAFSMFBmmehQCAAo0DAIMAAQCFAAaAgACDAACBABsBFwEOaaKDAQAHAoUACwCJAAUAgwEAAwCBAB8BDwADAQptnocAAwKEDwADAIUABQCHAAEEKQ8BDnWekAMBAIcCgIsAEwCBACcBCwESeaqEkwABAIcABwEAgwApDAMBDn4BooMAgQCLBJ8ALQ8AAQ5+AwGegwCVBIUXACaBEwEOfgMBnoMAlwAAiRCBACUPBQ5+AaKDAQCRBI0QgwAhDwABDncJooUAlwEAiRCDACMBCwUObZaFmoMAlwABICkPAQ5pvoMBAJEggQArAQcAAQ5puosAkoMAgRSDAC6BAwABDmcBwoMBAI0DAQCBFDUHAQ5nAcKBAwEAkQCBDIMANwETAmcBuwIDAQKDAI0DAIEMgD0DBQQCCwECVbsCCQKDAIkDAJEAKwEDABEDAAIJAlsBuwIJAoMAgQABAJATABMAgQsABQQGBwZfAb8KhwEAAwCNAAsAhwAMgRgCgAMCcc6HAQSPAAcAhQCBAAUfAAMKKwITAYInAc6HAQCJAAaAjQCBAwCBHwgCJQMCBAcBhicB1oiHAAEAlQCFIAcAAiMAgggFiinaiQCdMAMEAAIPAgiBAggFigUCHeKDBJkjAQsCgAQFAwEGCIMCCAUBiQCCHeKHBQCdGwEDCAQEgwCBAgcAghEAgYiBAwYV3ocBBwKAnRcKgAgDAQMAgQIFBg8AgoGIgoGLAg3egwEAhQADAIEAhSKDAoMACAMBBIECBIMCDQCBioCBmwXagwEAiAsAgQCBHIKHAAwBCIECAwCABgiBAAGFAIGOgeqDAIsADQCBHIUCgAaDAAIBBIUAAQCAAQMCAwCBAAGEhYyCgeKHAIUAFQCBEI0CgAaHAgEEhQAAgQMAgwIBAIMABwCBAYkAgQGVAcaDAQCDBBiBEI0CgAcAAoIBBIUAAIMBAIMAAQCACwCCgAGEiZSCgcKDAQMCgwAbAIEMjQKABwsBBIUDAIMAhASBAAsAgwAHAIqBjQCBhoG6gwaEGoMEgQSRAwAHCwEEhQMAgwCEBIKACoCDAASNAY6BhQCBAbKHAogXDQCBAIkAgoMABwsBBIUEgQCEAwCDAAiHAAMAkZiJAa6DAoWCgBaABwKBAIkLBAcJCJEAhAEAgAsAhAcAgQSFAZKAjoGmhwKBhoASgYgDAoEAgQ8GgwADBQiTAIcBAIAJAIQFAIEDAImRAJGihwKFhoASgAGEBwKBAIEMCwKDAQyPAIcAgQAIiASFAAEAgoGJAwCVAZqEAQCBioMACwKBgBMCgwEPCQMCgQSBBIsAhQCDAAaAiASLCYkAgQCFAI6BhoGJAoMAhYqDAAsCgYQWgwEMAQcFBIMBAIUDAI8ABIwEjQKBiIUAhYKAjYKAgQGGiIWOgA6BiBGCgwULCACBAIADAIUDAIwHAIwEmQKAhQCFhI8BAIaBjQCCgYUEDoGMCYqHEASBAwADAIUAAIwEhQCHAAMApQCFhoCdjQCBAYSFAAqBgAGADZMMCIMABwCFAACJAAMAkwAFAKEAhYidAYiFAYKAjAcCgBmIHIMACIUBgIkAAJQHBAMCgJUAgQGKgJ6BhIUBgQCNAAaDAECADQCBAYEAhwSBAwSHAACBAAkAgQCFBIEACwChhIUBgQCBBIcABoMAPQAOgIEBgQCHAIQIhwEAgQAIhwCFAIUADKEBgIUDAQCDBIUDAAaAPwAPAIMAAwCFAIMACIUAiAcAgwAAhQCIDQCigIsBAIMBgQCHAoMAAoA4FIAHAIEDAIAMiQCHAACEAwCFAIgNALEAhQiEBoMCgwA0DYADAAcAgAMEDIkAhoEAgwADAIUAiA0AkQCxAwAKiDQJhBMAGQCFAI6ABwCFAIsACJcBAKEIAwEACoQ0CYQxAIcAjAkAhQCLAAiRAASjAYcAgoAKhDQJhDMAhAEAhwAIiQCJAAUAgwEAgwALAJ6BgoCDAYhAAYABgDiDAAEAgQAMiQCZAAMEEKEAgwGQPYRNAIAQiAEAkoAjAIsAkwAFjD2AUwATAIcAAQCPACiBAAMAiQARhEBvAIMACIcAQQCDAGB8fER8fER8fER8fEQ=='), inks = ['black', 'white', 'worn', 'rot', 'fcb', 'gilt', 'steel'], W = 82, size = 0.1 / W, spot = (x, y) => p((x - W / 2) * size, 0.3 + 1.64 - y * size, 0.0615);
      for (let k = 0, x = 0, y = 0; k < runs.length; k++) {
        const v = runs.charCodeAt(k), e = x + (v & 31) + 1;
        quad(spot(x, y + 1), spot(e, y + 1), spot(e, y), spot(x, y), inks[v >> 5], -1); x = e; if (x >= W) { x = 0; y++; }
      }
    }
    for (let i = -5; i <= 5; i++) { // a glider, laid out
      const at = (k, f) => { const a = k * 0.8, x = WING[0] - 0.37 * a + 0.93 * (f - k * k * 0.05), z = WING[2] + 0.93 * a + 0.37 * (f - k * k * 0.05); return [x, heightAt(x, z) + (f > 0 ? 0.16 : 0.06), z]; };
      limb(at(i, 0.9), at(i, -0.9), [0.84, 0.05], i % 2 ? 'white' : 'rot');
    }
    for (const m of marmots) box([m.x, m.y - 0.12, m.z], m.x, [0.6, 0.17, 0.5], 'pole'); // earth around the burrow
    { // the summit book, in a tin on a post
      const [x, y, z] = BOOK, t = 1.95, p = (a, h, b) => [x + a * Math.cos(t) - b * Math.sin(t), y + h, z + a * Math.sin(t) + b * Math.cos(t)];
      box([x, y - 0.3, z], t, [0.12, 1.3, 0.12], 'wood'); box([x, y + 1, z], t, [0.5, 0.07, 0.36], 'steel');
      for (const s of [-1, 1]) { quad(p(0, 1.085, -0.15), p(0, 1.085, 0.15), p(s * 0.21, 1.11, 0.15), p(s * 0.21, 1.11, -0.15), 'rot', 0.005); quad(p(0, 1.095, -0.135), p(0, 1.095, 0.135), p(s * 0.19, 1.125, 0.135), p(s * 0.19, 1.125, -0.135), 'white', -1); for (let i = 0; i < 6; i++) { const b = -0.1 + i * 0.038, h = 1.13; quad(p(s * 0.03, h - 0.022, b), p(s * 0.03, h - 0.022, b + 0.008), p(s * (0.13 + 0.03 * ((i * 7) % 3 - 1)), h - 0.006, b + 0.008), p(s * (0.13 + 0.03 * ((i * 7) % 3 - 1)), h - 0.006, b), 'navy', -1); } }
    }
    attach(things, out);
  };
  const line = gl.createVertexArray(); gl.bindVertexArray(line);
  buffer(gl.ARRAY_BUFFER, new Float32Array(path.flatMap(([x, z]) => [x, heightAt(x, z) + 2, z]))); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);

  const ponds = lakes.flatMap(({ level, bed }) => [...bed].flatMap((k) => { // each piece reaches a little under the shore
    const x = (k % gw - 0.9 - SHELTER[0]) * cell, z = (Math.floor(k / gw) - 0.9 - SHELTER[1]) * cell, e = x + cell * 1.8, s = z + cell * 1.8;
    return [x, level, z, x, level, s, e, level, z, e, level, z, x, level, s, e, level, s];
  }));
  const pond = gl.createVertexArray(); gl.bindVertexArray(pond); buffer(gl.ARRAY_BUFFER, new Float32Array(ponds)); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);

  /* ---------- the picture ---------- */
  const shared = { veil: 0, dusk: 0, night: 0, torch: 0, rings: new Array(48).fill(0), heights: 0, ground: 1, picture: 2, depth: 3, peaks: 4, peakGround: 5 }, target = gl.createFramebuffer(), steady = [gl.createFramebuffer(), gl.createFramebuffer()];
  let W, Hh, coarse = 1, extra = 0, ratio = 0, slow = 0, heavy = 0, given = false, textures = [], view_ = 1.05, fresh = true;
  const colours = () => {
    const cs = getComputedStyle(document.documentElement);
    for (const n of ['paper', 'sheet', 'ink', 'faint', 'red', 'lamp', 'lake', 'forest', 'meadow', 'rock', 'summit']) { const v = parseInt(cs.getPropertyValue('--' + n).trim().slice(1), 16); colour[n] = [v >> 16, v >> 8 & 255, v & 255].map((c) => c / 255); }
    colour.wood = colour.rock.map((c, i) => c * [1.02, 0.86, 0.68][i]);
    colour.gold = colour.rock.map((c, i) => c * 0.5 + colour.lamp[i] * 0.5); colour.teal = [0.2, 0.55, 0.55]; colour.navy = [0.2, 0.24, 0.45]; colour.hide = [0.8, 0.71, 0.58]; colour.umber = [0.66, 0.52, 0.4]; colour.fur = [0.78, 0.6, 0.38]; colour.steel = [0.42, 0.44, 0.46]; colour.black = [0.055, 0.055, 0.07]; colour.worn = [0.78, 0.8, 0.78]; colour.fcb = [0.03, 0.32, 0.6]; colour.rot = [0.83, 0.15, 0.22]; colour.gilt = [0.89, 0.8, 0.36]; colour.pole = [0.25, 0.19, 0.14]; colour.white = [0.95, 0.94, 0.9];
    Object.assign(shared, colour, { dark: dark.matches ? 1 : 0 }); fresh = true; build(); drawRelief();
  };
  const measure = () => {
    // a dot is a whole number of screen pixels: stretched unevenly (at 125 or 150 %), the pattern shimmers with every move
    const area = view.clientWidth * view.clientHeight; if (ratio !== devicePixelRatio || area < heavy * 0.7) { extra = slow = 0; given = false; } // zoomed or smaller: try fine dots again
    ratio = devicePixelRatio; coarse = (Math.max(1, Math.round(ratio)) + extra) / ratio;
    W = canvas.width = Math.ceil(view.clientWidth / coarse); Hh = canvas.height = Math.ceil(view.clientHeight / coarse);
    canvas.style.width = `${W * coarse}px`; canvas.style.height = `${Hh * coarse}px`;
    for (const t of textures) gl.deleteTexture(t);
    textures = [texture(2, gl.RGBA8, W, Hh, gl.RGBA, gl.UNSIGNED_BYTE, null, gl.NEAREST), texture(3, gl.DEPTH_COMPONENT24, W, Hh, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null, gl.NEAREST), ...[6, 7].map((unit) => texture(unit, gl.RGBA8, W, Hh, gl.RGBA, gl.UNSIGNED_BYTE, null, gl.LINEAR))]; fresh = true;
    steady.forEach((f, i) => { gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, textures[2 + i], 0); });
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, textures[0], 0); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, textures[1], 0);
    view_ = W > Hh ? 1.02 : 1.2; // how much you see, up and down
    drawRelief(); shared.window = [W, Hh]; shared.below = view.querySelector('.below').offsetHeight / coarse + 30;
  };

  /* ---------- you ---------- */
  const me = { x: START[0], z: START[1], y: 0, vx: 0, vz: 0, yaw: 1.5, pitch: 0, roll: 0, stride: 0, bob: 0 };
  me.y = heightAt(me.x, me.z);
  const keys = new Set(), stick = { id: null, x: 0, y: 0, dx: 0, dy: 0 }, look = { id: null, x: 0, y: 0, moved: 0 };
  const facing = (yaw = me.yaw, pitch = me.pitch) => [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
  const turnBy = (dx, dy) => { me.yaw += dx; me.pitch = Math.max(-1.3, Math.min(1.3, me.pitch - dy)); };

  const flights = [...FLIGHTS].sort(() => Math.random() - 0.5).slice(0, 9), carrier = Math.floor(Math.random() * 2);
  const planes = flights.map((flight, i) => ({
    flight, carries: i === carrier, way: Math.random() < 0.5 ? 1 : -1, speed: 0.004 + Math.random() * 0.004, long: 0.2 + Math.random() * 0.2,
    az: i < 2 ? 1.5 + (i ? 0.3 : -0.16) : 1.5 + 0.9 + (i - 2) / 7 * 4.7, el: i < 2 ? 0.27 + i * 0.05 : 0.24 + (i * 0.618 % 1) * 0.34,
  }));
  let chosen = null, page = null, warm = 0, told = null, walked = 0, greeted = false, home = false, basel = false;
  let saidAt = 0;
  const say = (text) => { saidAt = performance.now(); if (told !== text) status.textContent = told = text; };
  const address = () => {
    let at = location.pathname;
    try { at = decodeURIComponent(at); } catch { /* show it as it came */ }
    return /^\/404(\.html)?$/.test(at) ? 'your page' : at.length > 40 ? at.slice(0, 39) + '…' : at;
  };
  const spot = (ray, slack) => {
    const best = planes.map((p) => [p, Math.acos(Math.min(1, facing(p.az, p.el).reduce((n, v, i) => n + v * ray[i], 0)))]).sort((a, b) => a[1] - b[1])[0];
    if (best[1] > slack) return false;
    const plane = chosen = best[0], [type, to, note] = plane.flight;
    const side = ['north', 'north east', 'east', 'south east', 'south', 'south west', 'west', 'north west'][Math.round(((plane.az / 6.2832 % 1 + 1) % 1) * 8) % 8];
    if (plane.carries && !page) {
      // comes down on the trail, or near you if that is far away
      const i = path.reduce((n, p, k) => Math.abs(Math.hypot(p[0] - me.x, p[1] - me.z) - 70) < Math.abs(Math.hypot(path[n][0] - me.x, path[n][1] - me.z) - 70) ? k : n, 0);
      const d = Math.hypot(path[i][0] - me.x, path[i][1] - me.z), [x, z] = d < 160 ? path[i] : [me.x + Math.sin(plane.az) * 60, me.z - Math.cos(plane.az) * 60];
      page = { x, z, y: heightAt(x, z), age: 0, state: 'falling' };
      say(`${type} to ${to}, in the ${side}. Something just fell out of it. Go and have a look.`);
    } else say(`${type} to ${to}, in the ${side}. ${note}`);
    return true;
  };

  /* ---------- the walk as a cut through the mountain: click it to be there ---------- */
  const relief = view.querySelector('.relief'), profile = relief.querySelector('canvas'), dotAt = relief.querySelector('.you'), label = relief.querySelector('.place');
  const along = [0]; for (let i = 1; i < path.length; i++) along.push(along[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
  const far = along.at(-1), ups = path.map(([x, z]) => heightAt(x, z) / TALL + lo), summit = ups.indexOf(Math.max(...ups));
  const closest = (x, z) => path.reduce((b, p, i) => { const d = Math.hypot(p[0] - x, p[1] - z); return d < b[0] ? [d, i] : b; }, [1e9, 0])[1];
  const PLACES = [
    { name: 'Schynige Platte', i: 0, stand: [...path[0], 2.5] }, { name: 'Faulhorn', i: summit, stand: [(300 - SHELTER[0]) * cell, (76 - SHELTER[1]) * cell, 1.95] }, // the top, not the path below it
    { name: 'First', i: path.length - 1, stand: [...path.at(-1), 3.2] },
    { name: 'the shelter', i: closest(0, 0), stand: [...START, 1.5] },
    { name: 'the camp', i: closest(TENT[0], TENT[2]), stand: [TENT[0] - 6.5 * Math.sin(2.35), TENT[2] + 6.5 * Math.cos(2.35), 2.35] },
  ];
  const signAt = closest(...SIGN), bySign = [SIGN[0] - 1.9 * Math.sin(signTurn) + 0.25, SIGN[1] + 1.9 * Math.cos(signTurn) + 0.35, signTurn + 0.1]; // not named on purpose
  let jump = null, aimAt = null;
  const indexAt = (f) => { const d = Math.max(0, Math.min(1, f)) * far, i = along.findIndex((a) => a >= d); return i < 0 ? path.length - 1 : i; };
  const placeAt = (f) => { const p = PLACES.map((q) => [Math.abs(along[q.i] / far - f), q]).sort((a, b) => a[0] - b[0])[0]; return p[0] < 0.022 ? p[1] : null; };
  const nameAt = (f) => placeAt(f)?.name ?? `${(f * far / 1000).toFixed(1)} km, ${Math.round(ups[indexAt(f)])} m`;
  function drawRelief() {
    const w = profile.clientWidth, h = profile.clientHeight, cs = getComputedStyle(view), tint = altitudeTint(cs);
    if (!w) return;
    profile.width = w; profile.height = h; // one dot per CSS pixel, as in the view
    const c = profile.getContext('2d'), low = Math.min(...ups), high = ups[summit], top = 14, foot = h - 9;
    const rowAt = (x) => { const d = x / (w - 1) * far, i = Math.max(1, indexAt(x / (w - 1))), t = (d - along[i - 1]) / (along[i] - along[i - 1] || 1), v = ups[i - 1] + (ups[i] - ups[i - 1]) * t; return foot - (v - low) / (high - low) * (foot - top); };
    for (let x = 0; x < w; x++) {
      const edge = rowAt(x);
      for (let y = Math.ceil(edge); y < h; y++) {
        if (0.75 * (1 - 0.7 * (y - edge) / h) < BAYER[(y & 7) * 8 + (x & 7)]) continue;
        const [R, G, B] = tint(low + (foot - y) / (foot - top) * (high - low)); c.fillStyle = `rgb(${R | 0} ${G | 0} ${B | 0})`; c.fillRect(x, y, 1, 1);
      }
      c.fillStyle = cs.getPropertyValue('--red'); c.fillRect(x, Math.round(edge) - 1, 1, 2);
    }
    const xy = (i) => { const x = Math.round(along[i] / far * (w - 1)); return [x, Math.round(rowAt(x))]; };
    hut(c, ...xy(PLACES[3].i), cs);
    const [tx, ty] = xy(PLACES[4].i); // the tent
    ['..###..', '.#####.', '#######'].forEach((row, r) => [...row].forEach((ch, k) => { if (ch === '#') { c.fillStyle = r === 2 ? cs.getPropertyValue('--red') : cs.getPropertyValue('--lamp'); c.fillRect(tx - 3 + k, ty - 4 + r, 1, 1); } }));
    relief.rows = Array.from({ length: w }, (_, x) => rowAt(x));
  }
  const point = (f) => { aimAt = f; relief.setAttribute('aria-valuenow', Math.round(f * 100)); relief.setAttribute('aria-valuetext', nameAt(f)); label.textContent = nameAt(f); label.style.left = `${Math.max(16, Math.min(84, f * 100))}%`; };
  const unpoint = () => { aimAt = null; label.textContent = ''; };
  const goTo = (f) => {
    const place = placeAt(f), i = place ? place.i : indexAt(f), a = path[Math.min(i, path.length - 2)], b = path[Math.min(i + 1, path.length - 1)];
    const back = i > path.length - 8, yaw = Math.atan2(b[0] - a[0], a[1] - b[1]) + (back ? Math.PI : 0);
    jump = { t: 0, to: place?.stand ?? (Math.abs(along[i] - along[signAt]) < 60 ? bySign : [...path[i], yaw]) }; wake();
  };
  const share = (e) => { const r = profile.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); };
  relief.addEventListener('pointermove', (e) => point(share(e)));
  relief.addEventListener('pointerdown', (e) => { if (e.button) return; relief.setPointerCapture(e.pointerId); point(share(e)); });
  relief.addEventListener('pointerup', (e) => { goTo(share(e)); if (e.pointerType === 'touch') setTimeout(unpoint, 1200); });
  relief.addEventListener('pointerleave', unpoint); relief.addEventListener('blur', unpoint);
  relief.addEventListener('keydown', (e) => {
    const step = { ArrowLeft: -0.01, ArrowRight: 0.01, ArrowDown: -0.05, ArrowUp: 0.05 }[e.key], from = aimAt ?? along[closest(me.x, me.z)] / far;
    if (step) point(Math.max(0, Math.min(1, from + step))); else if (e.key === 'Home' || e.key === 'End') point(e.key === 'End' ? 1 : 0); else if (e.key === 'Enter' || e.key === ' ') goTo(from); else return;
    e.preventDefault(); e.stopPropagation();
  });

  /* ---------- sound, off until asked for ---------- */
  const speaker = view.querySelector('.sound');
  let audio = null, sounds = null;
  const puff = (when, length, tone, loud, kind = 'bandpass') => { // a short breath of noise
    if (!audio || audio.state !== 'running') return;
    const s = audio.createBufferSource(), f = audio.createBiquadFilter(), g = audio.createGain(), t = audio.currentTime + when;
    s.buffer = sounds.noise; f.type = kind; f.frequency.value = tone; g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(loud, t + Math.min(0.4, length * 0.2)); g.gain.exponentialRampToValueAtTime(0.0001, t + length);
    s.connect(f).connect(g).connect(audio.destination); s.start(t, Math.random() * 2, length + 0.1);
  };
  const noises = async () => {
    if (!audio) {
      audio = new AudioContext(); const noise = audio.createBuffer(1, audio.sampleRate * 4, audio.sampleRate), d = noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      const loop_ = (tone) => { const s = audio.createBufferSource(), f = audio.createBiquadFilter(), g = audio.createGain(); s.buffer = noise; s.loop = true; f.type = 'lowpass'; f.frequency.value = tone; g.gain.value = 0; s.connect(f).connect(g).connect(audio.destination); s.start(); return g.gain; };
      sounds = { noise, wind: loop_(320), hearth: loop_(900) }; audio.resume();
    } else if (audio.state === 'running') await audio.suspend(); else await audio.resume();
    const on = audio.state !== 'suspended'; speaker.textContent = on ? 'sound on' : 'sound off'; speaker.setAttribute('aria-pressed', on);
  };
  speaker.addEventListener('click', noises);

  /* ---------- things to find. Nothing on the page mentions them ---------- */
  const heard = (x, z) => { // how loud something over there is, and on which side
    const dx = x - me.x, dz = z - me.z, d = Math.hypot(dx, dz) || 1; return { d, side: Math.max(-0.8, Math.min(0.8, (dx * Math.cos(me.yaw) + dz * Math.sin(me.yaw)) / d)) };
  };
  const tone = (from, to, length, loud, side = 0, type = 'sine', cut = 6000, when = 0) => {
    if (!audio || audio.state !== 'running' || loud < 0.001) return;
    const o = audio.createOscillator(), f = audio.createBiquadFilter(), g = audio.createGain(), p = audio.createStereoPanner(), t = audio.currentTime + when;
    o.type = type; o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + length); f.type = 'lowpass'; f.frequency.value = cut; p.pan.value = side;
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(loud, t + Math.min(0.12, length * 0.06)); g.gain.exponentialRampToValueAtTime(0.0001, t + length);
    o.connect(f).connect(g).connect(p).connect(audio.destination); o.start(t); o.stop(t + length + 0.05);
  };
  const lampBox = view.querySelector('.lamp'), lampButton = lampBox.querySelector('button');
  const lampSwitch = (on = !shared.torch) => { shared.torch = on ? 1 : 0; lampButton.textContent = on ? 'headlamp on' : 'headlamp off'; lampButton.setAttribute('aria-pressed', !!on); puff(0, 0.03, 3500, 0.1, 'highpass'); wake(); };
  lampButton.addEventListener('click', () => lampSwitch());
  const NUMBERS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven'];
  const PAGES = [
    'The summit book. Page one is a drawing of the view. It is mostly fog.',
    '"Came for the sunrise. Set the alarm for the wrong day."',
    '"The wind took my hat. If it lands near you, it suits you."',
    '"Third time up here. First time I have seen anything."',
    () => `The last entry has today's date: "Was looking for ${address()}. Found this instead."`,
  ];
  let meteor = null, nextStar = 4, stone = null, ringAt = 0, leaf = 0, near_ = null, hint = '', waiting = false, brief = '';
  const HINTS = { wing: () => 'fly down to the camp.', fire: () => 'sit down for a while.', tent: () => evening ? 'sleep until morning.' : 'lie down for a bit.', book: () => 'open the tin.', water: () => 'skip a stone.' };
  const within = (ray = facing()) => { // what you are standing at and looking at
    const at = (x, y, z, reach, wide) => { const d = [x - me.x, y - me.y - 1.68, z - me.z]; return Math.hypot(d[0], d[2]) < reach && (d[0] * ray[0] + d[1] * ray[1] + d[2] * ray[2]) / Math.hypot(...d) > Math.cos(wide); };
    if (jump || flight) return null;
    if (at(TENT[0], TENT[1] + 0.6, TENT[2], 4.6, 0.5)) return 'tent';
    if (at(BOOK[0], BOOK[1] + 1.1, BOOK[2], 2.4, 0.6)) return 'book';
    if (at(WING[0], WING[1] + 0.3, WING[2], 4.6, 0.6)) return 'wing';
    if (at(FIRE[0], FIRE[1] + 0.4, FIRE[2], 3.4, 0.5) && page?.state !== 'held') return 'fire';
    const l = Math.hypot(ray[0], ray[2]) || 1; return ray[1] < 0.15 && [2, 4, 6, 8].some((d) => wet(me.x + ray[0] / l * d, me.z + ray[2] / l * d)) ? 'water' : null;
  };
  const act = (ray) => {
    const what = within(ray);
    if (what === 'tent') home = true, jump = { t: 0, slow: 2.2, to: PLACES[4].stand, then: () => { sleep(); say(brief = evening ? 'You slept through the whole day. It\'s 21:32.' : 'Morning. The fire up at the shelter is still going.'); } };
    if (what === 'wing') {
      if (calm.matches) jump = { t: 0, to: PLACES[4].stand, then: () => say(brief = 'Down, and your knees never noticed.') };
      else { flight = { s: 0, v: 2, age: 0, h: null, face: 2.2, from: me.y, told: false }; puff(0, 1.2, 700, 0.12); say(brief = 'The glider knows the way. Just look around.'); }
    }
    if (what === 'fire') jump = { t: 0, slow: 1.4, to: [me.x, me.z, me.yaw], then: () => { const before = oClock(); sit(35); say(brief = before === oClock() ? (evening ? 'It does not get any darker than this.' : 'You could sit here all morning.') : `It's ${oClock()} now.`); } };
    if (what === 'book') { const p = PAGES[leaf++ % PAGES.length]; say(typeof p === 'function' ? p() : p); puff(0, 0.25, 3000, 0.05, 'highpass'); }
    if (what === 'water' && !stone) {
      const pace = 11 + Math.random() * 3, flat = Math.max(0, 1 - Math.abs(me.pitch + 0.08) * 2.2);
      stone = { x: me.x + Math.sin(me.yaw) * 0.6, y: me.y + 1.2, z: me.z - Math.cos(me.yaw) * 0.6, vx: Math.sin(me.yaw) * pace, vy: 1 + Math.sin(me.pitch) * 5, vz: -Math.cos(me.yaw) * pace, spin: 0, hops: 0, most: 1 + Math.floor(flat * (1 + Math.random() * 8)) };
      puff(0, 0.2, 1200, 0.05);
    }
    if (what === 'book') hint = told; // gone once you turn away
    if (what) wake();
    return !!what;
  };
  const splash = (x, z, strength) => { if (!calm.matches) shared.rings.splice(ringAt++ % 12 * 4, 4, x, z, time, strength); };
  const roam = (dt) => {
    if (stone) {
      const s = stone; s.vy -= 9.8 * dt; s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt; s.spin += dt * 18;
      const lake = lakes.find((l) => l.near.has(Math.round(s.z / cell + SHELTER[1]) * gw + Math.round(s.x / cell + SHELTER[0]))), { d, side } = heard(s.x, s.z), loud = 1 / (1 + d / 14);
      if (s.y < heightAt(s.x, s.z) && !(lake && heightAt(s.x, s.z) < lake.level)) { stone = null; puff(0, 0.1, 300, 0.1 * loud); say(hint = s.hops ? `${NUMBERS[s.hops]}, and then the shore.` : 'That one stayed on land.'); }
      else if (lake && s.y < lake.level) {
        s.y = lake.level; const sinks = s.hops >= s.most; splash(s.x, s.z, sinks ? 1 : 0.8); tone(sinks ? 420 : 900 + s.hops * 60, sinks ? 160 : 1300 + s.hops * 60, sinks ? 0.22 : 0.09, 0.2 * loud, side); puff(0, 0.12, 1800, 0.12 * loud);
        if (sinks) { stone = null; say(hint = s.hops < 2 ? 'Plop.' : `${NUMBERS[s.hops]} skips.`); } else { s.hops++; s.vx *= 0.8; s.vz *= 0.8; s.vy = 2.5 * 0.88 ** s.hops; }
      }
    }
    for (const m of marmots) {
      const { d, side } = heard(m.x, m.z);
      if (!m.gone && d < 8) { m.gone = true; if (!evening) for (const w of [0, 0.32]) tone(3100, 2500, 0.2, 0.09, side, 'sine', 8000, w); } else if (m.gone && d > 34) m.gone = false;
      m.sunk = Math.max(0, Math.min(1, m.sunk + (m.gone ? dt * 3.5 : -dt * 0.8)));
    }
    if (night > 0.45 && lampBox.hidden) { lampBox.hidden = false; say(brief = touch ? 'It is dark now. There is a headlamp in the line below.' : 'It is dark now. F for the headlamp.'); } else if (night < 0.1 && !lampBox.hidden) { lampSwitch(false); lampBox.hidden = true; }
    if (night > 0.6 && !calm.matches) { if (!meteor && (nextStar -= dt) < 0) { meteor = { az: me.yaw + (Math.random() - 0.5) * 1.3, el: 0.38 + Math.random() * 0.3, way: Math.random() < 0.5 ? 1 : -1, steep: 0.25 + Math.random() * 0.5, t: 0 }; nextStar = 7 + Math.random() * 16; } if (meteor && (meteor.t += dt / 0.8) > 1) meteor = null; } else meteor = null;
    if (brief && performance.now() - saidAt > 9000) { if (told === brief) say(''); brief = ''; }
    const what = within(); waiting = false;
    if (!what) { if (hint && told === hint) say(''); near_ = null; hint = ''; }
    else if (what !== near_ && !stone && performance.now() - saidAt > 3500) { near_ = what; say(hint = `${touch ? 'Tap' : 'Press E'} to ${HINTS[what]()}`); }
    else waiting = what !== near_;
  };

  /* ---------- controls ---------- */
  const MOVES = { KeyW: 'f', ArrowUp: 'f', KeyS: 'b', ArrowDown: 'b', KeyA: 'l', KeyD: 'r', ArrowLeft: 'tl', ArrowRight: 'tr', ShiftLeft: 'run', ShiftRight: 'run' };
  addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (MOVES[e.code]) { keys.add(MOVES[e.code]); if (e.code.startsWith('Arrow')) e.preventDefault(); wake(); }
    if (e.code === 'KeyM' && !e.repeat) noises();
    if (e.code === 'KeyE' && !e.repeat) { if (flight && !jump) jump = { t: 0, to: PLACES[4].stand }; else act(facing()); }
    if (e.code === 'KeyF' && !e.repeat && !lampBox.hidden) lampSwitch();
    if (e.code === 'Enter' && e.target === document.body) spot(facing(), 0.3);
  });
  addEventListener('keyup', (e) => keys.delete(MOVES[e.code]));
  addEventListener('blur', () => keys.clear());
  const locked = () => document.pointerLockElement === canvas;
  const rayAt = (x, y) => { const r = view.getBoundingClientRect(), t = Math.tan(view_ / 2), a = (x - r.left) / r.width * 2 - 1, b = 1 - (y - r.top) / r.height * 2, { ahead, right, above } = frameOf(); const v = ahead.map((c, i) => c + right[i] * a * t * W / Hh + above[i] * b * t), l = Math.hypot(...v); return v.map((c) => c / l); };
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    if (locked()) { spot(facing(), 0.12) || act(facing()); return; }
    if (e.pointerType === 'touch' && e.clientX < view.clientWidth * 0.45 && e.clientY > view.clientHeight * 0.4 && stick.id === null) Object.assign(stick, { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0, moved: 0 });
    else if (look.id === null) Object.assign(look, { id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0 });
    canvas.setPointerCapture(e.pointerId); wake();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (locked()) { turnBy(e.movementX * 0.0021, e.movementY * 0.0021); return; }
    if (e.pointerId === stick.id) { const dx = (e.clientX - stick.x) / 46, dy = (e.clientY - stick.y) / 46, l = Math.max(1, Math.hypot(dx, dy)); stick.dx = dx / l; stick.dy = dy / l; stick.moved += 1; }
    if (e.pointerId === look.id) { const dx = e.clientX - look.x, dy = e.clientY - look.y; look.moved += Math.abs(dx) + Math.abs(dy); turnBy(-dx * 0.0042, -dy * 0.0042); look.x = e.clientX; look.y = e.clientY; }
  });
  const lift = (e) => {
    const tap = e.type === 'pointerup' && ((e.pointerId === look.id && look.moved < 6) || (e.pointerId === stick.id && stick.moved < 2));
    if (e.pointerId === stick.id) Object.assign(stick, { id: null, dx: 0, dy: 0 });
    if (e.pointerId === look.id) look.id = null;
    if (!tap) return;
    const ray = rayAt(e.clientX, e.clientY), hit = spot(ray, e.pointerType === 'touch' ? 0.11 : 0.05); if (!hit) act(ray);
    if (!hit && e.pointerType !== 'touch') Promise.resolve(canvas.requestPointerLock?.()).catch(() => {}); // dragging still works without it
  };
  canvas.addEventListener('pointerup', lift); canvas.addEventListener('pointercancel', lift);
  document.addEventListener('pointerlockchange', () => view.classList.toggle('inside', locked()));

  /* ---------- the way down: from the Faulhorn over the shelter and the lake to the camp ---------- */
  let flight = null;
  const airway = (() => { // a point every four metres
    const w = [[-405, -426], [-250, -370], [-20, -150], [300, -30], [640, -75], [900, 0], [1130, 40], [1310, 190], PLACES[4].stand.slice(0, 2)], out = [w[0]];
    for (let i = 0; i < w.length - 1; i++) for (let k = 1; k <= 300; k++) {
      const t = k / 300, [a, b, c, d] = [-1, 0, 1, 2].map((o) => w[Math.max(0, Math.min(w.length - 1, i + o))]), q = [0, 1].map((n) => b[n] + t * (c[n] - a[n] + t * (2 * a[n] - 5 * b[n] + 4 * c[n] - d[n] + t * (3 * (b[n] - c[n]) + d[n] - a[n]))) / 2);
      if (Math.hypot(q[0] - out.at(-1)[0], q[1] - out.at(-1)[1]) >= 4) out.push(q);
    }
    return out;
  })();
  const turnTo = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
  const glide = (dt) => {
    const f = flight, long = (airway.length - 2) * 4; f.age += dt; f.v += ((f.s > long - 170 ? 9 : 31) - f.v) * (1 - Math.exp(-dt * 0.55)); f.s += f.v * dt;
    if (f.s >= long) { flight = null; me.roll = 0; me.vx = me.vz = 0; puff(0, 0.3, 500, 0.12); say(brief = 'Down, and your knees never noticed.'); return true; }
    const k = Math.floor(f.s / 4), t = f.s / 4 - k, [a, b, c] = [airway[k], airway[k + 1], airway[Math.min(airway.length - 1, k + 6)]];
    me.x = a[0] + (b[0] - a[0]) * t; me.z = a[1] + (b[1] - a[1]) * t;
    const h = Math.atan2(c[0] - me.x, me.z - c[1]), turned = f.h === null ? 0 : turnTo(f.h, h) * (1 - Math.exp(-dt * 2)); f.h = f.h === null ? h : f.h + turned; me.yaw += turned;
    if (f.face > 0) { me.yaw += turnTo(me.yaw, f.h) * Math.min(1, dt / f.face); f.face -= dt; } // look where you are going, at first
    me.roll += (Math.max(-0.17, Math.min(0.17, turned / (dt || 1) * 1.6)) + 0.012 * Math.sin(f.age * 0.9) - me.roll) * (1 - Math.exp(-dt * 1.4));
    const ground = heightAt(me.x, me.z), left = long - f.s, want = Math.max(f.from + (heightAt(...airway.at(-1)) - f.from) * f.s / long, ground + 16 * Math.min(1, f.s / 90) * Math.min(1, left / 220));
    me.y = Math.max(ground, me.y + (want - me.y) * (1 - Math.exp(-dt * (left < 60 ? 3 : 0.9)))); me.bob = 0;
    if (f.age > 14 && !f.told && !touch) { f.told = true; say(brief = 'Press E if you would rather be down already.'); }
    return true;
  };

  const move = (dt) => {
    if (flight) { turnBy((keys.has('tr') - keys.has('tl')) * dt * 1.5, 0); return glide(dt); }
    turnBy((keys.has('tr') - keys.has('tl')) * dt * 1.5, 0);
    let f = keys.has('f') - keys.has('b') - stick.dy, s = keys.has('r') - keys.has('l') + stick.dx; const l = Math.max(1, Math.hypot(f, s)); f /= l; s /= l;
    const dir = [Math.sin(me.yaw) * f + Math.cos(me.yaw) * s, -Math.cos(me.yaw) * f + Math.sin(me.yaw) * s];
    const climb = (heightAt(me.x + dir[0] * 1.5, me.z + dir[1] * 1.5) - heightAt(me.x, me.z)) / 1.5;
    const pace = (keys.has('run') || Math.hypot(stick.dx, stick.dy) > 0.98 ? 7.5 : 3.6) * Math.exp(-1.1 * Math.max(0, climb)) * (climb > 1.5 ? 0.15 : 1), ease = 1 - Math.exp(-dt * 7);
    me.vx += (dir[0] * pace - me.vx) * ease; me.vz += (dir[1] * pace - me.vz) * ease;
    let x = me.x + me.vx * dt, z = me.z + me.vz * dt;
    const c = Math.cos(0.35), n = Math.sin(0.35), a = x * c + z * n, b = -x * n + z * c; // not through the walls
    if ((Math.abs(a) < 3.5 && Math.abs(b) < 2.7) || Math.hypot(x - TENT[0], z - TENT[2]) < 2 || Math.hypot(x - SIGN[0], z - SIGN[1]) < 0.55 || Math.hypot(x - BOOK[0], z - BOOK[2]) < 0.6 || (wet(x, z) && !wet(me.x, me.z))) { x = me.x; z = me.z; me.vx = me.vz = 0; }
    const fx = x - FIRE[0], fz = z - FIRE[2], fd = Math.hypot(fx, fz); if (fd < 1.9) { x = FIRE[0] + fx / (fd || 1) * 1.9; z = FIRE[2] + fz / (fd || 1) * 1.9; }
    me.x = Math.max((10 - SHELTER[0]) * cell, Math.min((gw - 11 - SHELTER[0]) * cell, x)); me.z = Math.max((10 - SHELTER[1]) * cell, Math.min((gh - 11 - SHELTER[1]) * cell, z));
    const speed = Math.hypot(me.vx, me.vz), before = Math.floor(me.stride);
    me.stride += speed * dt / (speed > 5 ? 1.25 : 0.85); me.bob += (Math.min(1, speed / 3) - me.bob) * ease;
    if (speed > 0.4 && Math.floor(me.stride) !== before) puff(0, 0.16, 500 + Math.random() * 500, 0.05);
    me.y += (heightAt(me.x, me.z) - me.y) * (1 - Math.exp(-dt * 14));
    walked += speed * dt; if (walked > 14 && !greeted) { greeted = true; if (!chosen) say(''); } // you know how it works by now
    return speed > 0.02;
  };
  const travel = (dt) => { // the picture dissolves, and comes back somewhere else
    if (!jump) return;
    const before = jump.t; jump.t += calm.matches ? 1 : dt / (jump.slow ?? 0.7);
    if (before < 1 && jump.t >= 1) { [me.x, me.z, me.yaw] = jump.to; me.pitch = 0; me.vx = me.vz = me.roll = 0; flight = null; me.y = heightAt(me.x, me.z); fresh = true; if (!chosen && !page) { greeted = true; say(''); } jump.then?.(); }
    shared.veil = jump.t < 1 ? jump.t : Math.max(0, 2 - jump.t);
    if (jump.t >= 2) jump = null;
  };
  const events = (dt) => {
    warm = Math.max(0, warm - dt / 14);
    const hearth = Math.hypot(me.x - FIRE[0], me.z - FIRE[2]);
    if (page?.state === 'falling') { page.age += dt; if (page.age > (calm.matches ? 0 : 9)) page.state = 'lying'; }
    if (page?.state === 'lying' && Math.hypot(me.x - page.x, me.z - page.z) < 2.6) { page.state = 'held'; say(`Found it: ${address()}. It's blank. It would still keep the fire going.`); }
    if (page?.state === 'held' && hearth < 2.8) { page.state = 'burnt'; warm = 1; puff(0, 1.6, 1400, 0.1); say('That helped. The coffee is still warm, too.'); }
    if (!basel && Math.hypot(me.x - SIGN[0], me.z - SIGN[1]) < 1.3 && (me.x - SIGN[0]) * -Math.sin(signTurn) + (me.z - SIGN[1]) * Math.cos(signTurn) > 0.3) { basel = true; say('Basel was here first.'); }
    if (!home && Math.hypot(me.x - TENT[0], me.z - TENT[2]) < 9) { home = true; say('Camp. The others are still asleep.'); }
    if (sounds && audio.state === 'running') { sounds.wind.setTargetAtTime((flight ? 0.11 : 0.035) + 0.02 * Math.sin(time * 0.23) + 0.01 * Math.sin(time * 0.71), audio.currentTime, 0.5); sounds.hearth.setTargetAtTime(0.05 / (1 + (hearth / 4) ** 2), audio.currentTime, 0.2); if (Math.random() < dt * 5) puff(0, 0.04, 2500, 0.12 / (1 + (hearth / 4) ** 2), 'highpass'); }
  };

  /* ---------- drawing ---------- */
  let time = 0, bolt = [0, 0], nextBolt = 7, before = null, turn = 0, close = null;
  const seen = { yaw: me.yaw, pitch: me.pitch, x: 0, y: 0 }; // where the picture looks: turned by whole dots only, so that the pattern can turn with it
  const frameOf = ({ yaw, pitch } = me) => { const ahead = facing(yaw, pitch), side = [Math.cos(yaw), 0, Math.sin(yaw)], up = [side[1] * ahead[2] - side[2] * ahead[1], side[2] * ahead[0] - side[0] * ahead[2], side[0] * ahead[1] - side[1] * ahead[0]], c = Math.cos(me.roll), n = Math.sin(me.roll); return { ahead, right: side.map((v, i) => v * c - up[i] * n), above: up.map((v, i) => v * c + side[i] * n) }; };
  let wide_ = Math.PI; // half of what you see from left to right, on the map
  const off_ = (angle) => Math.max(0, Math.abs(((angle - seen.yaw) % TAU + TAU + Math.PI) % TAU - Math.PI) - wide_); // how far outside the picture a direction is
  const cover = (grid, x, z, step) => { // the tiles of a grid that can be seen
    gl.bindVertexArray(grid.vao); const r = TILE * step * 0.71; let from = 0, count = 0;
    for (const [u, v, start, n] of grid.tiles) {
      const dx = x + u * step - me.x, dz = z + v * step - me.z, d = Math.hypot(dx, dz);
      if (d > r + 1 && off_(Math.atan2(dx, -dz)) > Math.asin(r / d)) continue;
      if (start !== from + count) { if (count) gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, from * 4); from = start; count = 0; }
      count += n;
    }
    if (count) gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, from * 4);
  };
  const scatter = (across, apart, corners) => { // the same for grass and stones, by the cell
    const h = across / 2, [n, e, s, w] = [0, 1, 2, 3].map((k) => Math.min(h, Math.ceil(h * Math.max(0, Math.cos(off_(k * Math.PI / 2)))) + 2)), cols = Math.min(h - 1, e) + w + 1, rows = Math.min(h - 1, s) + n + 1;
    set({ across, apart, part: [-w, -n, cols] }); gl.drawArraysInstanced(gl.TRIANGLES, 0, corners, cols * rows);
  };
  const card = (kind, place, wide, tall, more) => { set({ kind, place, wide, tall, chosen: 0, ...more }); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); };
  const draw = () => {
    const t = 1 / Math.tan(view_ / 2), a = W / Hh, up = Hh * t / 2, side_ = up * Math.cos(seen.pitch), dx = Math.round((me.yaw - seen.yaw) * side_), dy = Math.round((me.pitch - seen.pitch) * up);
    seen.yaw += dx / side_; seen.pitch += dy / up; seen.x += dx; seen.y += dy;
    const { ahead, right, above } = frameOf(seen), [fx, fz] = [Math.sin(seen.yaw), -Math.cos(seen.yaw)];
    wide_ = Math.max(...[[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([i, j]) => { const [x, , z] = ahead.map((v, k) => v + right[k] * i * a / t + above[k] * j / t), on = x * fx + z * fz; return on > 0.05 ? Math.abs(Math.atan2(z * fx - x * fz, on)) : Math.PI; })); // by the corners of the picture
    const swing = calm.matches ? 0 : me.bob;
    const eye = [me.x + right[0] * Math.sin(me.stride * Math.PI) * 0.025 * swing, me.y + 1.68 + Math.abs(Math.sin(me.stride * Math.PI)) * 0.06 * swing, me.z + right[2] * Math.sin(me.stride * Math.PI) * 0.025 * swing];
    const zf = 45000, zn = 0.25, dot = (v) => v[0] * eye[0] + v[1] * eye[1] + v[2] * eye[2], m = (zf + zn) / (zf - zn), q = 2 * zf * zn / (zf - zn);
    shared.camera = [0, 1, 2].flatMap((i) => [right[i] * t / a, above[i] * t, ahead[i] * m, ahead[i]]).concat([-dot(right) * t / a, -dot(above) * t, -dot(ahead) * m - q, -dot(ahead)]);
    const flicker = 0.62 + 0.05 * Math.sin(time * 7.1) + 0.04 * Math.sin(time * 11.7) + warm * 0.6;
    if (!close || Math.hypot(me.x - close.x, me.z - close.z) > 0.5) { // the trail around you, looked up again after half a metre
      const by = path.slice(0, -1).map(([x, z], i) => [Math.hypot(x - me.x, z - me.z), i]).sort((x, y) => x[0] - y[0]).slice(0, 24);
      close = { x: me.x, z: me.z, first: by[0][1], trail: by.flatMap(([, i]) => [...path[i], ...path[i + 1]]) };
    }
    Object.assign(shared, {
      eye, time, day, night, ahead, gaze: ahead, bolt, right: right.map((v) => v * a / t), above: above.map((v) => v / t), sun: [Math.cos(sun.el) * sun.x, Math.sin(sun.el), Math.cos(sun.el) * sun.z],
      fire: [FIRE[0], FIRE[1] + 0.5, FIRE[2], flicker * (1 - 0.45 * day)], camp: [TENT[0], TENT[1] + 0.5, TENT[2], (evening ? 0.8 : 0.55) * (1 - 0.6 * day)], trail: close.trail, shift: [seen.x, seen.y],
    });
    if (relief.rows) { const x = Math.round(along[close.first] / far * (relief.rows.length - 1)); dotAt.style.transform = `translate(${x}px, ${relief.rows[x]}px)`; }
    gl.bindFramebuffer(gl.FRAMEBUFFER, target); gl.viewport(0, 0, W, Hh); gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT);
    use('land');
    const piece = (grid, x, z, step, across, hole) => { set({ patch_: [x, z, step, 0], across, hole }); cover(grid, x, z, step); };
    const half = (NEAR - 1) / 2, snap = (v, s) => Math.round(v / s) * s, [x1, z1, x2, z2] = [snap(me.x, 3), snap(me.z, 3), snap(me.x, 18), snap(me.z, 18)];
    piece(near, x1 - half * 1.5, z1 - half * 1.5, 1.5, NEAR, [0, 0, 0]);
    piece(near, x2 - half * 9, z2 - half * 9, 9, NEAR, [x1, z1, half * 1.5 - 10]);
    piece(all, -SHELTER[0] * cell, -SHELTER[1] * cell, cell, gw, [x2, z2, half * 9 - 34]);
    use('peaks'); cover(around, WX, WZ, wcell);
    gl.bindVertexArray(empty);
    use('water'); gl.bindVertexArray(pond); gl.drawArrays(gl.TRIANGLES, 0, ponds.length / 3); gl.bindVertexArray(empty);
    use('rocks'); scatter(64, 2.6, 24);
    if (!flight || me.y - heightAt(me.x, me.z) < 24) { use('grass'); scatter(touch ? 84 : 150, 0.4, 24); }
    use('things'); gl.bindVertexArray(things.id); gl.drawArrays(gl.TRIANGLES, 0, things.count);
    const now_ = kit(), away = (o) => Math.hypot(o.x - me.x, o.z - me.z); // whatever moves is put together again for every picture
    for (const m of marmots) if (m.sunk < 1 && !evening && away(m) < 70) marmot(now_, m);
    if (flight && flight.h !== null) glider(now_, flight.h);
    if (stone) now_.box([stone.x, stone.y - 0.03, stone.z], stone.spin, [0.13, 0.05, 0.13], 'worn');
    if (now_.out.length) { attach(live, now_.out, gl.DYNAMIC_DRAW); gl.drawArrays(gl.TRIANGLES, 0, live.count); }
    use('line'); gl.bindVertexArray(line); gl.drawArrays(gl.LINE_STRIP, 0, path.length);
    gl.bindVertexArray(empty); use('sky'); gl.drawArrays(gl.TRIANGLES, 0, 3);
    use('card');
    const flat = [right[0], 0, right[2]], scaled = (v, s) => v.map((c) => c * s);
    for (const p of planes) {
      const d = 14000, dir = facing(p.az, p.el), side = [Math.cos(p.az) * p.way, 0, Math.sin(p.az) * p.way], at = eye.map((c, i) => c + dir[i] * d), px = 2 * d / t / Hh * (coarse > 1.4 ? 1.4 : 2.2), long = p.long * d;
      card(3, at.map((c, i) => c - side[i] * (long / 2 + px * 5) - (i === 1 ? px * 1.7 : 0)), scaled(side, -long), [0, px * 4.4, 0], { chosen: p === chosen ? 1 : 0 });
      card(2, at.map((c, i) => c - (i === 1 ? px * 2.5 : 0)), scaled(side, px * 9), [0, px * 5, 0], { chosen: p === chosen ? 1 : 0, seed: p.long * 37 });
    }
    if (meteor) {
      const d = 14000, { t: u, way, steep } = meteor, head = facing(meteor.az + way * u * 0.32, meteor.el - steep * u * 0.32), tail = facing(meteor.az + way * Math.max(0, u - 0.35) * 0.32, meteor.el - steep * Math.max(0, u - 0.35) * 0.32);
      gl.depthMask(false); // light, so it gets no outline
      card(7, eye.map((c, i) => c + (head[i] + tail[i]) / 2 * d), head.map((v, i) => (v - tail[i]) * d), [0, 3 * 2 * d / t / Hh, 0], { chosen: 2.2 * Math.sin(Math.PI * u) }); gl.depthMask(true);
    }
    const off = Math.hypot(TENT[0] - me.x, TENT[2] - me.z); // the tent, seen from up here
    if (off > 70) card(6, [TENT[0], TENT[1] + 0.6 - off * 0.004, TENT[2]], scaled(flat, off * 0.0085), [0, off * 0.0085, 0]);
    const big = 1.1 + warm * 0.4;
    card(1, [FIRE[0], FIRE[1] + 0.8, FIRE[2]], scaled(flat, 2.6), [0, 7, 0]); card(0, [FIRE[0], FIRE[1] + 0.08, FIRE[2]], scaled(flat, 0.95 * big), [0, 1.25 * big, 0]);
    if (page && (page.state === 'falling' || page.state === 'lying')) {
      const left = page.state === 'lying' ? 0 : Math.max(0, 1 - page.age / 9), sway = Math.sin(page.age * 1.7) * 4 * Math.min(1, left * 3), far = Math.hypot(page.x - me.x, page.z - me.z), size = Math.max(0.42, far * 0.011);
      const at = [page.x + sway, page.y + 0.12 + left * 24, page.z + sway * 0.5];
      if (!left) card(5, [at[0], at[1] + size * 1.5, at[2]], scaled(flat, Math.max(0.03, far * 0.0028)), [0, 5 + far * 0.05, 0]);
      card(4, at, scaled(flat, size * Math.max(0.35, Math.abs(Math.cos(page.age * 1.7 * Math.min(1, left * 3))))), [0, size * 1.3, 0]);
    }
    gl.disable(gl.DEPTH_TEST); turn ^= 1; gl.bindFramebuffer(gl.FRAMEBUFFER, steady[turn]); use('steady'); set({ past: 7 - turn, before: before ?? shared.camera, keep: fresh ? 0 : 0.8 }); gl.drawArrays(gl.TRIANGLES, 0, 3); before = shared.camera; fresh = false;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); use('dots'); set({ picture: 6 + turn }); gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  let last = null, frame = null, drawn = 0, pose = 0, rest = 0, pace = 16, tried = 0;
  const loop = (now) => {
    frame = null;
    if (document.hidden || gl.isContextLost()) { last = null; return; }
    const gap = last === null ? 0 : now - last, dt = Math.min(0.05, gap / 1000); last = now;
    if (devicePixelRatio !== ratio) measure(); // on another screen
    const moving = move(dt);
    if (!calm.matches) {
      time += dt; clock = time;
      for (const p of planes) p.az += p.way * p.speed * dt;
      // far lightning: a glow in the cloud that comes and goes, and much later a rumble
      if (time > nextBolt + 2) { bolt = [0, (Math.random() - 0.5) * 0.5]; nextBolt = time + 11 + Math.random() * 14; }
      const glow = time - nextBolt; if (glow > 0 && glow - dt <= 0 && !evening) puff(5, 5, 90, 0.35, 'lowpass');
      bolt[0] = glow > 0 ? Math.sin(glow / 2 * Math.PI) ** 2 : 0;
      follow();
    }
    travel(dt); events(dt); roam(dt);
    const stands = me.x + me.y * 3 + me.z * 7 + me.yaw * 11 + me.pitch * 13 + me.roll * 17; // wind and fire alone are fine with every second picture
    if (Math.abs(stands - pose) > 1e-4 || calm.matches || jump || stone || fresh || now - drawn > 30) { draw(); drawn = now; pose = stands; }
    // fewer, bigger dots if this machine can't keep up
    slow = gap > 24 && gap < 200 ? slow + 1 : Math.max(0, slow - 0.5);
    if (gap < 200) pace += (gap - pace) * 0.1;
    if (slow > 45 && !given) {
      slow = 0;
      if (extra && pace > tried * 0.9) { extra--; given = true; measure(); } // no faster for it, so it's not the dots: a power saver, say
      else if (coarse + 1 / ratio <= 2.5) { extra++; tried = pace; heavy = view.clientWidth * view.clientHeight; measure(); }
    }
    rest = moving || keys.size || stick.id !== null || look.id !== null || locked() || page?.state === 'falling' || jump || stone || waiting ? 30 : rest - 1; // the blended picture needs a moment to settle
    if (!calm.matches || rest > 0) frame = requestAnimationFrame(loop); else last = null;
  };
  const wake = () => { if (frame === null) frame = requestAnimationFrame(loop); };

  view.hidden = false; document.querySelector('.maybe').hidden = false;
  if (touch) status.textContent = 'Left thumb to walk, right thumb to look around. Tap a plane to see where it\'s going.';
  colours(); measure(); wake();
  addEventListener('resize', () => { measure(); wake(); });
  dark.addEventListener('change', () => { colours(); wake(); }); calm.addEventListener('change', wake); document.addEventListener('visibilitychange', wake);
  canvas.addEventListener('webglcontextlost', () => { view.hidden = true; }); // back to the plain page
})();
