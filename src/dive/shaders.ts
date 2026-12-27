// The two passes, as GLSL. sceneFrag() composites the planes; postFrag() straightens the camera, defocuses, and adds vignette and grain.
import { RAMP } from '../glyphs'
import type { DiveConfig, DiveLayer } from './config'

const R_MAX = 24,
  MAX_DOF = 9 // blur radii, px
// star sparkle: a bloom every `rate` s per star (±38%), `dur` s long, peak brightness ×`gain` (±20% per star), with a
// `crossLen` px (at dpr 1) diffraction cross. PICK is solved so ~2% of the stars are blooming at any moment.
const SPARKLE = { rate: 6.5, dur: 0.6, gain: 2.2, crossLen: 8 }
const flt = (v: number) => v.toFixed(4)

// inside the glass (clockwise corners, px): the page above the canvas covers it, so both passes stop there
const HOLE = `uniform vec2 uHole[4];
bool hidden(vec2 p) {
  for (int i = 0; i < 4; i++) { vec2 a = uHole[i], e = uHole[(i + 1) % 4] - a, d = p - a; if (e.x * d.y - e.y * d.x <= 0.0) return false; }
  return true;
}`
const v4 = (v: number[]) => `vec4(${v.map(x => x.toFixed(5)).join(', ')})`
// a sheet of figures: every figure whose box holds this point, back to front. The step per pixel is known, so the mip level needs no
// derivative, which would be wrong at a box's edge.
const stampsFn = (l: DiveLayer, i: number) => {
  const S = l.stamps!,
    n = S.length
  return `const vec4 BOX${i}[${n}] = vec4[${n}](${S.map(s => v4(s.box)).join(', ')});
const vec4 AT${i}[${n}] = vec4[${n}](${S.map(s => v4([...s.from, ...s.to])).join(', ')});
const float K${i}[${n}] = float[${n}](${S.map(s => (1 / s.k).toFixed(5)).join(', ')});
vec4 stamps${i}(vec2 uv, vec2 d) {
  vec4 o = vec4(0.0);
  for (int i = 0; i < ${n}; i++) {
    vec2 s = AT${i}[i].xy + (uv - AT${i}[i].zw) * K${i}[i]; vec4 b = BOX${i}[i];
    if (s.x > b.x && s.y > b.y && s.x < b.z && s.y < b.w) { vec4 q = textureGrad(uL${i}, s, vec2(d.x * K${i}[i], 0.0), vec2(0.0, d.y * K${i}[i])); o = q + o * (1.0 - q.a); }
  }
  return o;
}`
}
// The live name: characters that stream through the letters. Each one is a cell of a grid that stands on the word, so the
// word carries them when it moves. w: the light that the word's paint gives, at: the place in cells, d: cells per pixel.
const LIVE = `uniform sampler2D uGlyphs; uniform vec2 uGlyphGrid; uniform float uGlyphBase, uStream;   // uGlyphGrid: columns and rows of characters in one cell of the names' sheet, uGlyphBase: the baseline's row
vec4 live(vec4 w, vec2 at, vec2 d) {
  at.y -= uGlyphBase;   // no row is cut at the top or the foot of the letters
  vec2 cell = floor(at), q = cell * vec2(0.13, 0.19); float t = uStream;
  float warp = vnoise(q * 0.9 + vec2(-t * 0.25, t * 0.11));
  float n = vnoise(q + vec2(-t * 0.75, warp * 1.6)) * 0.65 + vnoise(q * 2.3 + vec2(-t * 1.3, 4.0 - warp)) * 0.35;
  float speed = 5.0 + 9.0 * hash(vec2(cell.y, 3.7)), run = fract((cell.x - t * speed) / 34.0 + hash(vec2(cell.y, 9.1)));   // a light runs along each row
  float L = clamp(smoothstep(0.2, 0.8, n) * 0.85 + 0.1, 0.0, 1.0), head = pow(run, 14.0);
  float own = hash(cell + 17.0), turn = floor(t * (0.6 + 1.6 * own) + own * 7.0);   // each cell changes its character at its own pace
  float glyph = floor(clamp(mix(7.0, 24.0, L) + 9.0 * (hash(cell + turn * 1.7) - 0.5), 5.0, ${RAMP.length - 1}.0) + 0.5);
  vec2 k = vec2(0.78, 0.84), ic = 0.5 + (fract(at) - 0.5) * k, per = vec2(1.0 / ${RAMP.length}.0, 1.0);
  float ink = textureGrad(uGlyphs, vec2(glyph + ic.x, ic.y) * per, vec2(d.x * k.x, 0.0) * per, vec2(0.0, d.y * k.y) * per).a;
  // the letters glow by themselves, from cyan at the top to violet at the foot, and the stream makes them brighter
  float down = clamp((at.y + 7.0) / 8.0, 0.0, 1.0);
  vec3 tint = mix(vec3(0.16, 0.86, 1.0), vec3(0.6, 0.32, 1.0), smoothstep(0.05, 0.95, down));
  vec3 ground = tint * mix(0.22, 0.58, L) + vec3(0.02, 0.0, 0.1);
  vec3 col = mix(mix(tint, vec3(0.75, 0.95, 1.0), 0.35 + 0.5 * L), vec3(1.0), head);
  ground += tint * head * 0.35;
  float rim = 1.0 - smoothstep(0.5, 0.9, w.g);
  vec3 body = mix(ground, col, ink) + mix(tint, vec3(1.0), 0.35) * rim * 0.8;
  float glow = w.b * w.b * (1.0 - w.r);
  return vec4(min(body, 1.0) * w.r + vec3(0.32, 0.3, 0.95) * glow * 0.6, w.r + glow * 0.35);
}`
// The composite, generated for the config's planes: each plane is sampled through its own zoom and parallax, and composited
// over the plate. A plane's defocus depends only on its depth (the distance of its zoom exponent from the target's), or on
// its magnification where that asks for more, so one object is never half sharp. The radius rides in alpha. A ground plane has an exponent per row, so its texel for a pixel
// solves uv = lay(rel, zoom^e(uv), e(uv)): a seed at the flat exponent, then three half-step fixed-point iterations.
export function sceneFrag(L: DiveLayer[], lake: boolean, det: boolean, marks?: DiveConfig['marks']) {
  const M = L.length
  const liveWord = marks?.words.findIndex(word => word.live) ?? -1
  // each plane's texel. It is read here and not in a branch, which has no derivatives; with textureGrad it takes longer.
  const position = (l: DiveLayer, i: number) =>
    [
      `float z${i} = uZ[${i}]; vec2 f${i} = lay(rel, z${i}, uAmp[${i}], uPanL[${i}]);`, // f: frame coords (the effects' space), uv: the plane's texels
      `float e${i} = ${flt(l.exponent)};`,
      l.ground
        ? `e${i} = groundExp(f${i}, uG${i}); for (int k = 0; k < 3; k++) { z${i} = pow(uZoom, e${i}); f${i} = lay(rel, z${i}, e${i}, slide(${i}, f${i}, uG${i})); e${i} = 0.5 * (e${i} + groundExp(f${i}, uG${i})); } z${i} = pow(uZoom, e${i}); f${i} = lay(rel, z${i}, e${i}, slide(${i}, f${i}, uG${i}));`
        : '',
      `vec2 uv${i} = pre(f${i}, uPre[${i}]);`,
      lake && l.kind === 'mid' ? `float sp${i}; uv${i} = lakeWarp(uv${i}, sp${i});` : '',
      l.stamps ? '' : `vec4 l${i} = texture(uL${i}, uv${i});`,
      det && l.kind === 'fg'
        ? `vec2 duv = (uv${i} - uDetRect.xy) / (uDetRect.zw - uDetRect.xy); vec4 fd = texture(uDet, duv);`
        : '',
    ]
      .filter(Boolean)
      .join('\n  ')
  const layer = (l: DiveLayer, i: number) =>
    [
      `NAME(${i + 1})`,
      `if (left > SEEN) {`,
      `${l.stamps ? `vec4 l${i} = stamps${i}(uv${i}, 1.0 / (size * z${i} * uPre[${i}] * uDpr)); ` : ''}float r${i} = max(uMag * z${i}, defocus(e${i}));`,
      l.stars ? `l${i}.rgb = stars(uL${i}, uv${i}, l${i}.rgb, f${i}, z${i} * size.y);` : '',
      det && l.kind === 'fg'
        ? `{ float inD = uDetW * float(all(greaterThanEqual(duv, vec2(0.0))) && all(lessThanEqual(duv, vec2(1.0)))); l${i} = mix(l${i}, fd, inD);
      vec2 db = max(max(uBezel.xy - uv${i}, uv${i} - uBezel.zw), 0.0); float bezel = 1.0 - smoothstep(0.0, 0.01, length(db * vec2(uImgAspect, 1.0)));
      r${i} = mix(r${i}, mix(r${i} / uDetScale, 0.0, bezel), inD); }`
        : '',
      `${l.stamps ? '' : `l${i} *= uPlanes; `}under(l${i}${lake && l.kind === 'mid' ? ` + vec4(vec3(sp${i} * l${i}.a), 0.0)` : ''}, r${i});`,
      `}`,
    ]
      .filter(Boolean)
      .join('\n  ')
  return `#version 300 es
precision highp float;
// uPlanes: 0 shows the plate alone, 1 the planes
uniform sampler2D uPlate, uLake, uName, uDet${L.map((_, i) => `, uL${i}`).join('')};
uniform float uNameA, uNameBand, uNameY; uniform int uNameAt;${marks ? ' uniform float uNamePan; uniform vec4 uNameGrid; uniform vec2 uNameRow; uniform vec3 uNames[' + marks.stops + '];' : ''}   // the names' sheet: uNameGrid = first cell's left edge, cell width, columns, rows; uNameRow = its top row, 1 / its height; uNames = for each stop its cell in the sheet, and how far its name stands to the right and down
uniform vec2  uRes; uniform vec4 uCov; uniform float uDpr, uImgAspect;   // uCov: the painting's box, px (x, y, w, h)
uniform float uZ[${M}], uPre[${M}], uAmp[${M}], uPanL[${M}], uZp, uAmpP, uPanP, uMagP, uZoom, uMag, uFocusE, uPlateE, uPlanes;${L.map((l, i) => (l.ground ? ` uniform vec4 uG${i};` : '')).join('')}
uniform vec2  uFocus, uPar; uniform float uTime;
uniform vec4  uDetRect; uniform float uDetW, uDetScale; uniform vec4 uBezel; uniform float uDof;
uniform vec3  uMoon; uniform float uHorizon;
uniform float uGrain;   // below 0: the picture goes on to the second pass. Else the time of the grain, and this is the final picture
${HOLE}
out vec4 fragColor;

float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.0), f.x), f.y);
}
vec2 lay(vec2 rel, float z, float amp, float pan) { return uFocus + (rel + uPar * amp + vec2(pan, 0.0)) / z; }   // pan: the crop slid sideways (frame fractions), about the focus like the zoom
vec2 pre(vec2 uv, float k) { return 0.5 + (uv - 0.5) / k; }
float groundExp(vec2 uv, vec4 g) { return mix(g.x, g.y, smoothstep(g.z, g.w, uv.y)); }   // the exponent doubles as the cursor-parallax amplitude
// a floor slides sideways as it zooms: the far rows less, the row under the front plane with it
float slide(int i, vec2 uv, vec4 g) { return mix(uPanL[i], uPanL[${M - 1}], smoothstep(g.z, g.w, uv.y)); }
float defocus(float e) { return uDof * clamp(uFocusE - e, 0.0, 1.0) * ${MAX_DOF}.0; }
vec2 lakeWarp(vec2 uv, out float sparkle) {
  float m = texture(uLake, uv).r; sparkle = 0.0;
  if (m < 0.002) return uv;
  vec2 q = vec2(uv.x * uImgAspect, uv.y); float t = uTime * 0.6;
  vec2 n = vec2(vnoise(vec2(q.x * 30.0, q.y * 220.0) + vec2(t * 0.9, t * 1.3)),
                vnoise(vec2(q.x * 30.0 + 7.1, q.y * 220.0) - vec2(t * 0.7, t * 1.1))) - 0.5;
  float s = vnoise(vec2(q.x * 120.0, q.y * 600.0) + vec2(t * 2.0, -t * 1.5));
  sparkle = 0.05 * pow(s, 8.0) * m;
  return uv + n * vec2(0.0016, 0.005) * m;
}
// the stars: the painting's own specks twinkle (±12%, per 3-texel cell — only bright points whose 3×3 texel
// neighbourhood is dark, so the moon and any broad bright region never do), plus a sparse hashed star field over the dark sky —
// Gaussian dots sized in screen px (planePx: the frame's height on this plane), so they stay crisp at any zoom; only above the
// ridge, and never within the moon's disc + glow (1.6 r, feathered to 1.8 r)
float lum(vec3 c) { return dot(c, vec3(0.3, 0.59, 0.11)); }
// a star's bloom envelope, 0..1: only the hash slice below PICK ever blooms (~2% lit at once), each on its own period and phase
float sparkle(float h) {
  if (h > ${flt(Math.min(1, (0.02 * SPARKLE.rate) / SPARKLE.dur))}) return 0.0;
  float u = h * ${flt(SPARKLE.dur / (0.02 * SPARKLE.rate))}, per = ${flt(SPARKLE.rate)} * (0.62 + 0.76 * u);
  float e = 1.0 - abs(2.0 * fract(uTime / per + u * 7.31) * per / ${flt(SPARKLE.dur)} - 1.0);
  return e <= 0.0 ? 0.0 : e * e * (3.0 - 2.0 * e);
}
vec3 stars(sampler2D tex, vec2 tuv, vec3 col, vec2 uv, float planePx) {
  if (uv.y > uHorizon) return col;
  vec2 dm = (uv - uMoon.xy) * vec2(uImgAspect, 1.0); float mk = smoothstep(1.6, 1.8, length(dm) / max(uMoon.z * uImgAspect, 1e-4));
  if (mk < 0.001) return col;
  vec2 ts = vec2(textureSize(tex, 0)); float c0 = lum(textureLod(tex, tuv, 0.0).rgb);
  if (c0 > 0.15) {   // nearly all of the sky is darker, and has no speck to look for
    float nb = 0.0;
    for (int k = 0; k < 9; k++) { if (k == 4) continue; nb += lum(textureLod(tex, tuv + (vec2(k % 3, k / 3) - 1.0) / ts, 0.0).rgb); }
    float pt = smoothstep(0.05, 0.15, c0 - nb / 8.0) * smoothstep(0.15, 0.3, c0), h = hash(floor(tuv * ts / 3.0));   // measured: stars' high-pass median .10, the moon's < .05
    float sp = sparkle(vnoise(tuv * ts / 6.0)) * pt * mk;   // the phase from a smooth field, not the hash cell — a speck straddling two cells must never bloom in half
    col *= (1.0 + 0.12 * sin(uTime * (0.6 + 2.0 * h) + 6.2832 * h) * pt * mk + ${flt(SPARKLE.gain - 1)} * sp * (0.7 + 0.6 * h)) * mix(vec3(1.0), vec3(0.92, 0.98, 1.12), sp);
  }
  float lm = lum(col);
  if (lm >= 0.3) return col;
  vec2 q = uv * vec2(uImgAspect, 1.0) * 160.0, i = floor(q), f = fract(q); float cellPx = planePx / 160.0;
  float acc = 0.0, xr = 0.0, blm = 0.0, hl = min(${flt(SPARKLE.crossLen / 2)}, cellPx) / cellPx;   // arm half-length, cell units, capped at the loop's reach
  for (int k = 0; k < 9; k++) {   // the 3×3 cells around this pixel — a dot never reaches a cell away, a cross arm reaches exactly one
    vec2 to = vec2(k % 3, k / 3) - 1.0, cc = i + to; float hh = hash(cc); if (hh > 0.1) continue;
    float sp2 = sparkle(hash(cc + 4.2)); vec2 away = max(abs(to + 0.5 - f) - 0.5, 0.0) * cellPx;   // the way to the nearest point of that cell
    if (sp2 <= 0.0 && dot(away, away) > 16.0) continue;   // the largest dot has no light there
    vec2 d = f - to - vec2(hash(cc + 7.1), hash(cc + 3.3)); if (sp2 <= 0.0 && dot(d, d) * cellPx * cellPx > 16.0) continue;
    float h2 = hash(cc + 9.7), rad = (0.6 + 1.0 * h2 * h2) / cellPx, tw = 0.55 + 0.45 * sin(uTime * (0.7 + 2.5 * hh) + 40.0 * h2);
    float g = 1.0 + ${flt(SPARKLE.gain - 1)} * sp2 * (0.7 + 0.6 * h2);
    acc += (0.25 + 0.5 * h2) * tw * g * exp(-dot(d, d) / (rad * rad));
    if (sp2 > 0.0) {   // the 4-point diffraction cross: two thin additive bars through the star, brightness with the bloom
      vec2 a = abs(d), w = a * cellPx * a * cellPx / 0.36;   // bars ~1.2 px wide at dpr 1
      xr += sp2 * (max(0.0, 1.0 - a.x / hl) * exp(-w.y) + max(0.0, 1.0 - a.y / hl) * exp(-w.x));
      blm += sp2;
    }
  }
  return col + mix(vec3(0.9, 0.95, 1.0), vec3(0.72, 0.86, 1.0), min(blm, 1.0)) * (acc * 0.45 + xr * 0.30) * mk * (1.0 - smoothstep(0.08, 0.3, lm));
}
${L.map((l, i) => (l.stamps ? stampsFn(l, i) : '')).join('')}
${liveWord < 0 ? '' : LIVE}
// Front to back: what is behind an opaque plane is never read. left: how much of the pixel is still open.
#define SEEN 0.002
vec3 c = vec3(0.0); float r = 0.0, left = 1.0;
void under(vec4 q, float radius) { c += q.rgb * left; r += radius * q.a * left; left *= 1.0 - q.a; }
vec4 nameInk(vec2 uvN, vec2 size, vec2 dx, vec2 dy) {
  ${
    marks
      ? `vec2 g = vec2((uvN.x - uNameGrid.x) / uNameGrid.y, (uvN.y - uNameY - uNameRow.x) * uNameRow.y), sheet = uNameGrid.zw; float cell = floor(g.x);
  vec2 gd = 1.0 / (size * uZ[0] * uDpr) * vec2(1.0 / uNameGrid.y, uNameRow.y) / sheet;
  vec4 nm = vec4(0.0);
  if (g.y > -0.1 && g.y < 1.9) {
    #define WORD(c, v) textureGrad(uName, (vec2(mod(c, sheet.x), floor((c) / sheet.x)) + (v)) / sheet, vec2(gd.x, 0.0), vec2(0.0, gd.y))
    for (int k = max(int(cell) - 1, 0); k <= min(int(cell) + 1, ${marks.stops - 1}); k++) {   // a name can stand a little into the next cell
      vec2 q = vec2(g.x - float(k), g.y) - uNames[k].yz;
      if (q.x > 0.0 && q.x < 1.0 && q.y > 0.0 && q.y < 1.0) { vec4 w = WORD(uNames[k].x, q);${liveWord < 0 ? '' : ` if (int(uNames[k].x) == ${liveWord}) w = live(w, q * uGlyphGrid, gd * sheet * uGlyphGrid);`} nm = w + nm * (1.0 - w.a); }
    }
    nm *= uNameA;
  }
  return nm;`
      : `vec2 nuv = (uvN - vec2(0.0, uNameY)) * vec2(1.0, 1.0 / uNameBand); vec2 k = vec2(1.0, 1.0 / uNameBand);
  return nuv.y > 0.0 && nuv.y < 1.0 ? textureGrad(uName, nuv, dx * k, dy * k) * uNameA : vec4(0.0);`
  }
}
#define NAME(i) if (uNameAt == i && uNameA > 0.0 && left > SEEN) under(nameInk(uvN, size, dxN, dyN), max(uMag * uZ[0], rN));

void main() {
  vec2 px = vec2(gl_FragCoord.x, uRes.y * uDpr - gl_FragCoord.y) / uDpr;
  if (hidden(px)) { fragColor = vec4(0.0, 0.0, 0.0, uGrain < 0.0 ? 0.0 : 1.0); return; }
  vec2 size = uCov.zw;
  vec2 rel = (px - uCov.xy) / size - uFocus;

  float rN = defocus(${flt(L[0].exponent)});   // the name rides the back plane
  vec2 uvP = lay(rel, uZp, uAmpP, uPanP);
  vec3 plate = texture(uPlate, uvP).rgb;
  vec2 uvN = lay(rel, uZ[0], uAmp[0], ${marks ? 'uNamePan' : 'uPanL[0]'});
  vec2 dxN = dFdx(uvN), dyN = dFdy(uvN);
  ${L.map(position).join('\n  ')}
  ${L.map(layer).reverse().join('\n  ')}
  NAME(0)
  if (left > SEEN) under(vec4(plate, 1.0), max(uMagP, defocus(uPlateE)));
  if (uGrain < 0.0) fragColor = vec4(c, r / ${R_MAX}.0);
  else fragColor = vec4(c + (hash(px + fract(uGrain * 0.37) * vec2(173.0, 911.0)) - 0.5) * 0.04, 1.0);
}`
}

