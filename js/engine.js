// Painting engine: canvases, regions, brushes, undo. No interface code here.
let W = 2048, H = 1536; // size of the open page; uploads keep their own shape
const mk = (w = W, h = H) => Object.assign(document.createElement('canvas'), { width: w, height: h });

function drawPage(page, w, h) {
  const c = mk(w, h), x = c.getContext('2d', { willReadFrequently: true });
  x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.scale(w / 1024, h / 768); page.draw(new Pen(x)); return c;
}
// Black-on-white becomes black-on-transparent, so paint shows under the lines.
function toLines(c) {
  const x = c.getContext('2d'), im = x.getImageData(0, 0, c.width, c.height), d = im.data;
  for (let i = 0; i < d.length; i += 4) { d[i + 3] = 255 - d[i]; d[i] = 38; d[i + 1] = 30; d[i + 2] = 44; }
  x.putImageData(im, 0, 0); return d;
}
// Number every closed shape. `gap` bridges small breaks in the lines: lines are
// thickened while shapes are found, then the shapes grow back. Line pixels join their
// nearest shape, so color tucks under the line and never reaches the shape next door.
function findRegions(d, w, h, gap = 0) {
  const N = w * h, lab = new Uint16Array(N), q = new Int32Array(N), boxes = [null], LINE = 65535, TINY = 65534, BAND = 65533, MAX = 65000;
  for (let i = 0; i < N; i++) if (d[i * 4 + 3] > 100) lab[i] = LINE;
  if (gap) { // mark everything within `gap` pixels of a line
    const near = new Uint8Array(N);
    for (let y = 0; y < h; y++) { let last = -1e9; for (let x = 0; x < w; x++) { const i = y * w + x; if (lab[i]) last = x; if (x - last <= gap) near[i] = 1; } last = 1e9; for (let x = w - 1; x >= 0; x--) { const i = y * w + x; if (lab[i]) last = x; if (last - x <= gap) near[i] = 1; } }
    for (let x = 0; x < w; x++) { let last = -1e9; for (let y = 0; y < h; y++) { const i = y * w + x; if (near[i]) last = y; if (y - last <= gap && !lab[i]) lab[i] = BAND; } last = 1e9; for (let y = h - 1; y >= 0; y--) { const i = y * w + x; if (near[i]) last = y; if (last - y <= gap && !lab[i]) lab[i] = BAND; } }
  }
  const flood = (from, least) => { for (let s = 0; s < N; s++) {
    if (lab[s] !== from) continue;
    let a = 0, b = 0, x0 = w, x1 = 0, y0 = h, y1 = 0; const n = Math.min(boxes.length, MAX); q[b++] = s; lab[s] = n;
    while (a < b) {
      const i = q[a++], x = i % w, y = (i / w) | 0;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (x && lab[i - 1] === from) { lab[i - 1] = n; q[b++] = i - 1; }
      if (x < w - 1 && lab[i + 1] === from) { lab[i + 1] = n; q[b++] = i + 1; }
      if (y && lab[i - w] === from) { lab[i - w] = n; q[b++] = i - w; }
      if (y < h - 1 && lab[i + w] === from) { lab[i + w] = n; q[b++] = i + w; }
    }
    if (b < least || n === MAX) { for (let k = 0; k < b; k++) lab[q[k]] = TINY; } else boxes.push({ x0, y0, x1, y1, area: b });
  } };
  const grow = low => { // spread shapes evenly into pixels marked `low` or higher
    let a = 0, b = 0;
    for (let i = 0; i < N; i++) if (lab[i] < BAND) { const x = i % w; if ((x && lab[i - 1] >= low) || (x < w - 1 && lab[i + 1] >= low) || (i >= w && lab[i - w] >= low) || (i < N - w && lab[i + w] >= low)) q[b++] = i; }
    const add = (j, l) => { if (lab[j] >= low) { lab[j] = l; const x = j % w, y = (j / w) | 0, o = boxes[l]; if (x < o.x0) o.x0 = x; if (x > o.x1) o.x1 = x; if (y < o.y0) o.y0 = y; if (y > o.y1) o.y1 = y; q[b++] = j; } };
    while (a < b) { const i = q[a++], x = i % w, l = lab[i]; if (x) add(i - 1, l); if (x < w - 1) add(i + 1, l); if (i >= w) add(i - w, l); if (i < N - w) add(i + w, l); }
  };
  flood(0, 40);
  if (gap) { // grow back through the thickened band only, then keep slim shapes it had hidden
    for (let i = 0; i < N; i++) if (lab[i] === LINE) lab[i] = 65531; else if (lab[i] === TINY) lab[i] = BAND;
    let a = 0, b = 0; const add = (j, l) => { if (lab[j] === BAND) { lab[j] = l; const x = j % w, y = (j / w) | 0, o = boxes[l]; o.x0 = Math.min(o.x0, x); o.x1 = Math.max(o.x1, x); o.y0 = Math.min(o.y0, y); o.y1 = Math.max(o.y1, y); q[b++] = j; } };
    for (let i = 0; i < N; i++) if (lab[i] < MAX) { const x = i % w; if ((x && lab[i - 1] === BAND) || (x < w - 1 && lab[i + 1] === BAND) || (i >= w && lab[i - w] === BAND) || (i < N - w && lab[i + w] === BAND)) q[b++] = i; }
    while (a < b) { const i = q[a++], x = i % w, l = lab[i]; if (x) add(i - 1, l); if (x < w - 1) add(i + 1, l); if (i >= w) add(i - w, l); if (i < N - w) add(i + w, l); }
    flood(BAND, 40); for (let i = 0; i < N; i++) if (lab[i] === 65531) lab[i] = LINE;
  }
  if (boxes.length === 1) { boxes.push({ x0: 0, y0: 0, x1: w - 1, y1: h - 1, area: N }); lab.fill(1); }
  grow(TINY);
  return { lab, boxes };
}

