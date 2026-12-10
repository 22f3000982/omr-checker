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
    const buf = [];
    for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
      buf.length = 0;
      const x0 = bx * B, y0 = by * B, x1 = Math.min(W, x0 + B), y1 = Math.min(H, y0 + B);
      for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) { const j = (y * W + x) * 4; buf.push(0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2]); }
      buf.sort((a, b) => a - b);
      blk[by * bw + bx] = buf[Math.floor(buf.length * 0.9)] || 255;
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
    const rs = []; for (let k = 0; k < 400; k++) { const j = Math.floor((k + 0.5) / 400 * N) * 4; rs.push((d[j] - Math.max(d[j + 1], d[j + 2])) / 255); }
    const paperRed = median(rs);
    const dk = new Uint8Array(N), dr = new Uint8Array(N);
    const { bw, bh, sm } = wb;
    for (let y = 0; y < H; y++) {
      const fy = Math.min(bh - 1, Math.max(0, (y + 0.5) / B - 0.5)), y0 = Math.floor(fy), y1 = Math.min(bh - 1, y0 + 1), ty = fy - y0;
      for (let x = 0; x < W; x++) {
        const fx = Math.min(bw - 1, Math.max(0, (x + 0.5) / B - 0.5)), x0 = Math.floor(fx), x1 = Math.min(bw - 1, x0 + 1), tx = fx - x0;
        const wa = sm[y0 * bw + x0] * (1 - tx) + sm[y0 * bw + x1] * tx, wbb = sm[y1 * bw + x0] * (1 - tx) + sm[y1 * bw + x1] * tx;
        const white = wa * (1 - ty) + wbb * ty;
        const i = y * W + x, j = i * 4, r = d[j], g = d[j + 1], b = d[j + 2];
        let v = 1 - (0.299 * r + 0.587 * g + 0.114 * b) / white; v = v < 0 ? 0 : v > 1 ? 1 : v;
        dk[i] = Math.round(v * 255);
        const red_ = (r - (g > b ? g : b)) / 255 - paperRed;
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
    const on = (x, y) => x >= 0 && x < W && bin[y * W + x];
    for (let x = 0; x < W; x++) { // vertical (tolerates a 1px drift)
      let y0 = -1;
      for (let y = 0; y <= H; y++) {
        const v = y < H && (on(x, y) || (on(x - 1, y) && on(x + 1, y)));
        if (v && y0 < 0) y0 = y;
        if (!v && y0 >= 0) { if (y - y0 >= LV) for (let k = y0; k < y; k++) out[k * W + x] = 0; y0 = -1; }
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
        for (let dy = -1; dy <= 1; dy++) {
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
  function circleScore(bin, W, H, cx, cy, rx, ry) {
    if (ry === undefined) ry = rx;
    const n = 40; let hit = 0;
    for (let k = 0; k < n; k++) {
      const a = k * 2 * Math.PI / n, ca = Math.cos(a), sa = Math.sin(a);
      let ok = false;
      for (let f = 0.7; f <= 1.12 && !ok; f += 0.07) {
        const x = Math.round(cx + ca * rx * f), y = Math.round(cy + sa * ry * f);
        if (x >= 0 && y >= 0 && x < W && y < H && bin[y * W + x]) ok = true;
      }
      if (ok) hit++;
    }
    return hit / n;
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
    const { W, H, wb, bin, dr, dk } = prep(img);

    const minS = Math.max(5, Math.round(Math.min(W, H) / 170)), maxS = Math.round(Math.min(W, H) / 12);
    const cands = [];
    const extract = (bin) => {
    const comps = components(removeLines(bin, W, H), W, H);
    // a) isolated round/oval bubbles
    for (const c of comps) {
      if (c.w < minS || c.h < minS || c.w > maxS || c.h > maxS) continue;
      const as = c.w / c.h; if (as < 0.6 || as > 1.7) continue;
      const cx = (c.minx + c.maxx) / 2, cy = (c.miny + c.maxy) / 2;
      const sc = circleScore(bin, W, H, cx, cy, c.w / 2, c.h / 2);
      if (sc >= 0.8) cands.push({ x: cx, y: cy, rx: c.w / 2, ry: c.h / 2, sc });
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
            if (sc >= 0.78) cands.push({ x: cx, y: cy, rx: bw / 2, ry: c.h / 2, sc, split: true });
          }
        }
      } }
    };
    extract(bin);
    // a second, stricter pass separates bubbles that blur or low contrast glued together
    { const b2 = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) b2[i] = dk[i] > 84 ? 1 : 0; extract(b2); }
    { // de-duplicate (same bubble found twice)
      cands.sort((a, b) => b.sc - a.sc); const keep = [];
      for (const c of cands) if (!keep.some(k => Math.abs(k.x - c.x) < Math.min(k.rx, c.rx) * 0.6 && Math.abs(k.y - c.y) < Math.min(k.ry, c.ry) * 0.6)) keep.push(c);
      cands.length = 0; cands.push(...keep); }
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

    function gridFrom(pts) {
      if (pts.length < nOpt * 5) return null;
      const RX = median(pts.map(p => p.rx)), RY = median(pts.map(p => p.ry));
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
      let cols = [...groups.values()].filter(g => g.length >= 4).map(mk);
      cols.sort((a, b) => a.xm - b.xm);
      let merged = true;
      while (merged) {
        merged = false;
        outer: for (let i = 0; i < cols.length; i++) for (let j = i + 1; j < cols.length; j++) {
          const a = cols[i], b = cols[j];
          const overlap = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
          if (overlap > py * 0.5) continue;
          const ref = a.pts.length >= b.pts.length ? a : b, oth = ref === a ? b : a;
          const lf = fitLine(ref.pts.map(p => p.y), ref.pts.map(p => p.x));
          const err = median(oth.pts.map(p => Math.abs(lf.a + lf.b * p.y - p.x)));
          if (err > px * 0.25) continue;
          cols[i] = mk(a.pts.concat(b.pts)); cols.splice(j, 1); merged = true; break outer;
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
      let i = 0;
      while (i < cols.length) {
        const run = [cols[i]]; let j = i + 1;
        while (j < cols.length) {
          const prev = run[run.length - 1], c = cols[j];
          const ym = (Math.max(prev.y0, c.y0) + Math.min(prev.y1, c.y1)) / 2;
          const gap = c.fx(ym) - prev.fx(ym);
          const overlap = Math.min(prev.y1, c.y1) - Math.max(prev.y0, c.y0);
          if (gap > px * 0.7 && gap < px * 1.35 && overlap > py * 3) { run.push(c); j++; } else break;
        }
        if (run.length === nOpt) blocks.push(run);
        else if (run.length === nOpt + 1) { // a stray column (e.g. printed question numbers) joined: drop it only if its spacing clearly differs
          const gx = (p, c) => { const ym = (Math.max(p.y0, c.y0) + Math.min(p.y1, c.y1)) / 2; return c.fx(ym) - p.fx(ym); };
          const gaps = []; for (let k = 1; k < run.length; k++) gaps.push(gx(run[k - 1], run[k]));
          const gm = median(gaps.slice(1, -1)), dl = Math.abs(gaps[0] - gm) / gm, dr = Math.abs(gaps[gaps.length - 1] - gm) / gm;
          if (dl > 0.15 && dr < 0.07) blocks.push(run.slice(1));
          else if (dr > 0.15 && dl < 0.07) blocks.push(run.slice(0, nOpt));
        }
        i = j;
      }
      if (!blocks.length) return null;
      // rotation from the column directions (works even when bubbles were split out of touching strips)
      const sl = cols.filter(c => c.pts.length >= 6).map(c => fitLine(c.pts.map(p => p.y), c.pts.map(p => p.x)).b);
      const angleC = sl.length >= 3 ? -Math.atan(median(sl)) * 180 / Math.PI : angle;
      let info = blocks.map(cs => buildBlock(cs, px, py, RX, RY, bin, W, H)).filter(b => b.rows.length >= 3);
      if (!info.length) return null;
      // the answer area = blocks whose tops line up; pick the largest such group
      info.forEach(b => { b.top = median(b.rows[0].bubbles.map(q => q.y)); });
      let bestG = null;
      for (const b0 of info) {
        const grp = info.filter(b => Math.abs(b.top - b0.top) <= py * 3);
        const tot = grp.reduce((t, b) => t + b.rows.length, 0);
        if (!bestG || tot > bestG.tot) bestG = { grp, tot };
      }
      const blocksOut = bestG.grp.sort((a, b) => a.xm - b.xm);
      return { blocks: blocksOut, total: bestG.tot, px, py, RX, RY, angle: angleC };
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
        const sc = circleScore(bin, W, H, xx, yy, RX, RY);
        if (sc > best.sc + 1e-9) best = { sc, x: xx, y: yy };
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
          if (ev.sc < 0.86) break;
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
        const yA = rr.u, yg = fromA(ci, yA), xg = cs[ci].fx(yg);
        const ev = evidence(xg, yg);
        return ev.sc >= 0.7 ? { x: ev.x, y: ev.y, det: false, ev: ev.sc } : { x: xg, y: yg, det: false, ev: ev.sc, guess: true };
      });
      rows.push({ u: rr.u, bubbles, lone: rr.lone, sup: bubbles.filter(b => b.det || (b.ev || 0) >= 0.86).length });
    }
    // drop lone rows that break the rhythm (closer than 0.6 pitch to a neighbour)
    rows = rows.filter((r, k) => !(r.lone && ((k > 0 && r.u - rows[k - 1].u < py * 0.6) || (k + 1 < rows.length && rows[k + 1].u - r.u < py * 0.6))));
    while (rows.length && rows[0].sup < nOpt - 1) rows.shift();
    while (rows.length && rows[rows.length - 1].sup < nOpt - 1) rows.pop();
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
  function decide(s, opts, dim) {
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
    return { status, answer, conf: Math.round(conf) };
  }
  function classify(qn, s, opts, row) {
    const d = decide(s, opts, row.dim);
    return { q: qn, status: d.status, answer: d.answer, conf: d.conf, dim: !!row.dim, scores: s.map(v => Math.round(v * 100) / 100), pos: row.bubbles.map(b => ({ x: Math.round(b.x), y: Math.round(b.y), det: !!b.det })) };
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
      let id = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height);
      const r = analyze(id, opts); id = null; r.canvas = c; r.rot = deg; r.side = side; return r;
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
  function _comps(img){ const { W, H, bin } = prep(img); return components(bin, W, H).filter(c=>c.w>4&&c.h>4); }
  root.OMR = { _comps, analyze, analyzeImage, decide, _debug };
})(typeof window !== 'undefined' ? window : globalThis);