const POISSON = [
  [-0.942016, -0.399062],
  [0.945586, -0.768907],
  [-0.094184, -0.929389],
  [0.344959, 0.293878],
  [-0.915886, 0.457714],
  [-0.815442, -0.879125],
  [-0.382775, 0.276768],
  [0.974844, 0.756484],
  [0.443233, -0.975116],
  [0.53743, -0.473734],
  [-0.264969, -0.41893],
  [0.791975, 0.190902],
  [-0.241888, 0.997065],
  [-0.8141, 0.914376],
  [0.199841, 0.786414],
  [0.143832, -0.141008],
]
export const postFrag = (taps: number) => `#version 300 es
precision highp float;
uniform sampler2D uScene;
uniform vec2  uRes; uniform float uDpr; uniform vec2 uFpx; uniform float uDof, uTime, uFade; uniform mat3 uHinv;
${HOLE}
out vec4 fragColor;
const vec2 POISSON[${taps}] = vec2[${taps}](${POISSON.slice(0, taps)
  .map(([x, y]) => `vec2(${x}, ${y})`)
  .join(', ')});
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main() {
  vec2 q = vec2(gl_FragCoord.x, uRes.y * uDpr - gl_FragCoord.y) / uDpr;
  if (hidden(q)) { fragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
  vec3 hq = uHinv * vec3(q, 1.0);
  vec2 px = hq.xy / hq.z;
  vec4 c0 = texture(uScene, vec2(px.x, uRes.y - px.y) / uRes);
  float r = c0.a * ${R_MAX}.0;
  float lod = clamp(log2(max(r * uDpr * 0.25, 1.0)), 0.0, 3.0);   // mip matched to the tap spacing — same disc, far fewer cache misses
  vec3 col = c0.rgb;
  if (uDof > 0.002 && r > 0.3) {   // a sharp point would only gather itself, ${taps} times
    float ang = hash(px) * 6.2832; mat2 rot = mat2(cos(ang), sin(ang), -sin(ang), cos(ang));
    vec3 acc = vec3(0.0); float wsum = 0.0;
    for (int i = 0; i < ${taps}; i++) {
      vec2 o = rot * POISSON[i] * r, sp = px + o;
      vec4 smp = textureLod(uScene, vec2(sp.x, uRes.y - sp.y) / uRes, lod);
      float w = smoothstep(-1.5, 0.0, smp.a * ${R_MAX}.0 - length(o));
      acc += smp.rgb * w; wsum += w;
    }
    col = wsum > 1e-3 ? acc / wsum : c0.rgb;
  }
  vec2 c = (q / uRes - 0.5) * vec2(uRes.x / uRes.y, 1.0);
  col *= 1.0 - uDof * 0.55 * smoothstep(0.35, 1.15, length(c));
  col *= 1.0 - uFade;
  col += (hash(q + fract(uTime * 0.37) * vec2(173.0, 911.0)) - 0.5) * (0.04 + 0.02 * uDof);
  fragColor = vec4(col, 1.0);
}`