// Turn any picture into clean black lines on white. No AI: it evens out shadows and
// paper color, picks the level that best separates ink from paper, and drops specks.
function detectLines(img, w, h, level = 0) {
  const c = mk(w, h), x = c.getContext('2d', { willReadFrequently: true }); x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.imageSmoothingQuality = 'high'; x.drawImage(img, 0, 0, w, h);
  const im = x.getImageData(0, 0, w, h), d = im.data, N = w * h, k = Math.max(w, h) / 2048, B = Math.max(4, Math.round(16 * k)), bw = Math.ceil(w / B), bh = Math.ceil(h / B);
  const g = new Uint8Array(N); let bg = new Float32Array(bw * bh), peak = 0;
  for (let i = 0; i < N; i++) { const v = g[i] = d[i * 4] * .3 + d[i * 4 + 1] * .59 + d[i * 4 + 2] * .11, j = ((i / w / B) | 0) * bw + ((i % w / B) | 0); if (v > bg[j]) bg[j] = v; if (v > peak) peak = v; }
  const pass = fn => { const o = new Float32Array(bw * bh); for (let y = 0; y < bh; y++) for (let X = 0; X < bw; X++) { let m = 0, s = 0, n = 0; for (let b = Math.max(0, y - 3); b <= Math.min(bh - 1, y + 3); b++) for (let a = Math.max(0, X - 3); a <= Math.min(bw - 1, X + 3); a++) { const v = bg[b * bw + a]; if (v > m) m = v; s += v; n++; } o[y * bw + X] = fn(m, s / n); } bg = o; };
  pass(m => m); pass((m, avg) => Math.max(avg, peak * .5, 1));
  const r = new Uint8Array(N), hist = new Float64Array(256);
  for (let y = 0; y < h; y++) { const fy = Math.max(0, Math.min(bh - 1.001, y / B - .5)), j = fy | 0, v = fy - j, j2 = Math.min(bh - 1, j + 1); for (let X = 0; X < w; X++) { const fx = Math.max(0, Math.min(bw - 1.001, X / B - .5)), i = fx | 0, u = fx - i, i2 = Math.min(bw - 1, i + 1), p = (bg[j * bw + i] * (1 - u) + bg[j * bw + i2] * u) * (1 - v) + (bg[j2 * bw + i] * (1 - u) + bg[j2 * bw + i2] * u) * v; const q = Math.min(255, g[y * w + X] / p * 255); r[y * w + X] = q; hist[q | 0]++; } }
  let sum = 0, sB = 0, wB = 0, best = -1, t = 128; for (let i = 0; i < 256; i++) sum += i * hist[i];
  for (let i = 0; i < 256; i++) { wB += hist[i]; if (!wB || wB === N) continue; sB += i * hist[i]; const m = sB / wB - (sum - sB) / (N - wB), s = wB * (N - wB) * m * m; if (s > best) { best = s; t = i; } }
  t = Math.max(70, Math.min(222, t)) + level; const ink = new Uint8Array(N); for (let i = 0; i < N; i++) ink[i] = Math.max(0, Math.min(255, (t + 20 - r[i]) * 6.4));
  const seen = new Uint8Array(N), q = new Int32Array(N), least = 40 * k * k;
  for (let s = 0; s < N; s++) { if (seen[s] || ink[s] < 100) continue; let a = 0, b = 0; q[b++] = s; seen[s] = 1; while (a < b) { const i = q[a++], X = i % w; for (const j of [X ? i - 1 : i, X < w - 1 ? i + 1 : i, i >= w ? i - w : i, i < N - w ? i + w : i]) if (!seen[j] && ink[j] >= 100) { seen[j] = 1; q[b++] = j; } } if (b < least) for (let n = 0; n < b; n++) ink[q[n]] = 0; }
  for (let i = 0; i < N; i++) { d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = 255 - ink[i]; d[i * 4 + 3] = 255; } x.putImageData(im, 0, 0); return c;
}

