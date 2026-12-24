// OMR engine: pure JS, works on ImageData-like {width,height,data}
// Exposes OMR.analyze(img, opts) -> {ok, error, blocks, questions[], bubbles, gridBox, debug}
(function (root) {
  'use strict';

  function median(a) { if (!a.length) return 0; const s = a.slice().sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }
  function modeOf(a, tol) { // value with the most neighbours within +-tol (relative)
    const s = a.slice().sort((x, y) => x - y); let best = s[0], bc = -1, j0 = 0, j1 = 0;
    for (let i = 0; i < s.length; i++) { const v = s[i]; while (s[j0] < v * (1 - tol)) j0++; while (j1 < s.length && s[j1] <= v * (1 + tol)) j1++; if (j1 - j0 > bc) { bc = j1 - j0; best = median(s.slice(j0, j1)); } }
    return best;
  }
  function pct(a, p) { if (!a.length) return 0; const s = a.slice().sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.max(0, Math.round(p * (s.length - 1))))]; }

  // ---------- image prep (low memory: only 2 byte-maps of the image are kept) ----------
  // local "paper white" estimate on a coarse grid: block high-percentile, smoothed; read back bilinearly
  function whiteBlocks(d, W, H, B) {
    const bw = Math.ceil(W / B), bh = Math.ceil(H / B);
    const blk = new Float32Array(bw * bh);
    const top = new Float64Array(B * B);
    for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
      const x0 = bx * B, y0 = by * B, x1 = Math.min(W, x0 + B), y1 = Math.min(H, y0 + B);
      const n = Math.ceil((y1 - y0) / 2) * Math.ceil((x1 - x0) / 2), m = n - Math.floor(n * 0.9); let c = 0;   // the m brightest, smallest first
      for (let y = y0; y < y1; y += 2) for (let x = x0, j = (y * W + x0) * 4; x < x1; x += 2, j += 8) {
        const v = 0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2]; let k;
        if (c < m) { k = c++; while (k > 0 && top[k - 1] > v) { top[k] = top[k - 1]; k--; } top[k] = v; }
        else if (v > top[0]) { k = 0; while (k + 1 < m && top[k + 1] < v) { top[k] = top[k + 1]; k++; } top[k] = v; }
      }
      blk[by * bw + bx] = top[0] || 255;
    }
    const mx = new Float32Array(bw * bh), sm = new Float32Array(bw * bh);
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
      let m = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const yy = y + dy, xx = x + dx; if (yy < 0 || xx < 0 || yy >= bh || xx >= bw) continue; m = Math.max(m, blk[yy * bw + xx]); }
      mx[y * bw + x] = m;
    }
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
      let s = 0, c = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const yy = y + dy, xx = x + dx; if (yy < 0 || xx < 0 || yy >= bh || xx >= bw) continue; s += mx[yy * bw + xx]; c++; }
      sm[y * bw + x] = Math.max(40, s / c);
    }
    return { bw, bh, sm, B };
  }
  function whiteAt(wb, x, y) {
    const { bw, bh, sm, B } = wb;
    const fy = Math.min(bh - 1, Math.max(0, (y + 0.5) / B - 0.5)), y0 = Math.floor(fy), y1 = Math.min(bh - 1, y0 + 1), ty = fy - y0;
    const fx = Math.min(bw - 1, Math.max(0, (x + 0.5) / B - 0.5)), x0 = Math.floor(fx), x1 = Math.min(bw - 1, x0 + 1), tx = fx - x0;
    const a = sm[y0 * bw + x0] * (1 - tx) + sm[y0 * bw + x1] * tx, b = sm[y1 * bw + x0] * (1 - tx) + sm[y1 * bw + x1] * tx;
    return a * (1 - ty) + b * ty;
  }
  // bin: 1 where anything dark is printed/written; dr: darkness of pen ink only (sheet's red/pink print suppressed), 0..255
  function prep(img) {
    const W = img.width, H = img.height, d = img.data, N = W * H;
    const B = Math.max(10, Math.round(Math.max(W, H) / 100));
    const wb = whiteBlocks(d, W, H, B);
    // colour cast of the paper, measured on bright (paper) pixels only: a coloured table around the sheet must not count
    const rs = [], lums = [];
    for (let k = 0; k < 1600; k++) { const j = Math.floor((k + 0.5) / 1600 * N) * 4; lums.push(0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2]); }
    const lumHi = pct(lums, 0.75) * 0.85;
    for (let k = 0; k < 1600; k++) { const j = Math.floor((k + 0.5) / 1600 * N) * 4; if (lums[k] >= lumHi) rs.push((d[j] - Math.max(d[j + 1], d[j + 2])) / 255); }
    const paperRed = rs.length >= 50 ? median(rs) : 0;
    const dk = new Uint8Array(N), dr = new Uint8Array(N);
    const { bw, bh, sm } = wb;
    const X0 = new Int32Array(W), X1 = new Int32Array(W), TX = new Float64Array(W);
    for (let x = 0; x < W; x++) { const fx = Math.min(bw - 1, Math.max(0, (x + 0.5) / B - 0.5)), x0 = Math.floor(fx); X0[x] = x0; X1[x] = Math.min(bw - 1, x0 + 1); TX[x] = fx - x0; }
    for (let y = 0; y < H; y++) {
      const fy = Math.min(bh - 1, Math.max(0, (y + 0.5) / B - 0.5)), y0 = Math.floor(fy), y1 = Math.min(bh - 1, y0 + 1), ty = fy - y0, r0 = y0 * bw, r1 = y1 * bw;
      for (let x = 0; x < W; x++) {
        const x0 = X0[x], x1 = X1[x], tx = TX[x];
        const wa = sm[r0 + x0] * (1 - tx) + sm[r0 + x1] * tx, wbb = sm[r1 + x0] * (1 - tx) + sm[r1 + x1] * tx;
        const white = wa * (1 - ty) + wbb * ty;
        const i = y * W + x, j = i * 4, r = d[j], g = d[j + 1], b = d[j + 2];
        let v = 1 - (0.299 * r + 0.587 * g + 0.114 * b) / white; v = v < 0 ? 0 : v > 1 ? 1 : v;
        dk[i] = Math.round(v * 255);
        const red_ = (r - (g > b ? g : b)) / 255 - paperRed * (1 - v);   // the cast fades with darkness: dark neutral ink stays neutral
        const sup = red_ < 0.07 ? 1 : red_ > 0.17 ? 0 : 1 - (red_ - 0.07) / 0.1;
        dr[i] = Math.round(v * sup * 255);
      }
    }
    const bin = new Uint8Array(N); for (let i = 0; i < N; i++) bin[i] = dk[i] > 51 ? 1 : 0;
    return { W, H, wb, bin, dr, dk };
  }

  // remove long straight printed lines (box borders) so bubbles touching them become separate shapes
  function removeLines(bin, W, H) {
    const out = bin.slice();
    const LV = Math.max(40, Math.round(Math.min(W, H) / 30)), LH = Math.max(120, Math.round(Math.min(W, H) / 7));
    const st = new Int32Array(W).fill(-1);                          // vertical (tolerates a 1px drift): where the dark run of each column began
    for (let y = 0; y <= H; y++) {
      const row = y * W;
      for (let x = 0; x < W; x++) {
        const v = y < H && (bin[row + x] || (x > 0 && x < W - 1 && bin[row + x - 1] && bin[row + x + 1])), s = st[x];
        if (v) { if (s < 0) st[x] = y; }
        else if (s >= 0) { if (y - s >= LV) for (let k = s; k < y; k++) out[k * W + x] = 0; st[x] = -1; }
      }
    }
    for (let y = 0; y < H; y++) {
      let x0 = -1; const row = y * W;
      for (let x = 0; x <= W; x++) {
        const v = x < W && (bin[row + x] || (y > 0 && y < H - 1 && bin[row - W + x] && bin[row + W + x]));
        if (v && x0 < 0) x0 = x;
        if (!v && x0 >= 0) { if (x - x0 >= LH) for (let k = x0; k < x; k++) out[row + k] = 0; x0 = -1; }
      }
    }
    return out;
  }

  // ---------- connected components ----------
  function components(bin, W, H) {
    let ones = 0; for (let i = 0; i < W * H; i++) ones += bin[i];
    const lab = new Uint8Array(W * H), comps = [];
    const stack = new Int32Array(Math.max(16, ones));
    let id = 0;
    for (let i = 0; i < W * H; i++) {
      if (!bin[i] || lab[i]) continue;
      id++; let sp = 0; stack[sp++] = i; lab[i] = 1;
      let minx = W, miny = H, maxx = 0, maxy = 0, area = 0;
      while (sp) {
        const p = stack[--sp], x = p % W, y = (p / W) | 0; area++;
        if (x < minx) minx = x; if (x > maxx) maxx = x; if (y < miny) miny = y; if (y > maxy) maxy = y;
        if (x > 0 && y > 0 && x < W - 1 && y < H - 1) {
          for (let q = p - W - 1, t = 0; t < 3; t++, q += W) {
            if (bin[q] && !lab[q]) { lab[q] = 1; stack[sp++] = q; }
            if (bin[q + 1] && !lab[q + 1]) { lab[q + 1] = 1; stack[sp++] = q + 1; }
            if (bin[q + 2] && !lab[q + 2]) { lab[q + 2] = 1; stack[sp++] = q + 2; }
          }
        } else for (let dy = -1; dy <= 1; dy++) {
          const yy = y + dy; if (yy < 0 || yy >= H) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx; if (xx < 0 || xx >= W) continue;
            const q = yy * W + xx; if (bin[q] && !lab[q]) { lab[q] = 1; stack[sp++] = q; }
          }
        }
      }
      comps.push({ id, minx, miny, maxx, maxy, area, w: maxx - minx + 1, h: maxy - miny + 1 });
    }
    return comps;
  }

  // circle outline score: fraction of angles where a dark pixel lies on the circle band
  const CA = new Float64Array(40), SA = new Float64Array(40), CF = []; for (let k = 0; k < 40; k++) { const a = k * 2 * Math.PI / 40; CA[k] = Math.cos(a); SA[k] = Math.sin(a); } for (let f = 0.7; f <= 1.12; f += 0.07) CF.push(f);
  function circleScore(bin, W, H, cx, cy, rx, ry) {
    if (ry === undefined) ry = rx;
    const n = 40; let hit = 0;
    for (let k = 0; k < n; k++) {
      const ca = CA[k], sa = SA[k];
      let ok = false;
      for (let i = 0; i < CF.length && !ok; i++) {
        const f = CF[i];
        const x = Math.round(cx + ca * rx * f), y = Math.round(cy + sa * ry * f);
        if (x >= 0 && y >= 0 && x < W && y < H && bin[y * W + x]) ok = true;
      }
      if (ok) hit++;
    }
    return hit / n;
  }

  // darkness just outside the ring (1.5x radius). Printed bars and dark patches are dark there too; real bubbles sit on paper.
  function outerDark(bin, W, H, cx, cy, rx, ry) {
    const n = 32; let hit = 0, c = 0;
    for (let k = 0; k < n; k++) {
      const a = k * 2 * Math.PI / n, x = Math.round(cx + Math.cos(a) * rx * 1.55), y = Math.round(cy + Math.sin(a) * ry * 1.55);
      if (x < 0 || y < 0 || x >= W || y >= H) continue; c++; if (bin[y * W + x]) hit++;
    }
    return c ? hit / c : 1;
  }

  // ---------- union find ----------
  function UF(n) { const p = new Int32Array(n); for (let i = 0; i < n; i++) p[i] = i; const f = x => { while (p[x] !== x) { p[x] = p[p[x]]; x = p[x]; } return x; }; return { find: f, union: (a, b) => { a = f(a); b = f(b); if (a !== b) p[b] = a; } }; }

  function fitLine(ts, vs) { // v = a + b t
    const n = ts.length; if (n === 1) return { a: vs[0], b: 0 };
    let st = 0, sv = 0, stt = 0, stv = 0;
    for (let i = 0; i < n; i++) { st += ts[i]; sv += vs[i]; stt += ts[i] * ts[i]; stv += ts[i] * vs[i]; }
    const den = n * stt - st * st; if (Math.abs(den) < 1e-9) return { a: sv / n, b: 0 };
    const b = (n * stv - st * sv) / den; return { a: (sv - b * st) / n, b };
  }
  function fitQuad(ts, vs) { // v = a + b t + c t^2 (falls back to line)
    const n = ts.length; if (n < 6) { const l = fitLine(ts, vs); return t => l.a + l.b * t; }
    const t0 = median(ts);
    let S = [0, 0, 0, 0, 0], T = [0, 0, 0];
    for (let i = 0; i < n; i++) { const t = (ts[i] - t0) / 100; let p = 1; for (let k = 0; k < 5; k++) { S[k] += p; if (k < 3) T[k] += p * vs[i]; p *= t; } }
    const M = [[S[0], S[1], S[2]], [S[1], S[2], S[3]], [S[2], S[3], S[4]]];
    const det = m => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
    const D = det(M); if (Math.abs(D) < 1e-9) { const l = fitLine(ts, vs); return t => l.a + l.b * t; }
    const sol = [0, 1, 2].map(c => { const m = M.map((row, r) => row.map((v, k) => k === c ? T[r] : v)); return det(m) / D; });
    return t => { const u = (t - t0) / 100; return sol[0] + sol[1] * u + sol[2] * u * u; };
  }

  // ---------- main ----------
  function analyze(img, opts) {
    opts = Object.assign({ options: 4, markT: 0.45, emptyT: 0.2, lenientT: 0.28 }, opts || {});
    const nOpt = opts.options;
    let RXg = 1, RYg = 1;   // bubble size of the family being read (for innerKind)
    // the same photo read again (another saved design to try): the cleaned image and the bubbles found are reused
    const ck = opts._cache && opts._ckey ? opts._ckey + '|' + nOpt : null, hit = ck ? opts._cache.get(ck) : null;
    let { W, H, wb, bin, dr, dk } = hit || prep(img);

    const minS = Math.max(5, Math.round(Math.min(W, H) / 170)), maxS = Math.round(Math.min(W, H) / 12);
    const cands = [];
    if (hit) cands.push(...hit.cands.map(c => Object.assign({}, c)));
    else {
    const extract = (bin) => {
    const comps = components(removeLines(bin, W, H), W, H);
    // a) isolated round/oval bubbles
    for (const c of comps) {
      if (c.w < minS || c.h < minS || c.w > maxS || c.h > maxS) continue;
      const as = c.w / c.h; if (as < 0.6 || as > 1.7) continue;
      const cx = (c.minx + c.maxx) / 2, cy = (c.miny + c.maxy) / 2;
      const sc = circleScore(bin, W, H, cx, cy, c.w / 2, c.h / 2);
      if (sc >= 0.8 && outerDark(bin, W, H, cx, cy, c.w / 2, c.h / 2) < 0.6) cands.push({ x: cx, y: cy, rx: c.w / 2, ry: c.h / 2, sc });
    }
    // b) touching bubbles printed side by side merge into one wide strip: split them
    const strips = comps.filter(c => c.h >= minS && c.h <= maxS && c.w / c.h >= 1.8 && c.w / c.h <= 10 && c.w <= maxS * 6);
    { const left = strips.slice(); const fam = [];
      for (let it = 0; it < 4 && left.length >= 8; it++) {
        const hm = modeOf(left.map(c => c.h), 0.1);
        const mem = left.filter(c => Math.abs(c.h - hm) <= hm * 0.15);
        for (const m of mem) left.splice(left.indexOf(m), 1);
        if (mem.length >= 8) fam.push({ hm, mem });
      }
      for (const { hm, mem } of fam) {
        const wm = modeOf(mem.map(c => c.w), 0.05);
        // bubble width: the unit whose integer multiples best explain the strip widths
        let unit = 0, ue = 1e9;
        for (let u = hm * 0.85; u <= hm * 1.75; u += 0.25) {
          let e = 0; for (const c of mem) { const q = c.w / u, fr = q - Math.floor(q); e += Math.min(fr, 1 - fr) + (q < 1.5 ? 0.5 : 0); }
          e = e / mem.length + 0.12 * Math.abs(u / hm - 1.2) - (Math.round(wm / u) === nOpt ? 0.08 : 0);
          if (e < ue) { ue = e; unit = u; }
        }
        if (opts.dbg) (opts.dbg.fam = opts.dbg.fam || []).push({ hm, n: mem.length, wm, unit: Math.round(unit * 10) / 10 });
        for (const c of strips) {
          if (Math.abs(c.h - hm) > hm * 0.3) continue;
          const us = unit * c.h / hm; // perspective: smaller rows have narrower bubbles
          const k = Math.round(c.w / us); if (k < 2 || k > 8 || Math.abs(c.w / k / us - 1) > 0.12) continue;
          const bw = c.w / k, cy = (c.miny + c.maxy) / 2;
          for (let t = 0; t < k; t++) {
            const cx = c.minx + (t + 0.5) * bw;
            const sc = circleScore(bin, W, H, cx, cy, bw / 2, c.h / 2);
            if (sc >= 0.78 && outerDark(bin, W, H, cx, cy, bw / 2, c.h / 2) < 0.6) cands.push({ x: cx, y: cy, rx: bw / 2, ry: c.h / 2, sc, split: true });
          }
        }
      } }
    };
    extract(bin);
    // a second, stricter pass separates bubbles that blur or low contrast glued together
    { const b2 = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) b2[i] = dk[i] > 84 ? 1 : 0; extract(b2); }
    // dotted / dashed rings fall apart into dots: close small gaps (only when the rings found so far are few)
    const filledFrac = cands.length ? cands.filter(c => dk[Math.round(c.y) * W + Math.round(c.x)] > 140).length / cands.length : 0;
    if (cands.length < 60 || filledFrac > 0.5) {   // few rings, or nearly all found shapes are filled marks: the empty rings are not solid lines
      const k = Math.max(1, Math.round(Math.min(W, H) / 700)), b3 = new Uint8Array(W * H);
      for (let y = 0; y < H; y++) { const row = y * W; for (let x = 0; x < W; x++) { if (!bin[row + x]) continue; for (let dy = -k; dy <= k; dy++) { const yy = y + dy; if (yy < 0 || yy >= H) continue; for (let dx = -k; dx <= k; dx++) { const xx = x + dx; if (xx >= 0 && xx < W) b3[yy * W + xx] = 1; } } } }
      const n0 = cands.length; extract(b3);
      if (cands.length > Math.max(30, n0 * 2)) bin = b3;   // a dotted design: read rings on the closed image from here on
    }
    { // de-duplicate (same bubble found twice)
      cands.sort((a, b) => b.sc - a.sc); const keep = [];
      for (const c of cands) if (!keep.some(k => Math.abs(k.x - c.x) < Math.min(k.rx, c.rx) * 0.6 && Math.abs(k.y - c.y) < Math.min(k.ry, c.ry) * 0.6)) keep.push(c);
      cands.length = 0; cands.push(...keep); }
    if (ck) { if (opts._cache.size >= 4) opts._cache.delete(opts._cache.keys().next().value); opts._cache.set(ck, { W, H, wb, bin, dr, dk, cands: cands.map(c => Object.assign({}, c)) }); }
    }
    if (opts.dbg) opts.dbg.cands = cands.map(c => [Math.round(c.x), Math.round(c.y), Math.round(c.rx * 10) / 10, Math.round(c.ry * 10) / 10, c.split ? 1 : 0]);
    if (cands.length < nOpt * 5) return { ok: false, error: 'No bubbles found. Take a clear, straight photo.' };

    // different bubble families can exist (roll-number grid, set code, answers): try each size family
    const sizes = cands.map(c => c.rx + c.ry);
    const peaks = [];
    { const used = new Array(cands.length).fill(false);
      for (let it = 0; it < 4; it++) {
        const free = sizes.filter((_, k) => !used[k]); if (free.length < nOpt * 5) break;
        const pk = modeOf(free, 0.1); let cnt = 0;
        sizes.forEach((v, k) => { if (!used[k] && Math.abs(v - pk) <= pk * 0.22) { used[k] = true; cnt++; } });
        if (cnt >= nOpt * 5) peaks.push(pk);
      } }
    let best = null;
    for (const pk of peaks) {
      const g = gridFrom(cands.filter(c => Math.abs(c.rx + c.ry - pk) <= pk * 0.25));
      if (opts.dbg) (opts.dbg.peaks = opts.dbg.peaks || []).push({ pk, n: cands.filter(c => Math.abs(c.rx + c.ry - pk) <= pk * 0.25).length, tot: g && g.total, blocks: g && g.blocks.map(b => b.rows.length) });
      if (g && opts.expect && g.blocks.map(b => b.rows.length).join('+') === opts.expect) { best = g; break; }
      if (g && (!best || g.total > best.total)) best = g;
    }
    if (!best) return { ok: false, error: 'Answer columns not found. Fit the whole sheet in the frame.' };
    const { px, py, RX, RY, angle } = best;
    const R = RY;
    if (Math.min(RX, RY) < 7) return { ok: false, tooSmall: true, error: 'Photo is too far away or too small. Move closer so the sheet fills the frame.' };
    let good = best.blocks, synthCount = 0;
    if (opts.expect && good.map(b => b.rows.length).join('+') !== opts.expect) {
      const fixed = completeBlocks(good, opts.expect.split('+').map(Number));
      if (fixed) { good = fixed; synthCount = fixed.filter(b => b.synth).length; }
    }

    // Rebuild answer blocks that were not detected, using the sheet layout learned earlier and the blocks that were found.
    // Only accepted when the printed rings are clearly present at every predicted position.
    function completeBlocks(found, E) {
      if (found.length >= E.length || found.length < 1) return null;
      const info = found.map(b => {
        const r0 = b.rows[0].bubbles, step = Math.hypot(r0[r0.length - 1].x - r0[0].x, r0[r0.length - 1].y - r0[0].y) / (nOpt - 1);
        return { b, n: b.rows.length, ax: median(b.rows.map(r => r.bubbles[0].x)), step };
      }).sort((a, c) => a.ax - c.ax);
      const step = median(info.map(i => i.step));
      let unit = null; // distance between neighbouring blocks, in option steps
      if (info.length >= 2) { const gs = []; for (let k = 1; k < info.length; k++) gs.push((info[k].ax - info[k - 1].ax) / step); const mn = Math.min(...gs); unit = median(gs.filter(g => g < mn * 1.35)); }
      // slot index of every found block
      const slotsOf = u => { const sl = [0]; for (let k = 1; k < info.length; k++) sl.push(sl[k - 1] + Math.max(1, Math.round((info[k].ax - info[k - 1].ax) / step / u))); return sl; };
      const options = [];
      const tryUnits = unit ? [unit] : [];
      if (!unit) { return null; }
      for (const u of tryUnits) {
        const sl = slotsOf(u), span = sl[sl.length - 1] + 1, extra = E.length - span;
        if (extra < 0) continue;
        for (let lead = 0; lead <= extra; lead++) {
          const ok = info.every((it, k) => E[sl[k] + lead] === it.n);
          if (ok) options.push({ u, sl: sl.map(v => v + lead) });
        }
      }
      if (!options.length) return null;
      const build = (opt) => {
        const bySlot = new Array(E.length).fill(null);
        opt.sl.forEach((v, k) => { bySlot[v] = info[k].b; });
        // fill missing slots one at a time, always next to a block we already have (found or rebuilt)
        for (let guard = 0; guard < E.length; guard++) {
          let slot = -1, refSlot = -1;
          for (let k = 0; k < E.length && slot < 0; k++) if (!bySlot[k]) { if (k > 0 && bySlot[k - 1]) { slot = k; refSlot = k - 1; } else if (k + 1 < E.length && bySlot[k + 1]) { slot = k; refSlot = k + 1; } }
          if (slot < 0) break;
          const ref = bySlot[refSlot], d = (slot - refSlot) * opt.u, n = E[slot], nr = ref.rows.length;
          const rows = []; let good = 0, tot = 0;
          for (let j = 0; j < n; j++) {
            const t = n === 1 ? 0 : j * (nr - 1) / (n - 1), i0 = Math.floor(t), i1 = Math.min(nr - 1, i0 + 1), f = t - i0;
            const A = ref.rows[i0].bubbles, Bq = ref.rows[i1].bubbles;
            const P = A.map((p, o) => ({ x: p.x * (1 - f) + Bq[o].x * f, y: p.y * (1 - f) + Bq[o].y * f }));
            const ux = (P[nOpt - 1].x - P[0].x) / (nOpt - 1), uy = (P[nOpt - 1].y - P[0].y) / (nOpt - 1);
            const bubbles = P.map(p => {
              const x = p.x + ux * d, y = p.y + uy * d; let bs = 0, bx = x, by = y;
              for (let oy = -0.45; oy <= 0.46; oy += 0.15) for (let ox = -0.45; ox <= 0.46; ox += 0.15) { const sc = circleScore(bin, W, H, x + ox * RX, y + oy * RY, RX, RY); if (sc > bs) { bs = sc; bx = x + ox * RX; by = y + oy * RY; } }
              tot++; if (bs >= 0.7) good++;
              return { x: bs >= 0.7 ? bx : x, y: bs >= 0.7 ? by : y, det: false, ev: bs };
            });
            // options are evenly spaced: straighten the row using the rings that were found
            const okb = bubbles.map((b, o) => ({ b, o })).filter(z => z.b.ev >= 0.7);
            if (okb.length >= 2) {
              const lx = fitLine(okb.map(z => z.o), okb.map(z => z.b.x)), ly = fitLine(okb.map(z => z.o), okb.map(z => z.b.y));
              bubbles.forEach((b, o) => { b.x = lx.a + lx.b * o; b.y = ly.a + ly.b * o; });
            }
            rows.push({ u: bubbles[0].y, bubbles, sup: okb.length });
          }
          if (opts.dbg) (opts.dbg.syn = opts.dbg.syn || []).push({ slot, refSlot, frac: Math.round(100 * good / tot), weakRows: rows.filter(r => r.sup < nOpt - 1).length, lead: opt.sl[0] });
          if (good / tot < 0.85 || rows.some(r => r.sup < nOpt - 1)) return null;
          for (let j = 1; j < rows.length; j++) if (rows[j].bubbles[0].y - rows[j - 1].bubbles[0].y <= 0) return null;
          // the rebuilt block's own option spacing must match the sheet's
          const sp = median(rows.map(r => Math.hypot(r.bubbles[nOpt - 1].x - r.bubbles[0].x, r.bubbles[nOpt - 1].y - r.bubbles[0].y) / (nOpt - 1)));
          if (Math.abs(sp / step - 1) > 0.15) return null;
          bySlot[slot] = { xm: median(rows.map(r => r.bubbles[0].x)), rows, consistent: true, synth: true };
        }
        return bySlot.every(Boolean) ? { blocks: bySlot } : null;
      };
      const built = options.map(build).filter(Boolean);
      if (built.length !== 1) return null; // ambiguous or not found: let the sheet be rejected
      return built[0].blocks;
    }

    // What is printed inside the empty bubbles of a block? Answer blocks repeat the same letter down a column (A A A…, B B B…);
    // roll-number grids repeat the same digit across a row (0 0 0…, 1 1 1…). Returns 'grid' for the second kind.
    function innerKind(b) {
      const feat = patt;
      const F = b.rows.map(r => r.bubbles.map(q => feat(q.x, q.y)));
      const empty = f => f.raw < 0.35;                   // skip filled bubbles
      const dist = (p, q) => { let d = 0; for (let k = 0; k < p.length; k++) d += Math.abs(p[k] - q[k]); return d / p.length; };
      const colD = [], rowD = [];
      for (let i = 0; i + 1 < F.length; i++) for (let o = 0; o < nOpt; o++) if (empty(F[i][o]) && empty(F[i + 1][o])) colD.push(dist(F[i][o], F[i + 1][o]));
      for (let i = 0; i < F.length; i++) for (let o = 0; o + 1 < nOpt; o++) if (empty(F[i][o]) && empty(F[i][o + 1])) rowD.push(dist(F[i][o], F[i][o + 1]));
      if (colD.length < 4 || rowD.length < 4) return 'answers';
      const cd = median(colD), rd = median(rowD);
      b.cdrd = [Math.round(cd * 1000), Math.round(rd * 1000)];
      return rd < cd * 0.6 && cd > 0.03 ? 'grid' : 'answers';
    }
    // 5x5 darkness pattern inside a bubble, minus its mean (row shading or paper tone don't matter); .raw = mean darkness
    function patt(x, y) { const f = []; const rx = RXg * 0.62, ry = RYg * 0.62, G = 5;
        for (let gy = 0; gy < G; gy++) for (let gx = 0; gx < G; gx++) { let s = 0, c = 0;
          const ya = y - ry + 2 * ry * gy / G, yb = y - ry + 2 * ry * (gy + 1) / G, xa = x - rx + 2 * rx * gx / G, xb = x - rx + 2 * rx * (gx + 1) / G;
          for (let yy = Math.floor(ya); yy < yb; yy++) for (let xx = Math.floor(xa); xx < xb; xx++) { if (xx >= 0 && yy >= 0 && xx < W && yy < H) { s += dk[yy * W + xx]; c++; } }
          f.push(c ? s / c / 255 : 0); }
        const m = f.reduce((a, v) => a + v, 0) / f.length, out = f.map(v => v - m); out.raw = m;
        return out; }
    // how much the printed content changes going down a column: option columns repeat (A A A…), question numbers change (41 42 43…)
    function pdist(p, q) { let d = 0; for (let k = 0; k < p.length; k++) d += Math.abs(p[k] - q[k]); return d / p.length; }
    function colChange(c) {
      if (c.chg !== undefined) return c.chg;
      const P = c.pts.map(q => patt(q.x, q.y)), d = [];
      for (let k = 1; k < P.length; k++) if (P[k].raw < 0.35 && P[k - 1].raw < 0.35) d.push(pdist(P[k], P[k - 1]));
      return (c.chg = d.length >= 3 ? median(d) : NaN);   // NaN: not enough empty bubbles to tell
    }
    function gridFrom(pts) {
      if (pts.length < nOpt * 5) return null;
      const RX = median(pts.map(p => p.rx)), RY = median(pts.map(p => p.ry)); RXg = RX; RYg = RY;
      const sx = RX * 2, sy = RY * 2;
      const hd = [], vd = [];
      for (const p of pts) {
        let bh = 1e9, bv = 1e9;
        for (const q of pts) {
          if (q === p) continue;
          const dx = q.x - p.x, dy = q.y - p.y;
          if (dx > sx * 0.75 && Math.abs(dy) < sy * 0.5 && dx < bh) bh = dx;
          if (dy > sy * 0.8 && Math.abs(dx) < sx * 0.5 && dy < bv) bv = dy;
        }
        if (bh < sx * 4) hd.push(bh); if (bv < sy * 4) vd.push(bv);
      }
      const px = median(hd), py = median(vd);
      if (!px || !py) return null;
      const angs = [];
      for (const p of pts) for (const q of pts) { const dx = q.x - p.x, dy = q.y - p.y; if (dx > sx * 0.75 && dx < sx * 2.2 && Math.abs(dy) < dx * 0.45) angs.push(Math.atan2(dy, dx)); }
      const angle = median(angs) * 180 / Math.PI;
      // columns via vertical chaining
      pts = pts.slice().sort((a, b) => a.y - b.y);
      const n = pts.length, uf = UF(n);
      for (let i = 0; i < n; i++) {
        let bi = -1, bd = 1e9;
        for (let j = i + 1; j < n; j++) {
          const dy = pts[j].y - pts[i].y; if (dy > py * 2.6) break;
          if (dy < py * 0.6) continue;
          const dx = Math.abs(pts[j].x - pts[i].x);
          if (dx > px * 0.3) continue;
          const d = dx * 2 + dy; if (d < bd) { bd = d; bi = j; }
        }
        if (bi >= 0) uf.union(i, bi);
      }
      const groups = new Map();
      for (let i = 0; i < n; i++) { const r = uf.find(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(pts[i]); }
      const mk = g => { g.sort((a, b) => a.y - b.y); return { pts: g, xm: median(g.map(p => p.x)), y0: g[0].y, y1: g[g.length - 1].y, fx: fitQuad(g.map(p => p.y), g.map(p => p.x)) }; };
      // split a chain where it jumps much further than its own row step (two grids one above the other, or a gap of missing rows);
      // the merge step below joins the pieces again only when the gap really belongs to the same column
      const pieces = [];
      for (const g0 of groups.values()) {
        const g = g0.slice().sort((a, b) => a.y - b.y);
        const st = []; for (let k = 1; k < g.length; k++) st.push(g[k].y - g[k - 1].y);
        const ms = st.length >= 3 ? median(st) : 0;
        let cur = [g[0]];
        for (let k = 1; k < g.length; k++) { if (ms && st[k - 1] > ms * 1.7) { pieces.push(cur); cur = []; } cur.push(g[k]); }
        pieces.push(cur);
      }
      let cols = pieces.filter(g => g.length >= 4).map(mk);
      cols.sort((a, b) => a.xm - b.xm);
      let merged = true, nid = 0;
      cols.forEach(c => { c.id = nid++; });
      const noMerge = new Set();   // pairs already checked and refused (the checks below are costly)
      while (merged) {
        merged = false;
        outer: for (let i = 0; i < cols.length; i++) for (let j = i + 1; j < cols.length; j++) {
          const a = cols[i], b = cols[j], key = Math.min(a.id, b.id) * 100000 + Math.max(a.id, b.id);
          if (noMerge.has(key)) continue;
          noMerge.add(key);   // removed again below if they merge (merged columns get a new id anyway)
          const overlap = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
          if (overlap > py * 0.5) continue;
          const ref = a.pts.length >= b.pts.length ? a : b, oth = ref === a ? b : a;
          const pitch = c => { const d = []; for (let k = 1; k < c.pts.length; k++) d.push(c.pts[k].y - c.pts[k - 1].y); return median(d); };
          const pa = pitch(a), pb = pitch(b), pm = Math.max(pa, pb), vgap = Math.max(a.y0, b.y0) - Math.min(a.y1, b.y1);
          if (a.pts.length >= 4 && b.pts.length >= 4 && Math.abs(pa - pb) > pm * 0.15) continue;   // a grid printed at another pitch is a different column
          const lf = fitLine(ref.pts.map(p => p.y), ref.pts.map(p => p.x));
          { // the rows missing between the two pieces must really be printed there (a gap between two grids has none)
            const up = a.y1 < b.y0 ? a : b, dn = up === a ? b : a, m = Math.round((dn.y0 - up.y1) / pm) - 1;
            // a slot counts if a printed ring is there, or a pen mark on paper (ticked / circled bubbles hide the ring)
            const ink = (x, y) => { let s = 0, c = 0; for (let yy = Math.round(y - RY * 0.8); yy <= y + RY * 0.8; yy += 2) for (let xx = Math.round(x - RX * 0.8); xx <= x + RX * 0.8; xx += 2) { if (xx >= 0 && yy >= 0 && xx < W && yy < H) { s += bin[yy * W + xx]; c++; } } return c ? s / c : 0; };
            if (m > 12) continue;
            // a column broken by pen marks has neighbours running straight through the gap; between two printed grids, all columns stop
            // (any column at the same row pitch counts: a shadow band across the photo can break a whole block, while the block next to it runs through)
            if (m > 0 && !cols.some(c => c !== a && c !== b && c.pts.length >= 6 && c.y0 < up.y1 + pm * 0.5 && c.y1 > dn.y0 - pm * 0.5 && (Math.abs(c.xm - (a.xm + b.xm) / 2) < px * 1.6 || Math.abs(pitch(c) / pm - 1) < 0.2))) continue;
            let good = 0;
            for (let t = 1; t <= m; t++) {
              const yy = up.y1 + (dn.y0 - up.y1) * t / (m + 1), xx = lf.a + lf.b * yy;
              let ok1 = false;
              for (let oy = -0.3; oy <= 0.31 && !ok1; oy += 0.15) for (let ox = -0.3; ox <= 0.31 && !ok1; ox += 0.15) {
                const X = xx + ox * RX, Y = yy + oy * RY, od = outerDark(bin, W, H, X, Y, RX, RY);
                if ((od < 0.5 && circleScore(bin, W, H, X, Y, RX, RY) >= 0.7) || (od < 0.6 && ink(X, Y) >= 0.3)) ok1 = true;
              }
              if (ok1) good++;
            }
            if (m >= 2 && good < m * 0.5) continue;   // (one missing row with neighbours running through it is enough evidence)
          }
          const err = median(oth.pts.map(p => Math.abs(lf.a + lf.b * p.y - p.x)));
          if (err > px * (overlap < -py ? 0.4 : 0.25)) continue;
          cols[i] = mk(a.pts.concat(b.pts)); cols[i].id = nid++; cols.splice(j, 1); merged = true; break outer;
        }
      }
      // drop off-column points (e.g. a wrongly split strip) and doubles on the same row
      cols = cols.map(c => {
        let p = c.pts.filter(q => Math.abs(q.x - c.fx(q.y)) <= px * 0.2);
        const out = [];
        for (const q of p) {
          const last = out[out.length - 1];
          if (last && q.y - last.y < py * 0.45) { if (Math.abs(q.x - c.fx(q.y)) < Math.abs(last.x - c.fx(last.y))) out[out.length - 1] = q; }
          else out.push(q);
        }
        return out.length >= 4 ? mk(out) : null;
      }).filter(Boolean);
      cols = cols.filter(c => c.pts.length >= 5).sort((a, b) => a.xm - b.xm);
      if (opts.dbg) (opts.dbg.cols = opts.dbg.cols || []).push(cols.map(c => [Math.round(c.xm), c.pts.length, Math.round(c.y0), Math.round(c.y1)]));
      // runs of evenly spaced columns -> answer blocks of exactly nOpt options
      const blocks = [];
      const nextOf = cols.map(() => -1), hasPrev = cols.map(() => false);
      cols.forEach((a, ia) => {
        let bj = -1, bg = 1e9;
        cols.forEach((c, ic) => {
          if (ic === ia) return;
          const overlap = Math.min(a.y1, c.y1) - Math.max(a.y0, c.y0);
          if (overlap <= py * 3 || overlap < 0.6 * Math.min(a.y1 - a.y0, c.y1 - c.y0)) return;
          const ym = (Math.max(a.y0, c.y0) + Math.min(a.y1, c.y1)) / 2, gap = c.fx(ym) - a.fx(ym);
          if (gap > px * 0.7 && gap < px * 1.35 && gap < bg) { bg = gap; bj = ic; }
        });
        nextOf[ia] = bj;
      });
      // keep a link only if it is also the nearest from the right side (mutual)
      cols.forEach((a, ia) => { const j = nextOf[ia]; if (j < 0) return; const left = cols.map((c, ic) => nextOf[ic] === j ? ic : -1).filter(v => v >= 0); if (left.length > 1) { const keep = left.reduce((p, q) => (cols[j].xm - cols[q].xm < cols[j].xm - cols[p].xm ? q : p)); left.forEach(v => { if (v !== keep) nextOf[v] = -1; }); } });
      cols.forEach((a, ia) => { if (nextOf[ia] >= 0) hasPrev[nextOf[ia]] = true; });
      const runs = [];
      cols.forEach((a, ia) => { if (hasPrev[ia]) return; const run = [a]; let j = nextOf[ia], guard = 0; while (j >= 0 && guard++ < 60) { run.push(cols[j]); j = nextOf[j]; } runs.push(run); });
      for (const run of runs) {
        if (run.length < nOpt) continue;
        if (run.length === nOpt) {
          // even a run of exactly nOpt columns must be evenly spaced and hold no question-number column
          // (else a missed option column plus the numbers would shift every answer by one)
          const gx0 = (p, c) => { const ym = (Math.max(p.y0, c.y0) + Math.min(p.y1, c.y1)) / 2; return c.fx(ym) - p.fx(ym); };
          const g0 = []; for (let k = 1; k < run.length; k++) g0.push(gx0(run[k - 1], run[k]));
          const gm0 = median(g0), ch0 = run.map(colChange), kn0 = ch0.filter(v => !isNaN(v)), cm0 = median(kn0);
          if (g0.every(v => Math.abs(v - gm0) / gm0 <= (nOpt > 2 ? 0.12 : 0.25)) && !(kn0.length >= nOpt && ch0.some(v => v > Math.max(0.03, cm0 * 2.2)))) blocks.push(run);
          continue;
        }
        // a longer run: printed question numbers joined, or two blocks close together. Take windows of nOpt
        // evenly spaced columns whose spacing clearly differs from the column just outside them.
        // A long even run (a name grid A–Z, roll digits) has no such window and is skipped.
        const gx = (p, c) => { const ym = (Math.max(p.y0, c.y0) + Math.min(p.y1, c.y1)) / 2; return c.fx(ym) - p.fx(ym); };
        const gaps = []; for (let k = 1; k < run.length; k++) gaps.push(gx(run[k - 1], run[k]));
        const chg = run.map(colChange), known = chg.filter(v => !isNaN(v)), chgM = median(known);
        const numberLike = run.map((c, k) => known.length >= nOpt && chg[k] > Math.max(0.03, chgM * 2.2));
        for (let s0 = 0; s0 + nOpt <= run.length; s0++) {
          if (numberLike.slice(s0, s0 + nOpt).some(Boolean)) continue;
          const g = gaps.slice(s0, s0 + nOpt - 1), gm = median(g);
          if (g.some(v => Math.abs(v - gm) / gm > (nOpt > 2 ? 0.09 : 0.2))) continue;
          const lOk = s0 === 0 || Math.abs(gaps[s0 - 1] - gm) / gm > 0.15, rOk = s0 + nOpt === run.length || Math.abs(gaps[s0 + nOpt - 1] - gm) / gm > 0.15;
          if (lOk && rOk) { blocks.push(run.slice(s0, s0 + nOpt)); s0 += nOpt - 1; }
        }
      }
      if (!blocks.length) return null;
      // rotation from the column directions (works even when bubbles were split out of touching strips)
      const sl = cols.filter(c => c.pts.length >= 6).map(c => fitLine(c.pts.map(p => p.y), c.pts.map(p => p.x)).b);
      const angleC = sl.length >= 3 ? -Math.atan(median(sl)) * 180 / Math.PI : angle;
      let info = blocks.map(cs => buildBlock(cs, px, py, RX, RY, bin, W, H)).filter(b => b.rows.length >= 3);
      if (opts.dbg) (opts.dbg.runs = opts.dbg.runs || []).push({ px: Math.round(px), py: Math.round(py), runs: runs.map(r => r.map(c => Math.round(c.xm) + ':' + (isNaN(colChange(c)) ? '-' : Math.round(colChange(c) * 1000)) + ':' + c.pts.length)), blocks: info.map(b => [Math.round(b.xm), b.rows.length, Math.round(b.rows[0].u)]) });
      if (!info.length) return null;
      // shape of a block: option spacing, row pitch, and what is printed inside its empty bubbles
      info.forEach(b => {
        b.top = median(b.rows[0].bubbles.map(q => q.y)); b.bot = median(b.rows[b.rows.length - 1].bubbles.map(q => q.y));
        b.osp = median(b.rows.map(r => Math.hypot(r.bubbles[nOpt - 1].x - r.bubbles[0].x, r.bubbles[nOpt - 1].y - r.bubbles[0].y) / (nOpt - 1)));
        b.pit = b.rows.length > 1 ? (b.bot - b.top) / (b.rows.length - 1) : py;
        b.kind = innerKind(b);
      });
      // how the student marked it: answer blocks have one mark per row, roll grids one mark per column
      info.forEach(b => {
        const V = b.rows.map(r => r.bubbles.map(q => fillValue(dr, W, H, q.x, q.y, RX, RY)));
        const all = V.flat(), base = pct(all, 0.3), hi = base + Math.max(0.18, (pct(all, 0.95) - base) * 0.45);
        const rowsOne = V.filter(r => r.filter(v => v >= hi).length === 1).length, marks = all.filter(v => v >= hi).length;
        const colsOne = [...Array(nOpt).keys()].filter(o => V.filter(r => r[o] >= hi).length === 1).length;
        b.rowFrac = rowsOne / b.rows.length;
        b.rollLike = marks >= 2 && marks <= nOpt + 1 && colsOne >= Math.min(nOpt, marks) - 1 && b.rowFrac < 0.5;
      });
      const notAns = b => b.kind === 'grid' || b.rollLike;
      // families of blocks printed alike (same option spacing and row pitch); a tier = alike blocks whose tops line up
      const alike = (a, b) => Math.abs(a.osp / b.osp - 1) < 0.1 && Math.abs(a.pit / b.pit - 1) < 0.12;
      const sameTier = (a, b) => Math.abs(a.top - b.top) <= Math.min(a.pit, b.pit) * 0.6;   // (row pitch may differ: a shorter last block can be spread out)
      const tierOf = b0 => { // grow left and right from b0, neighbour by neighbour (a tilted photo drifts slowly)
        const grp = [b0]; let grew = true;
        while (grew) { grew = false; for (const b of info) if (!grp.includes(b) && Math.abs(b.osp / b0.osp - 1) < 0.1 && grp.some(c => sameTier(b, c) && Math.abs(b.xm - c.xm) < c.osp * (nOpt + 4) * 2.2)) { grp.push(b); grew = true; } }
        return grp;
      };
      let bestG = null;
      for (const b0 of info) {
        const grp = tierOf(b0); if (grp.every(notAns)) continue;
        const tot = grp.reduce((t, b) => t + b.rows.length, 0);
        if (!bestG || tot > bestG.tot) bestG = { grp, tot };
      }
      if (!bestG) return null;
      const ans = info.filter(b => !notAns(b));
      const chosen = bestG.grp.slice(), ref = bestG.grp[0];
      const mainRows = median(bestG.grp.map(b => b.rows.length)), mainTop = Math.min(...bestG.grp.map(b => b.top));
      // more tiers of answer blocks printed alike (e.g. 3 blocks, then 2 more under them). Above the main tier only
      // when they also look answered row by row (roll numbers usually sit above the answers).
      for (const b of ans) {
        if (chosen.includes(b) || !alike(b, ref) || notAns(b)) continue;
        if (chosen.some(c => b.top <= c.bot + py * 0.5 && b.bot >= c.top - py * 0.5 && Math.abs(b.xm - c.xm) < ref.osp * nOpt)) continue;
        if (b.top < mainTop && !(b.rowFrac >= 0.5 && b.rows.length === mainRows)) continue;
        if (chosen.some(c => Math.abs(b.xm - c.xm) < ref.osp * 1.5 && Math.min(Math.abs(b.top - c.bot), Math.abs(c.top - b.bot)) < ref.pit * 2.5)) continue;
        chosen.push(b);
      }
      // reading order: tier by tier (top to bottom), left to right inside a tier
      const tiersOut = [];
      for (const b of chosen) { const t = tiersOut.find(t => t.some(c => sameTier(c, b) || (Math.min(c.bot, b.bot) - Math.max(c.top, b.top)) > 0.6 * Math.min(c.bot - c.top, b.bot - b.top))); if (t) t.push(b); else tiersOut.push([b]); }
      tiersOut.sort((p, q) => median(p.map(b => b.top)) - median(q.map(b => b.top)));
      const blocksOut = tiersOut.flatMap(t => t.sort((a, b) => a.xm - b.xm));
      if (opts.dbg) opts.dbg.kinds = info.map(b => [Math.round(b.xm), Math.round(b.top), b.rows.length, b.kind, b.cdrd, Math.round(b.rowFrac * 100), b.rollLike, Math.round(b.osp * 10) / 10, Math.round(b.pit * 10) / 10]);
      return { blocks: blocksOut, total: blocksOut.reduce((t, b) => t + b.rows.length, 0), px, py, RX, RY, angle: angleC };
    }

    // fill measurement
    const all = [];
    for (const b of good) for (const row of b.rows) for (const bub of row.bubbles) { bub.v = fillValue(dr, W, H, bub.x, bub.y, RX, RY); bub.wl = whiteAt(wb, bub.x, bub.y); all.push(bub.v); }
    const e = pct(all, 0.3);
    // local empty baseline: per block & option column, from neighbouring rows' bubbles that are NOT the row's dominant mark
    for (const b of good) {
      const nr = b.rows.length;
      for (const row of b.rows) for (const q of row.bubbles) {
        const others = row.bubbles.filter(o => o !== q).map(o => o.v);
        q.dom = q.v - median(others) > 0.22;
      }
      for (let ci = 0; ci < nOpt; ci++) for (let r = 0; r < nr; r++) {
        const vals = [];
        for (let k = Math.max(0, r - 6); k <= Math.min(nr - 1, r + 6); k++) if (k !== r && !b.rows[k].bubbles[ci].dom) vals.push(b.rows[k].bubbles[ci].v);
        b.rows[r].bubbles[ci].base = vals.length >= 3 ? median(vals) : e;
      }
    }
    const tops = [];
    for (const b of good) for (const row of b.rows) tops.push(Math.max(...row.bubbles.map(q => q.v - q.base)));
    const strong = tops.filter(t => t > 0.25);
    const f = strong.length >= 3 ? pct(strong, 0.6) : 0.5;
    const scale = Math.max(0.2, f);

    const wlMed = median(good.flatMap(b => b.rows.flatMap(r => r.bubbles.map(q => q.wl))));
    const questions = [];
    let qn = opts.startNumber || 1;
    for (const b of good) for (const row of b.rows) {
      const s = row.bubbles.map(q => Math.max(0, (q.v - q.base) / scale));
      row.bubbles.forEach((q, k) => q.s = s[k]);
      row.dim = Math.min(...row.bubbles.map(q => q.wl)) < wlMed * 0.72;
      questions.push(classify(qn++, s, opts, row));
    }
    let minx = W, miny = H, maxx = 0, maxy = 0;
    for (const b of good) for (const row of b.rows) for (const q of row.bubbles) { minx = Math.min(minx, q.x - R); maxx = Math.max(maxx, q.x + R); miny = Math.min(miny, q.y - R); maxy = Math.max(maxy, q.y + R); }
    const consistent = good.every(b => b.consistent);
    // ink above vs below the grid: header (name etc.) should be above
    const inkIn = (y0, y1) => { let s = 0, c = 0; for (let y = Math.max(0, Math.floor(y0)); y < Math.min(H, y1); y += 3) for (let x = Math.max(0, Math.floor(minx)); x < Math.min(W, maxx); x += 3) { s += bin[y * W + x]; c++; } return c ? s / c : 0; };
    const gh = maxy - miny;
    const headerAbove = inkIn(miny - gh * 0.25, miny - R) >= inkIn(maxy + R, maxy + gh * 0.25) * 0.8;
    return { ok: true, synth: synthCount, W, H, R, RX, RY, px, py, angle, consistent, headerAbove, questions, gridBox: { x: minx, y: miny, w: maxx - minx, h: maxy - miny }, blocks: good.map(b => b.rows.length), bdbg: good.map(b => b.dbg), stats: { empty: e, full: f, cands: cands.length } };
  }

  function buildBlock(cs, px, pyG, RX, RY, bin, W, H) {
    const nOpt = cs.length, R = RY;
    // this block's own row pitch (blocks can have wider row spacing)
    const stp = []; for (const c of cs) for (let k = 1; k < c.pts.length; k++) { const d = c.pts[k].y - c.pts[k - 1].y; if (d > pyG * 0.6 && d < pyG * 2.6) stp.push(d); }
    const py0 = stp.length >= 4 ? median(stp) : pyG;
    const py = py0;
    const evidence = (x, y) => {
      let best = { sc: 0, x, y };
      for (let dy = -0.3; dy <= 0.31; dy += 0.15) for (let dx = -0.3; dx <= 0.31; dx += 0.15) {
        const xx = x + dx * RX, yy = y + dy * RY;
        let sc = circleScore(bin, W, H, xx, yy, RX, RY), od = 0;
        if (sc > best.sc + 1e-9) { od = outerDark(bin, W, H, xx, yy, RX, RY); if (od > 0.6) sc = 0; }
        if (sc > best.sc + 1e-9) best = { sc, x: xx, y: yy, od };
      }
      return best;
    };
    // 1) each column -> ordered sequence with internal gaps filled and ends extended
    const seqs = cs.map(c => {
      const P = c.pts.map(p => ({ x: p.x, y: p.y, det: true }));
      const steps = []; for (let k = 1; k < P.length; k++) { const d = P[k].y - P[k - 1].y; if (d < py * 1.4) steps.push(d); }
      const lp = steps.length >= 3 ? median(steps) : py;
      const out = [P[0]];
      for (let k = 1; k < P.length; k++) {
        const a = P[k - 1], b = P[k], m = Math.round((b.y - a.y) / lp);
        for (let t = 1; t < m; t++) {
          const xg = a.x + (b.x - a.x) * t / m, yg = a.y + (b.y - a.y) * t / m;
          const ev = evidence(xg, yg);
          out.push(ev.sc >= 0.7 ? { x: ev.x, y: ev.y, det: false, ev: ev.sc } : { x: xg, y: yg, det: false, ev: ev.sc });
        }
        out.push(b);
      }
      // extend ends following the column's own local direction
      for (const dir of [-1, 1]) {
        for (let guard = 0; guard < 8 && out.length >= 2; guard++) {
          const e1 = dir < 0 ? out[0] : out[out.length - 1], e2 = dir < 0 ? out[1] : out[out.length - 2];
          let dx = e1.x - e2.x, dy = e1.y - e2.y; const L = Math.hypot(dx, dy) || 1;
          const st = Math.max(lp * 0.85, Math.min(lp * 1.15, L));
          const ev = evidence(e1.x + dx / L * st, e1.y + dy / L * st);
          if (ev.sc < 0.86 || ev.od > 0.3) break;   // past the ends only clean rings on paper (not a printed header bar)
          const np = { x: ev.x, y: ev.y, det: false, ev: ev.sc };
          if (dir < 0) out.unshift(np); else out.push(np);
        }
      }
      return out;
    });
    // 2) align neighbouring columns with a monotonic sequence alignment (DP),
    //    where the expected vertical offset (slant) between the two columns is a smooth function of y.
    const align = (A, Bq, slantAt) => {
      const n = A.length, m = Bq.length, NEG = -1e9;
      const S = Array.from({ length: n + 1 }, () => new Float64Array(m + 1));
      const T = Array.from({ length: n + 1 }, () => new Int8Array(m + 1));
      for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) {
        let best = S[i - 1][j], t = 1;
        if (S[i][j - 1] > best) { best = S[i][j - 1]; t = 2; }
        const c = Math.abs(Bq[j - 1].y - A[i - 1].y - slantAt(A[i - 1].y)) / py;
        if (c < 0.42) { const v = S[i - 1][j - 1] + (1 - c); if (v > best) { best = v; t = 3; } }
        S[i][j] = best; T[i][j] = t;
      }
      const pairs = []; let i = n, j = m;
      while (i > 0 && j > 0) { const t = T[i][j]; if (t === 3) { pairs.push([i - 1, j - 1]); i--; j--; } else if (t === 1) i--; else j--; }
      return pairs.reverse();
    };
    const smoothSlant = (A, Bq, pairs) => {
      if (pairs.length < 4) return () => 0;
      const ys = pairs.map(([i]) => A[i].y), ds = pairs.map(([i, j]) => Bq[j].y - A[i].y);
      // robust: running median then quadratic fit
      const md = ds.map((_, k) => median(ds.slice(Math.max(0, k - 3), k + 4)));
      return fitQuad(ys, md);
    };
    const links = []; // per column pair: map from index in col ci to index in col ci+1
    const slants = [];
    for (let ci = 0; ci + 1 < nOpt; ci++) {
      const A = seqs[ci], Bq = seqs[ci + 1];
      let sl = () => 0, pairs = align(A, Bq, sl);
      for (let it = 0; it < 3; it++) { sl = smoothSlant(A, Bq, pairs); pairs = align(A, Bq, sl); }
      const mp = new Map(pairs); links.push(mp); slants.push(sl);
    }
    // 3) rows = chains through the links; unmatched elements start/continue their own chain
    const used = seqs.map(q => new Uint8Array(q.length));
    const chains = [];
    for (let ci = 0; ci < nOpt; ci++) for (let k = 0; k < seqs[ci].length; k++) {
      if (used[ci][k]) continue;
      const mem = new Array(nOpt).fill(null);
      let c = ci, idx = k;
      while (c < nOpt && idx !== undefined && !used[c][idx]) { used[c][idx] = 1; mem[c] = seqs[c][idx]; idx = c + 1 < nOpt ? links[c].get(idx) : undefined; c++; }
      chains.push(mem);
    }
    // A-equivalent y of a chain: undo the cumulative slant to column 0
    const toA = (c, y) => { let yy = y; for (let k = c - 1; k >= 0; k--) yy -= slants[k](yy); return yy; };
    const fromA = (c, y) => { let yy = y; for (let k = 0; k < c; k++) yy += slants[k](yy); return yy; };
    for (const ch of chains) { const v = []; ch.forEach((p, c) => p && v.push(toA(c, p.y))); ch.u = median(v); ch.n = v.length; }
    chains.sort((p, q) => p.u - q.u);
    // merge chains with disjoint columns that sit on the same row
    const rowsRaw = [];
    for (const ch of chains) {
      const last = rowsRaw[rowsRaw.length - 1];
      if (last && Math.abs(ch.u - last.u) < py * 0.4 && ch.every((p, c) => !p || !last[c])) {
        ch.forEach((p, c) => { if (p) last[c] = p; }); const v = []; last.forEach((p, c) => p && v.push(toA(c, p.y))); last.u = median(v); last.n = v.length;
      } else rowsRaw.push(ch);
    }
    let rows = [];
    let consistent = true;
    for (const rr of rowsRaw) {
      if (rr.n < 2) { // lone element: accept only if it lands exactly on the row rhythm between neighbours later
        rr.lone = true;
      }
      const bubbles = rr.map((p, ci) => {
        if (p) return p;
        // predict from present members using column x-fit and slant
        const yA = rr.u, yg = fromA(ci, yA);
        let xg = cs[ci].fx(yg);
        const out = c => yg < c.y0 - py * 1.5 || yg > c.y1 + py * 1.5;
        if (out(cs[ci])) { // outside this column's detected range: use a neighbour column that covers this height, plus the usual offset
          for (const nb of [ci - 1, ci + 1, ci - 2, ci + 2]) {
            if (nb < 0 || nb >= nOpt || out(cs[nb])) continue;
            const y0 = Math.max(cs[ci].y0, cs[nb].y0), y1 = Math.min(cs[ci].y1, cs[nb].y1);
            const ys = y1 > y0 ? [y0, (y0 + y1) / 2, y1] : [(cs[ci].y0 + cs[ci].y1) / 2];
            const off = median(ys.map(y => cs[ci].fx(y) - cs[nb].fx(y)));
            xg = cs[nb].fx(yg) + off; break;
          }
        }
        const ev = evidence(xg, yg);
        return ev.sc >= 0.7 ? { x: ev.x, y: ev.y, det: false, ev: ev.sc } : { x: xg, y: yg, det: false, ev: ev.sc, guess: true };
      });
      // a bubble placed by guess must sit on the line of the row's found bubbles; if not, this row can't be trusted
      const dets = bubbles.map((q, k) => ({ q, k })).filter(z => z.q.det);
      let misfit = false;
      if (dets.length >= 2) {
        const ly = fitLine(dets.map(z => z.q.x), dets.map(z => z.q.y));
        misfit = bubbles.some(q => !q.det && Math.abs(ly.a + ly.b * q.x - q.y) > py * 0.3);
      }
      rows.push({ u: rr.u, bubbles, lone: rr.lone, misfit, sup: bubbles.filter(b => b.det || (b.ev || 0) >= 0.86).length });
    }
    // drop lone rows that break the rhythm (closer than 0.6 pitch to a neighbour)
    rows = rows.filter((r, k) => !(r.lone && ((k > 0 && r.u - rows[k - 1].u < py * 0.6) || (k + 1 < rows.length && rows[k + 1].u - r.u < py * 0.6))));
    while (rows.length && rows[0].sup < nOpt - 1) rows.shift();
    while (rows.length && rows[rows.length - 1].sup < nOpt - 1) rows.pop();
    // a printed header bar (dark, with white text) at either end looks like a row where every option is filled: not a question
    const inkIn = (x, y) => { let s = 0, c = 0; for (let yy = Math.round(y - RY * 0.55); yy <= y + RY * 0.55; yy++) for (let xx = Math.round(x - RX * 0.55); xx <= x + RX * 0.55; xx++) { if (xx >= 0 && yy >= 0 && xx < W && yy < H) { s += bin[yy * W + xx]; c++; } } return c ? s / c : 0; };
    const allDark = r => r.bubbles.every(q => inkIn(q.x, q.y) > 0.7);
    while (rows.length > 3 && allDark(rows[0])) rows.shift();
    while (rows.length > 3 && allDark(rows[rows.length - 1])) rows.pop();
    // consistency: row spacing must follow the pitch; every row needs most columns supported
    for (let k = 1; k < rows.length; k++) {
      const g = rows[k].u - rows[k - 1].u;
      if (g < py * 0.6 || g > py * 1.45) consistent = false;
    }
    for (const r of rows) if (r.sup < nOpt - 1) r.weak = true;
    const x0 = median(cs.map(c => c.xm));
    return { xm: x0, rows, consistent, dbg: { lens: seqs.map(q => q.length), ys: seqs.map(q => q.map(p => Math.round(p.y) + (p.det ? '' : '*'))) } };
  }

  function fillValue(dr, W, H, cx, cy, RX, RY) {
    // mean darkness inside the inner ellipse (62% of the bubble), away from the printed ring
    const ax = RX * 0.62, ay = RY * 0.62;
    let s = 0, c = 0;
    const x0 = Math.max(0, Math.floor(cx - ax)), x1 = Math.min(W - 1, Math.ceil(cx + ax));
    const y0 = Math.max(0, Math.floor(cy - ay)), y1 = Math.min(H - 1, Math.ceil(cy + ay));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const dx = (x - cx) / ax, dy = (y - cy) / ay; if (dx * dx + dy * dy > 1) continue;
      s += dr[y * W + x]; c++;
    }
    return c ? s / c / 255 : 0;
  }

  // Decide one question from normalized fill scores s[] (0 = empty level, 1 = typical filled bubble)
  // Decide one question from normalized fill scores s[] (0 = empty level, 1 = typical filled bubble)
  function decide(s, opts, dim, misfit) {
    opts = Object.assign({ markT: 0.45, emptyT: 0.2, lenientT: 0.28 }, opts || {});
    const MARK = opts.markT, EMPTY = opts.emptyT, LEN = opts.lenientT;
    const idx = s.map((v, k) => k).sort((a, b) => s[b] - s[a]);
    const s1 = s[idx[0]], s2 = s[idx[1]];
    const L = 'ABCDEFGH';
    let status, answer = null, conf;
    const strong = idx.filter(k => s[k] >= MARK);
    if (strong.length >= 2 && s2 >= Math.max(MARK, s1 * 0.45)) {
      status = 'multiple'; answer = strong.filter(k => s[k] >= Math.max(MARK, s1 * 0.45)).map(k => L[k]).sort().join(''); conf = 60;
    } else if (s1 >= MARK && s2 < EMPTY) {
      status = 'marked'; conf = 75 + 25 * Math.min(1, (s1 - MARK) / 0.4) * Math.min(1, (EMPTY - s2) / EMPTY);
    } else if (s1 >= 0.7 && s2 < 0.25 && s1 >= 4 * s2) {
      status = 'marked'; conf = 70;
    } else if (s1 >= LEN && s2 < 0.12 && s1 >= 3 * s2 && !dim) {
      status = 'marked'; conf = 55 + 20 * Math.min(1, (s1 - LEN) / (MARK - LEN + 1e-6));
    } else if (s1 >= EMPTY) {
      status = 'review'; conf = Math.round(30 * Math.max(0, s1 - s2));
    } else {
      status = 'blank'; conf = 70 + 30 * Math.min(1, (EMPTY - s1) / EMPTY);
    }
    if (status !== 'blank' && status !== 'multiple') answer = L[idx[0]];
    if (dim && status === 'marked' && s1 < 0.7) { status = 'review'; conf = 40; }
    if (misfit) { status = 'review'; conf = 20; answer = L[idx[0]]; }   // a guessed bubble sat off the row line: the teacher checks
    return { status, answer, conf: Math.round(conf) };
  }
  function classify(qn, s, opts, row) {
    const d = decide(s, opts, row.dim, row.misfit);
    return { q: qn, status: d.status, answer: d.answer, conf: d.conf, dim: !!row.dim, misfit: !!row.misfit, scores: s.map(v => Math.round(v * 100) / 100), pos: row.bubbles.map(b => ({ x: Math.round(b.x), y: Math.round(b.y), det: !!b.det })) };
  }

  function _debug(img){ const { W, H, bin } = prep(img);
    const minS = Math.max(8, Math.round(Math.min(W, H) / 110)), maxS = Math.round(Math.min(W, H) / 12);
    const cands = components(bin, W, H).filter(c => c.w >= minS && c.h >= minS && c.w <= maxS && c.h <= maxS && c.w / c.h > 0.72 && c.w / c.h < 1.38).map(c=>{const cx=(c.minx+c.maxx)/2,cy=(c.miny+c.maxy)/2,r=(c.w+c.h)/4;return {x:cx,y:cy,r,sc:circleScore(bin,W,H,cx,cy,r)}});
    return {bin,cands}; }
  // Browser helper: take any image/canvas, normalise size, auto deskew and orientation, then analyze.
  function drawRot(src, sw, sh, deg, maxSide) {
    const k = Math.min(1, maxSide / Math.max(sw, sh));
    const w = sw * k, h = sh * k, a = deg * Math.PI / 180;
    const W = Math.round(Math.abs(w * Math.cos(a)) + Math.abs(h * Math.sin(a))), H = Math.round(Math.abs(w * Math.sin(a)) + Math.abs(h * Math.cos(a)));
    const c = typeof document !== 'undefined' ? document.createElement('canvas') : new OffscreenCanvas(W, H); c.width = W; c.height = H;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.fillStyle = '#808080'; x.fillRect(0, 0, W, H);
    x.translate(W / 2, H / 2); x.rotate(a); x.drawImage(src, -w / 2, -h / 2, w, h);
    return c;
  }
  function analyzeImage(src, opts) {
    opts = opts || {};
    const sw = src.naturalWidth || src.width, sh = src.naturalHeight || src.height;
    const native = Math.max(sw, sh);
    const drop = r => { if (r && r.canvas) { r.canvas.width = 0; r.canvas.height = 0; r.canvas = null; } };
    const run = (deg, side) => {
      const c = drawRot(src, sw, sh, deg, side);
      const key = opts._cache ? Math.round(deg * 1000) / 1000 + '|' + side : null;
      const cached = key && opts._cache.has(key + '|' + (opts.options || 4));
      let id = cached ? null : c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height);
      const r = analyze(id, key ? Object.assign({}, opts, { _ckey: key }) : opts); id = null; r.canvas = c; r.rot = deg; r.side = side; return r;
    };
    const fits = r => r && r.ok && (!opts.expect || r.blocks.join('+') === opts.expect);
    const attempt = side => {
      let r = run(base, side);
      if (r.ok && Math.abs(r.angle) > 0.5 && Math.abs(r.angle) < 25) {
        const r2 = run(base - r.angle, side);
        if (r2.ok && (fits(r2) || (!fits(r) && r2.questions.length >= r.questions.length))) { drop(r); r = r2; } else drop(r2);
      }
      return r;
    };
    const better = (a, b) => { // is b better than a?
      if (!b || !b.ok) return false; if (!a || !a.ok) return true;
      if (fits(b) !== fits(a)) return fits(b);
      if (b.consistent !== a.consistent) return b.consistent;
      if ((b.synth || 0) !== (a.synth || 0)) return (b.synth || 0) < (a.synth || 0);
      if (Math.abs(b.R - a.R) > 1.5 && b.questions.length === a.questions.length) return b.R > a.R;
      return b.questions.length > a.questions.length;
    };
    const base = opts.rotate || 0;
    // normal sheets read well at 1600px; sheets with small bubbles need more pixels.
    // When the sheet layout is already known and a photo doesn't match it, try other sizes before giving up.
    const sides = [Math.min(native, opts.maxSide || 1600)];
    for (const s2 of [2400, 2000, 1800]) { const v = Math.min(native, s2); if (sides.every(x => Math.abs(x - v) > 120)) sides.push(v); }
    if (opts.oneSide) sides.length = 1;   // a quick first look (the design of the previous sheet)
    let best = null;
    for (let k = 0; k < sides.length; k++) {
      if (k > 0) {
        const needMore = !best || !best.ok || (opts.expect ? !fits(best) : (best.R < 12 || !best.consistent));
        if (!needMore) break;
        if (!opts.expect && k > 1) break; // without a known layout: at most one retry (bigger size)
      }
      const r = attempt(sides[k]);
      if (!best || better(best, r)) { drop(best); best = r; } else drop(r);
      if (fits(best) && best.consistent && !best.synth && best.R >= 12) break;
    }
    return best;
  }
  // ---------- which way is up? ----------
  // A sheet read upside down gives a full, tidy, wrong result. Two signs tell the direction:
  //  side    = question numbers stand on the left of the bubbles
  //  letters = the letters printed inside the empty bubbles (A B C D E, or 1 2 3 4 5), compared the right way and turned
  // Both are > 0 for an upright sheet and < 0 for one that is upside down.
  const tplCache = {};
  function letterTpl(ch, N, size, weight) {
    const key = ch + N + size + weight; if (tplCache[key]) return tplCache[key];
    const c = typeof document !== 'undefined' ? document.createElement('canvas') : new OffscreenCanvas(N, N); c.width = N; c.height = N;
    const x = c.getContext('2d', { willReadFrequently: true }); x.fillStyle = '#fff'; x.fillRect(0, 0, N, N); x.fillStyle = '#000';
    x.font = `${weight} ${N * size}px Arial, Helvetica, Roboto, sans-serif`; x.textAlign = 'center'; x.textBaseline = 'alphabetic';
    const m = x.measureText(ch), up = m.actualBoundingBoxAscent || N * size * 0.72, dn = m.actualBoundingBoxDescent || 0;
    x.fillText(ch, N / 2, N / 2 + (up - dn) / 2);
    const d = x.getImageData(0, 0, N, N).data, o = new Float32Array(N * N); for (let i = 0; i < N * N; i++) o[i] = 255 - d[i * 4];
    // soften, as a photo does
    const b = new Float32Array(N * N); for (let y = 0; y < N; y++) for (let X = 0; X < N; X++) { let s = 0, n = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const yy = y + dy, xx = X + dx; if (yy < 0 || xx < 0 || yy >= N || xx >= N) continue; s += o[yy * N + xx]; n++; } b[y * N + X] = s / n; }
    c.width = 0; return (tplCache[key] = b);
  }
  function ncc(a, b, inv) {
    const n = a.length; let ma = 0, mb = 0; for (let i = 0; i < n; i++) { ma += a[i]; mb += b[i]; } ma /= n; mb /= n;
    let s = 0, sa = 0, sb = 0; for (let i = 0; i < n; i++) { const p = a[i] - ma, q = b[inv ? n - 1 - i : i] - mb; s += p * q; sa += p * p; sb += q * q; }
    return sa && sb ? s / Math.sqrt(sa * sb) : 0;
  }
  function orient(canvas, r) {
    const W = canvas.width, H = canvas.height, d = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data;
    const gray = (x, y) => { const i = ((y | 0) * W + (x | 0)) * 4; return 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; };
    const RX = r.RX || r.R, RY = r.RY || r.R, Q = r.questions, nO = Q[0].pos.length, blocks = []; let at = 0;
    for (const n of r.blocks) { blocks.push(Q.slice(at, at + n)); at += n; }
    // ---- numbers: ink on the row line, less the ink half a row above and below (so box lines do not count)
    const strip = (qs, x0, dir, len) => {
      const tol = Math.max(2, Math.round(RX * 0.35)), n = Math.max(1, Math.round(len)), out = new Float32Array(n); let rows = 0;
      const py = qs.length > 1 ? Math.abs(qs[qs.length - 1].pos[0].y - qs[0].pos[0].y) / (qs.length - 1) : RY * 3;
      for (const q of qs) {
        const p = dir < 0 ? q.pos[0] : q.pos[nO - 1], cy = p.y, xs = p.x + dir * x0; rows++;
        let white = 0; for (let t = 0; t < n; t += 2) { const x = xs + dir * t; if (x < 0 || x >= W) continue; for (let y = -RY; y <= RY; y += 2) { const yy = cy + y; if (yy >= 0 && yy < H) white = Math.max(white, gray(x, yy)); } }
        if (!white) continue;
        for (let t = 0; t < n; t++) {
          const x = xs + dir * t; if (x < 0 || x >= W) continue; let on = 0, c1 = 0, off = 0, c2 = 0;
          for (let y = -0.62 * RY; y <= 0.62 * RY; y++) { const yy = cy + y; if (yy < 0 || yy >= H) continue; on += gray(x, yy) < white * 0.72 ? 1 : 0; c1++; }
          for (const s of [-1, 1]) for (let y = -1; y <= 1; y++) { const yy = cy + s * py / 2 + y; if (yy < 0 || yy >= H) continue; let h = 0; for (let w = -tol; w <= tol; w++) { const xx = x + w; if (xx >= 0 && xx < W && gray(xx, yy) < white * 0.8) { h = 1; break; } } off += h; c2++; }   // (a slanting box line may sit a little aside)
          out[t] += Math.max(0, on / Math.max(1, c1) - off / Math.max(1, c2));
        }
      }
      for (let t = 0; t < n; t++) out[t] /= Math.max(1, rows); return out;
    };
    const px = nO > 1 ? Math.abs(Q[0].pos[nO - 1].x - Q[0].pos[0].x) / (nO - 1) : RX * 3, e0 = RX * 1.3, votes = [];
    const first = a => { for (let t = 1; t < a.length - 1; t++) if ((a[t - 1] + a[t] + a[t + 1]) / 3 > 0.1) return t; return -1; };
    for (let b = 0; b < blocks.length; b++) {
      const med = (qs, k) => { const v = qs.map(q => q.pos[k].x).sort((x, y) => x - y); return v[v.length >> 1]; };
      const gl = b ? med(blocks[b], 0) - med(blocks[b - 1], nO - 1) - 2 * e0 : px * 3, gr = b < blocks.length - 1 ? med(blocks[b + 1], 0) - med(blocks[b], nO - 1) - 2 * e0 : px * 3;
      const lim = g => Math.max(4, Math.min(px * 3, g));
      const l = first(strip(blocks[b], e0, -1, lim(gl))), rr = first(strip(blocks[b], e0, 1, lim(gr)));
      if (l < 0 && rr < 0) continue;
      const big = px * 3, dl = l < 0 ? big : l, dr = rr < 0 ? big : rr; votes.push(Math.max(-1, Math.min(1, (dr - dl) / (RX * 1.5))));
    }
    const side = votes.length ? votes.reduce((a, b) => a + b, 0) / votes.length : 0;
    // ---- letters: the average picture of each option's empty bubbles
    const N = 22, avg = []; let used = 0;
    for (let k = 0; k < nO; k++) {
      const s = new Float32Array(N * N); let c = 0;
      for (const q of Q) {
        if (q.scores && q.scores[k] > 0.18) continue; const p = q.pos[k]; if (p.x < RX || p.y < RY || p.x > W - RX - 1 || p.y > H - RY - 1) continue;
        const v = new Float32Array(N * N); let mx = 0;
        for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const g = gray(p.x + ((x + 0.5) / N - 0.5) * 1.42 * RX, p.y + ((y + 0.5) / N - 0.5) * 1.42 * RY); v[y * N + x] = g; if (g > mx) mx = g; }
        for (let i = 0; i < N * N; i++) s[i] += 255 * (1 - v[i] / (mx || 1)); c++;
      }
      if (c >= 3) used++; avg.push(c >= 3 ? s.map(v => v / c) : null);
    }
    let letters = 0, fit = 0;
    if (used >= 2) {
      let up = -1, dn = -1;
      for (const set of ['ABCDE', '12345', 'abcde']) for (const size of [0.75, 0.95, 1.15]) for (const w of ['400', '700']) {
        let u = 0, v = 0, c = 0;
        for (let k = 0; k < nO; k++) { if (!avg[k]) continue; c++; u += ncc(avg[k], letterTpl(set[k], N, size, w)); v += ncc(avg[k], letterTpl(set[nO - 1 - k], N, size, w), true); }
        up = Math.max(up, u / c); dn = Math.max(dn, v / c);
      }
      letters = up - dn; fit = Math.max(up, dn);
    }
    const sum = side + 3 * Math.max(-0.3, Math.min(0.3, letters));
    return { side, letters, fit, sum, up: sum > 0.3 ? 1 : sum < -0.3 ? -1 : 0 };
  }
  // How sharp and how bright a photo is: sharp = the steepest edges against the photo's own contrast (0..1), light = paper brightness
  function quality(src) {
    const sw = src.naturalWidth || src.width, sh = src.naturalHeight || src.height, k = Math.min(1, 1100 / Math.max(sw, sh)), W = Math.round(sw * k), H = Math.round(sh * k);
    const c = typeof document !== 'undefined' ? document.createElement('canvas') : new OffscreenCanvas(W, H); c.width = W; c.height = H;
    const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(src, 0, 0, W, H); const d = x.getImageData(0, 0, W, H).data; c.width = 0;
    const g = new Float32Array(W * H), hg = new Uint32Array(256), hd = new Uint32Array(256); let n = 0;
    for (let i = 0; i < W * H; i++) { g[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]; hg[g[i] | 0]++; }
    for (let y = 1; y < H - 1; y++) for (let X = 1; X < W - 1; X++) { const i = y * W + X; hd[Math.min(255, Math.max(Math.abs(g[i + 1] - g[i]), Math.abs(g[i + W] - g[i])) | 0)]++; n++; }
    const q = (h, t, f) => { let a = 0; for (let i = 0; i < 256; i++) { a += h[i]; if (a >= t * f) return i; } return 255; };
    const lo = q(hg, W * H, 0.02), hi = q(hg, W * H, 0.9);
    return { sharp: q(hd, n, 0.985) / Math.max(20, hi - lo), light: hi };
  }
  function _comps(img){ const { W, H, bin } = prep(img); return components(bin, W, H).filter(c=>c.w>4&&c.h>4); }
  root.OMR = { orient, quality, _comps, analyze, analyzeImage, decide, _debug };
})(typeof window !== 'undefined' ? window : globalThis);