// the uniforms of the two passes
export const sceneUniforms = (layers: DiveLayer[]) => [
  ...['uPlate', 'uLake', 'uName', 'uDet', 'uDetRect', 'uDetW', 'uDetScale', 'uBezel', 'uMoon', 'uHorizon'],
  ...['uGlyphs', 'uGlyphGrid', 'uGlyphBase', 'uStream'],
  ...['uNameA', 'uNameBand', 'uNameY', 'uNameAt', 'uNamePan', 'uNameGrid', 'uNameRow', 'uNames'],
  ...['uRes', 'uCov', 'uDpr', 'uImgAspect', 'uTime', 'uDof', 'uHole'],
  ...['uZ', 'uPre', 'uAmp', 'uPanL', 'uZp', 'uAmpP', 'uPanP', 'uMagP'],
  ...['uZoom', 'uMag', 'uFocus', 'uFocusE', 'uPlateE', 'uPlanes', 'uPar', 'uGrain'],
  ...layers.map((_, i) => `uL${i}`),
  ...layers.flatMap((layer, i) => (layer.ground ? [`uG${i}`] : [])),
]
export const POST_UNIFORMS = ['uScene', 'uRes', 'uDpr', 'uFpx', 'uDof', 'uTime', 'uFade', 'uHinv', 'uHole']