const TOOLS = {
  marker: { name: 'Marker', size: 30, alpha: 100 },
  crayon: { name: 'Crayon', size: 38, alpha: 100, grain: 5 },
  pencil: { name: 'Pencil', size: 14, alpha: 90, grain: 2 },
  water: { name: 'Watercolor', size: 70, alpha: 40, op: 'multiply' },
  soft: { name: 'Airbrush', size: 110, alpha: 70, stamp: true },
  eraser: { name: 'Eraser', size: 56, alpha: 100, op: 'destination-out' },
  fill: { name: 'Fill', size: 0, alpha: 100 },
  pick: { name: 'Pick color', size: 0, alpha: 100 },
};

class Engine {
  constructor(paint, lines, live, tail) {
    this.live = live || mk(1, 1); this.V = this.live.getContext('2d'); this.tail = tail || mk(1, 1); this.T = this.tail.getContext('2d');
    this.paint = paint; this.lines = lines;
    this.base = mk(); this.stroke = mk(); this.mask = mk();
    this.P = paint.getContext('2d'); this.L = lines.getContext('2d');
    this.B = this.base.getContext('2d'); this.S = this.stroke.getContext('2d'); this.M = this.mask.getContext('2d');
    this.undos = []; this.redos = []; this.grains = {}; this.cur = null; this.reg = null;
  }
  // sheet: the page as black lines on white, or null for a blank page
  load(sheet, gap, art) {
    [...this.undos, ...this.redos].forEach(u => u.c.width = 0); this.undos = []; this.redos = []; this.cur = null; this.maskFor = 0; this.reg = null;
    W = sheet ? sheet.width : 2048; H = sheet ? sheet.height : 1536;
    for (const c of [this.paint, this.lines, this.base, this.stroke, this.mask]) { c.width = W; c.height = H; }
    if (sheet) { const d = toLines(sheet); this.reg = findRegions(d, W, H, gap); this.L.drawImage(sheet, 0, 0); sheet.width = 0; }
    if (art) { this.P.drawImage(art, 0, 0); this.B.drawImage(art, 0, 0); }
  }
  regionAt(x, y) { x = Math.max(0, Math.min(W - 1, x | 0)); y = Math.max(0, Math.min(H - 1, y | 0)); return this.reg.lab[y * W + x]; }
  useMask(l) {
    if (this.maskFor === l) return;
    const o = this.reg.boxes[l], w = o.x1 - o.x0 + 1, h = o.y1 - o.y0 + 1, im = new ImageData(w, h), u = new Uint32Array(im.data.buffer), lab = this.reg.lab;
    for (let y = 0, k = 0; y < h; y++) for (let x = 0, i = (y + o.y0) * W + o.x0; x < w; x++, i++, k++) if (lab[i] === l) u[k] = 0xffffffff;
    this.M.clearRect(0, 0, W, H); this.M.putImageData(im, o.x0, o.y0); this.maskFor = l;
  }
  grain(scale, color) {
    let g = this.grains[scale];
    if (!g) {
      const n = Math.round(512 / scale), s = mk(n, n), sx = s.getContext('2d'), im = sx.createImageData(n, n);
      for (let i = 3; i < im.data.length; i += 4) im.data[i] = Math.random() * 255;
      sx.putImageData(im, 0, 0); g = mk(512, 512); const x = g.getContext('2d'); x.drawImage(s, 0, 0, 512, 512);
      const o = x.getImageData(0, 0, 512, 512); for (let i = 3; i < o.data.length; i += 4) o.data[i] = Math.max(0, Math.min(255, (o.data[i] - 74) * 5));
      x.putImageData(o, 0, 0); this.grains[scale] = g;
    }
    const c = mk(512, 512), x = c.getContext('2d'); x.fillStyle = color; x.fillRect(0, 0, 512, 512); x.globalCompositeOperation = 'destination-in'; x.drawImage(g, 0, 0);
    return this.S.createPattern(c, 'repeat');
  }
  begin(x, y, pr, o) { // o: {tool, color, size, alpha, guard, view}
    const t = TOOLS[o.tool], s = this.cur = { ...o, t, x, y, mx: x, my: y, box: null, left: 0, w: o.size * pr };
    if (o.guard && this.reg) { this.useMask(this.regionAt(x, y)); s.masked = true; }
    const color = o.tool === 'eraser' ? '#000' : o.color;
    s.style = t.grain ? this.grain(t.grain, color) : color;
    if (t.stamp) { const c = mk(128, 128), k = c.getContext('2d'), g = k.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, color + '38'); g.addColorStop(.5, color + '18'); g.addColorStop(1, color + '00'); k.fillStyle = g; k.fillRect(0, 0, 128, 128); s.tip = c; }
    this.aim(o.view || [0, 0, W, H, 1]);
    for (const [S, ink] of [[this.S, s.style], [this.V, o.tool === 'eraser' ? '#fff' : s.style]]) {
      S.lineCap = S.lineJoin = 'round'; S.strokeStyle = S.fillStyle = ink;
      if (t.stamp) S.drawImage(s.tip, x - s.w / 2, y - s.w / 2, s.w, s.w); else { S.beginPath(); S.arc(x, y, s.w / 2, 0, 7); S.fill(); }
    }
    this.show(x, y, x, y, s.w);
  }
  // The stroke in progress shows on a layer no bigger than the screen, over the part of the page in view, so the
  // full-size page is only touched when the stroke ends. Erasing shows as white, because the paper is white.
  aim([x, y, w, h, k]) {
    const c = this.live, V = this.V, T = this.T, s = this.cur, cw = Math.max(1, Math.ceil(w * k)), ch = Math.max(1, Math.ceil(h * k));
    if (c.width !== cw || c.height !== ch) { c.width = this.tail.width = cw; c.height = this.tail.height = ch; } else { V.setTransform(1, 0, 0, 1, 0, 0); V.clearRect(0, 0, cw, ch); }
    V.setTransform(k, 0, 0, k, -x * k, -y * k); T.setTransform(k, 0, 0, k, -x * k, -y * k); Object.assign(s, { k, ox: x, oy: y });
    (c.parentElement || c).style.cssText = `left:${x}px;top:${y}px;width:${cw / k}px;height:${ch / k}px;opacity:${s.alpha};mix-blend-mode:${s.t.op === 'multiply' ? 'multiply' : 'normal'}`;
    if (!s.masked) return; const n = this.near ||= mk(1, 1); n.width = cw; n.height = ch; // everything outside the shape, at screen size, made once per stroke
    const N = n.getContext('2d'); N.fillRect(0, 0, cw, ch); N.globalCompositeOperation = 'destination-out'; N.drawImage(this.mask, -x * k, -y * k, W * k, H * k);
  }
  hideLive() { this.wipeTail(); const c = this.live; this.V.setTransform(1, 0, 0, 1, 0, 0); this.V.clearRect(0, 0, c.width, c.height); }
  move(x, y, pr) {
    const s = this.cur; if (!s || Math.hypot(x - s.x, y - s.y) < 1) return;
    s.w += (s.size * pr - s.w) * .4; this.seg((s.x + x) / 2, (s.y + y) / 2); s.x = x; s.y = y;
  }
  seg(ex, ey) {
    const s = this.cur, S = this.S, V = this.V;
    if (s.t.stamp) {
      const len = Math.hypot(s.x - s.mx, s.y - s.my) + Math.hypot(ex - s.x, ey - s.y), step = Math.max(1.5, s.w * .1); let at = step - s.left;
      for (; at <= len; at += step) { const k = at / len, j = 1 - k, px = j * j * s.mx + 2 * j * k * s.x + k * k * ex, py = j * j * s.my + 2 * j * k * s.y + k * k * ey; S.drawImage(s.tip, px - s.w / 2, py - s.w / 2, s.w, s.w); V.drawImage(s.tip, px - s.w / 2, py - s.w / 2, s.w, s.w); }
      s.left = len - (at - step);
    } else for (const c of [S, V]) { c.lineWidth = s.w; c.beginPath(); c.moveTo(s.mx, s.my); c.quadraticCurveTo(s.x, s.y, ex, ey); c.stroke(); }
    this.show(Math.min(s.mx, s.x, ex), Math.min(s.my, s.y, ey), Math.max(s.mx, s.x, ex), Math.max(s.my, s.y, ey), s.w); s.mx = ex; s.my = ey;
  }
  // Note what changed. A phone can send several points per screen refresh, so trimming runs once per refresh.
  show(x0, y0, x1, y1, w) {
    const m = w / 2 + 3, s = this.cur; x0 = Math.max(0, Math.floor(x0 - m)); y0 = Math.max(0, Math.floor(y0 - m)); x1 = Math.min(W, Math.ceil(x1 + m)); y1 = Math.min(H, Math.ceil(y1 + m));
    if (x1 <= x0 || y1 <= y0) return; const add = b => b ? [Math.min(b[0], x0), Math.min(b[1], y0), Math.max(b[2], x1), Math.max(b[3], y1)] : [x0, y0, x1, y1];
    s.box = add(s.box); s.dirty = add(s.dirty); this.frame ||= requestAnimationFrame(() => { this.frame = 0; this.trim(); this.lead(); });
  }
  // Keep the visible stroke inside its shape.
  trim() {
    const s = this.cur; if (!s || !s.dirty) return; const d = s.dirty; s.dirty = null; if (s.masked) this.cut(this.V, d);
  }
  cut(V, [x0, y0, x1, y1]) {
    const s = this.cur, k = s.k, x = Math.floor((x0 - s.ox) * k), y = Math.floor((y0 - s.oy) * k), n = this.near, a = Math.max(0, x), b = Math.max(0, y), w = Math.min(n.width, Math.ceil((x1 - s.ox) * k)) - a, h = Math.min(n.height, Math.ceil((y1 - s.oy) * k)) - b; if (w <= 0 || h <= 0) return;
    V.save(); V.setTransform(1, 0, 0, 1, 0, 0); V.globalCompositeOperation = 'destination-out'; V.drawImage(n, a, b, w, h, a, b, w, h); V.restore();
  }
  // Curves are finished one point late, so a short lead on its own layer carries the ink up to the finger.
  lead() {
    const s = this.cur; this.wipeTail(); if (!s || s.t.stamp || (s.x === s.mx && s.y === s.my)) return;
    const T = this.T, m = s.w / 2 + 3; T.lineCap = T.lineJoin = 'round'; T.strokeStyle = s.tool === 'eraser' ? '#fff' : s.style; T.lineWidth = s.w; T.beginPath(); T.moveTo(s.mx, s.my); T.lineTo(s.x, s.y); T.stroke();
    this.led = [Math.min(s.mx, s.x) - m, Math.min(s.my, s.y) - m, Math.max(s.mx, s.x) + m, Math.max(s.my, s.y) + m]; if (s.masked) this.cut(T, this.led);
  }
  wipeTail() { const l = this.led; if (l) { this.T.clearRect(l[0] - 2, l[1] - 2, l[2] - l[0] + 4, l[3] - l[1] + 4); this.led = null; } }
  keepIn(C, [x0, y0, x1, y1]) { C.save(); C.beginPath(); C.rect(x0, y0, x1 - x0, y1 - y0); C.clip(); C.globalCompositeOperation = 'destination-in'; C.drawImage(this.mask, 0, 0); C.restore(); }
  // The stroke is done: trim it to the shape, then lay it over the saved painting.
  flush() {
    const s = this.cur, [x0, y0, x1, y1] = s.box, w2 = x1 - x0, h2 = y1 - y0;
    if (s.masked) this.keepIn(this.S, s.box);
    const P = this.P; P.clearRect(x0, y0, w2, h2); P.drawImage(this.base, x0, y0, w2, h2, x0, y0, w2, h2);
    P.save(); P.globalAlpha = s.alpha; P.globalCompositeOperation = s.t.op || 'source-over';
    // destination-out and multiply only touch the rectangle they are drawn on.
    P.drawImage(this.stroke, x0, y0, w2, h2, x0, y0, w2, h2); P.restore();
  }
  end() {
    const s = this.cur; if (!s) return; if (s.x !== s.mx || s.y !== s.my) this.seg(s.x, s.y);
    if (s.box) this.flush(); this.cur = null; if (s.box) this.commit(s.box); this.hideLive();
  }
  cancel() {
    const s = this.cur; this.cur = null; if (!s) return; this.hideLive(); if (!s.box) return; const [x, y, X, Y] = s.box, w = X - x, h = Y - y;
    this.S.clearRect(x, y, w, h); this.P.clearRect(x, y, w, h); this.P.drawImage(this.base, x, y, w, h, x, y, w, h);
  }
  commit([x, y, X, Y]) {
    const w = X - x, h = Y - y; if (w <= 0 || h <= 0) return; const c = mk(w, h);
    c.getContext('2d').drawImage(this.base, x, y, w, h, 0, 0, w, h); this.undos.push({ x, y, w, h, c }); this.redos.forEach(u => u.c.width = 0); this.redos = [];
    this.B.clearRect(x, y, w, h); this.B.drawImage(this.paint, x, y, w, h, x, y, w, h); this.S.clearRect(x, y, w, h);
    let sum = this.undos.reduce((n, u) => n + u.w * u.h, 0); while (sum > 32e6 && this.undos.length > 1 || this.undos.length > 80) { const u = this.undos.shift(); sum -= u.w * u.h; u.c.width = 0; }
  }
  swap(from, to) {
    const u = from.pop(); if (!u) return false; const { x, y, w, h } = u, c = mk(w, h); c.getContext('2d').drawImage(this.base, x, y, w, h, 0, 0, w, h);
    for (const k of [this.B, this.P]) { k.clearRect(x, y, w, h); k.drawImage(u.c, x, y); } u.c.width = 0; to.push({ x, y, w, h, c }); return true;
  }
  undo() { this.cancel(); return this.swap(this.undos, this.redos); }
  redo() { return this.swap(this.redos, this.undos); }
  clear() { this.P.clearRect(0, 0, W, H); this.commit([0, 0, W, H]); }
  fill(x, y, color, alpha) {
    if (x < 0 || y < 0 || x >= W || y >= H) return false; let box;
    if (this.reg) { const l = this.regionAt(x, y), o = this.reg.boxes[l]; this.useMask(l); box = [o.x0, o.y0, o.x1 + 1, o.y1 + 1]; }
    else { box = this.floodMask(x | 0, y | 0); this.maskFor = 0; }
    const S = this.S, [a, b, c, d] = box; S.save(); S.beginPath(); S.rect(a, b, c - a, d - b); S.clip(); S.drawImage(this.mask, 0, 0); S.globalCompositeOperation = 'source-in'; S.fillStyle = color; S.fillRect(0, 0, W, H); S.restore();
    this.P.globalAlpha = alpha; this.P.drawImage(this.stroke, 0, 0); this.P.globalAlpha = 1; this.commit(box); return true;
  }
  // On a blank page the shapes are whatever the person drew.
  floodMask(sx, sy) {
    const d = this.B.getImageData(0, 0, W, H).data, N = W * H, on = new Uint8Array(N), q = new Int32Array(N), s = (sy * W + sx) * 4;
    const over = (i, k) => 255 + (d[i + k] - 255) * d[i + 3] / 255, R = over(s, 0), G = over(s, 1), Bl = over(s, 2);
    const ok = i => { const j = i * 4; return Math.abs(over(j, 0) - R) + Math.abs(over(j, 1) - G) + Math.abs(over(j, 2) - Bl) < 90; };
    let a = 0, b = 0, x0 = sx, x1 = sx, y0 = sy, y1 = sy; q[b++] = sy * W + sx; on[q[0]] = 1;
    const add = j => { if (!on[j] && ok(j)) { on[j] = 1; q[b++] = j; } };
    while (a < b) { const i = q[a++], x = i % W, y = (i / W) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (x) add(i - 1); if (x < W - 1) add(i + 1); if (y) add(i - W); if (y < H - 1) add(i + W); }
    x0 = Math.max(0, x0 - 2); y0 = Math.max(0, y0 - 2); x1 = Math.min(W - 1, x1 + 2); y1 = Math.min(H - 1, y1 + 2);
    const w = x1 - x0 + 1, h = y1 - y0 + 1, im = new ImageData(w, h), u = new Uint32Array(im.data.buffer);
    for (let k = 0; k < b; k++) { const x = q[k] % W - x0, y = ((q[k] / W) | 0) - y0; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < w && Y < h) u[Y * w + X] = 0xffffffff; } }
    this.M.clearRect(0, 0, W, H); this.M.putImageData(im, x0, y0); return [x0, y0, x1 + 1, y1 + 1];
  }
  pick(x, y) {
    if (x < 0 || y < 0 || x >= W || y >= H) return null; const d = this.B.getImageData(x | 0, y | 0, 1, 1).data, a = d[3] / 255;
    return '#' + [0, 1, 2].map(i => Math.round(255 + (d[i] - 255) * a).toString(16).padStart(2, '0')).join('');
  }
  flat(w = W, h = H) { const c = mk(w, h), x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.imageSmoothingQuality = 'high'; x.drawImage(this.base, 0, 0, w, h); x.drawImage(this.lines, 0, 0, w, h); return c; }
}
