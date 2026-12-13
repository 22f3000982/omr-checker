# Synthetic OMR sheet generator: random but realistic designs (A4 at 300 dpi), filled with known answers,
# then made to look like phone photos. Writes imgs2/<id>.jpg and truth2.json.
import cairocffi as cairo, numpy as np, cv2, random, json, os, sys, math
from fill import photo

PW, PH = 2480, 3508
COLORS = {'pink': (0.86, 0.12, 0.47), 'red': (0.85, 0.12, 0.12), 'blue': (0.12, 0.28, 0.72), 'black': (0.12, 0.12, 0.12),
          'green': (0.1, 0.48, 0.25), 'grey': (0.42, 0.42, 0.42), 'purple': (0.45, 0.15, 0.6)}
L = 'ABCDE'

def design(rng):
    d = {}
    d['color'] = rng.choice(list(COLORS))
    d['nopt'] = 5 if rng.random() < 0.15 else 4
    d['tiers'] = 2 if rng.random() < 0.18 else 1
    if d['tiers'] == 1:
        d['ncols'] = rng.choice([2, 3, 4, 4, 5, 5, 6])
        d['rows'] = rng.choice([r for r in [10, 15, 20, 25, 30, 35, 40, 45, 50] if r * d['ncols'] <= 200 and (d['ncols'] < 6 or r <= 30) and r * d['ncols'] >= 20])
        d['layout'] = [[d['rows']] * d['ncols']]
    else:
        r = rng.choice([10, 10, 15, 20, 25]); a = rng.choice([2, 3, 4]); b = rng.choice([1, 2, 3, a])
        d['layout'] = [[r] * a, [r] * b]
    d['shape'] = 'oval' if rng.random() < 0.3 else 'circle'
    d['inner'] = rng.choice(['letters', 'letters', 'digits', 'none', 'none'])
    d['colhead'] = d['inner'] == 'none' and rng.random() < 0.6
    d['dotted'] = rng.random() < 0.12
    d['ring'] = rng.uniform(1.6, 4.5)
    d['box'] = rng.random() < 0.6
    d['bar'] = rng.random() < 0.45
    d['stripes'] = rng.random() < 0.2
    d['numfmt'] = rng.choice(['{}', '{:02d}', '{:03d}', '{}.'])
    d['name'] = rng.random() < 0.4
    d['roll'] = rng.random() < 0.7
    d['rollcols'] = rng.choice([4, 5, 6, 8, 10])
    d['code'] = rng.random() < 0.35
    d['timing'] = rng.random() < 0.4
    d['sample'] = rng.random() < 0.5   # "correct method" sample bubbles in the instructions (one is filled)
    d['opt_sp'] = rng.uniform(1.18, 1.75)
    d['row_fill'] = rng.uniform(0.5, 0.78)
    return d

class Sheet:
    def __init__(s, d, rng):
        s.d, s.rng = d, rng
        s.surf = cairo.ImageSurface(cairo.FORMAT_RGB24, PW, PH)
        s.c = cairo.Context(s.surf); s.c.set_source_rgb(1, 1, 1); s.c.paint()
        s.col = COLORS[d['color']]
        s.c.select_font_face('DejaVu Sans', cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_BOLD)
    def text(s, x, y, t, size, col=None, center=False, bold=True):
        s.c.new_path()
        c = s.c; c.set_source_rgb(*(col or s.col)); c.set_font_size(size); c.new_path()
        c.select_font_face('DejaVu Sans', cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_BOLD if bold else cairo.FONT_WEIGHT_NORMAL)
        xb, yb, ew, eh = c.text_extents(t)[:4]
        c.move_to(x - (ew / 2 + xb if center else 0), y + (-(eh / 2 + yb) if center else 0)); c.show_text(t)
    def bubble(s, x, y, rx, ry, label=None, lw=None):
        c = s.c; c.new_path(); c.save(); c.translate(x, y); c.scale(rx, ry); c.arc(0, 0, 1, 0, 2 * math.pi); c.restore()
        c.set_source_rgb(*s.col); c.set_line_width(lw or s.d['ring'])
        if s.d['dotted']: c.set_dash([4, 4])
        c.stroke(); c.set_dash([])
        if label: s.text(x, y, label, ry * 1.05, center=True, bold=False)
    def rect(s, x, y, w, h, fill=None, lw=3):
        c = s.c; c.new_path(); c.rectangle(x, y, w, h)
        if fill: c.set_source_rgb(*fill); c.fill_preserve()
        c.set_source_rgb(*s.col); c.set_line_width(lw); c.stroke()
    def grid(s, x0, y0, cols, rows, labels, r, sp, ry=None):
        pos = []
        for j in range(rows):
            for i in range(cols):
                x, y = x0 + i * sp, y0 + j * (ry or sp); s.bubble(x, y, r, r, labels[j] if labels else None, lw=2); pos.append((i, j, x, y))
        return pos

def light(c, k=0.85): return tuple(1 - (1 - v) * (1 - k) for v in c)

def render(d, rng):
    S = Sheet(d, rng); col = S.col
    S.text(PW / 2, 150, rng.choice(['ANSWER SHEET', 'OMR SHEET', 'MOCK TEST', 'Practice Test OMR']), 70, center=True)
    if d['timing']:
        for y in range(300, PH - 150, 60): S.c.set_source_rgb(0.1, 0.1, 0.1); S.c.rectangle(40, y, 55, 22); S.c.fill(); S.c.rectangle(PW - 95, y, 55, 22); S.c.fill()
    top = 300; marks = {}
    # ---- extras area ----
    ex_h = 0
    if d['name'] or d['roll'] or d['code'] or d['sample']:
        ex_h = 900 if d['name'] else 640
        S.rect(130, top, PW - 260, ex_h, lw=3)
        x = 170
        if d['name']:
            nc = rng.randint(12, 20); r = 13; sp = 34
            S.text(x, top + 50, 'NAME (CAPITAL LETTERS)', 30)
            marks['name'] = S.grid(x + 20, top + 90, nc, 26, [chr(65 + j) for j in range(26)], r, sp, ry=30)
            x += nc * sp + 80
        if d['roll']:
            nc = d['rollcols']; r = rng.choice([14, 16, 18]); sp = r * 2.5   # 10 rows must fit inside the box
            S.text(x, top + 50, 'ROLL NO.', 34)
            for i in range(nc): S.rect(x + i * sp - r, top + 75, sp * 0.9, 50, lw=2)
            marks['roll'] = S.grid(x + 5, top + 170, nc, 10, [str(j) for j in range(10)], r, sp)
            x += nc * sp + 80
        if d['code'] and x < PW - 500:
            S.text(x, top + 50, 'TEST CODE', 32)
            for i, t in enumerate('PQRS'): S.bubble(x + 30 + i * 70, top + 120, 24, 24, t, lw=2)
            x += 360
        if d['sample'] and x < PW - 600:
            S.text(x, top + 230, 'CORRECT METHOD', 28, bold=True)
            for i in range(4):
                S.bubble(x + 40 + i * 70, top + 290, 22, 22)
                if i == 2: S.c.new_path(); S.c.set_source_rgb(0.1, 0.1, 0.1); S.c.arc(x + 40 + i * 70, top + 290, 20, 0, 7); S.c.fill()
            for k in range(6): S.text(x, top + 380 + k * 40, rng.choice(['Use blue/black ball pen only.', 'Darken the circle fully.', 'Do not fold this sheet.', 'No stray marks.']), 24, bold=False)
    # ---- answer area ----
    ay0 = top + ex_h + 80; ay1 = PH - 160
    tiers = d['layout']; nopt = d['nopt']
    tier_h = (ay1 - ay0) / len(tiers) - (60 if len(tiers) > 1 else 0)
    blocks = []
    for ti, tier in enumerate(tiers):
        rows = tier[0]; nb = len(tier)
        head = 70 if (d['bar'] or d['colhead']) else 20
        pitch = min(110, (tier_h - head - 40) / rows)
        bh = pitch * d['row_fill']                       # bubble height
        bw = bh * (rng.uniform(1.35, 1.7) if d['shape'] == 'oval' else 1.0)
        osp = bw * d['opt_sp']
        numw = bh * 2.4
        blk_w = numw + osp * (nopt - 1) + bw + 50
        gap = 60
        maxw = (PW - 300 - gap * (nb - 1)) / nb
        if blk_w > maxw: k = maxw / blk_w; bh *= k; bw *= k; osp *= k; numw *= k; blk_w = maxw
        totw = nb * blk_w + gap * (nb - 1); x0 = (PW - totw) / 2
        ty0 = ay0 + ti * (tier_h + 60)
        for b in range(nb):
            bx = x0 + b * (blk_w + gap); by = ty0
            bh_box = head + rows * pitch + 30
            if d['box']: S.rect(bx, by, blk_w, bh_box, lw=3)
            if d['bar']:
                S.c.set_source_rgb(*col); S.c.rectangle(bx, by, blk_w, 56); S.c.fill()
                S.text(bx + blk_w / 2, by + 28, rng.choice(['ANSWER', 'Responses', 'SECTION']), 30, col=(1, 1, 1), center=True)
            if d['colhead']:
                for o in range(nopt): S.text(bx + numw + o * osp + bw / 2 + 10, by + (90 if d['bar'] else 45), L[o], bh * 0.6, center=True)
            rowsP = []
            for r in range(rows):
                cy = by + head + 20 + (r + 0.5) * pitch
                if d['stripes'] and r % 2 == 0: S.c.set_source_rgb(*light(col, 0.88)); S.c.rectangle(bx + 4, cy - pitch / 2, blk_w - 8, pitch); S.c.fill()
                qn = sum(sum(t) for t in tiers[:ti]) + b * rows + r + 1
                S.text(bx + 15, cy + bh * 0.22, d['numfmt'].format(qn), bh * 0.6)
                row = []
                for o in range(nopt):
                    cx = bx + numw + o * osp + bw / 2 + 10
                    lab = L[o] if d['inner'] == 'letters' else str(o + 1) if d['inner'] == 'digits' else None
                    S.bubble(cx, cy, bw / 2, bh / 2, lab); row.append((cx, cy))
                rowsP.append(row)
            blocks.append({'rows': rowsP, 'rx': bw / 2, 'ry': bh / 2})
    buf = S.surf.get_data(); img = np.ndarray((PH, PW, 4), np.uint8, buf)[:, :, :3].copy()
    return img, blocks, marks

def penmark(img, x, y, rx, ry, rng, col, frac):
    n = 22; pts = []
    for k in range(n):
        a = 2 * math.pi * k / n; f = frac * (1 + rng.uniform(-0.1, 0.06))
        pts.append((x + math.cos(a) * rx * f, y + math.sin(a) * ry * f))
    cv2.fillPoly(img, [np.array(pts, np.int32)], col, lineType=cv2.LINE_AA)

def make(i, rng):
    d = design(rng)
    img, blocks, marks = render(d, rng)
    pen = rng.choice([(35, 25, 20), (110, 45, 25), (30, 30, 30), (140, 70, 35)])   # BGR black / blue
    ans = []
    for b in blocks:
        for row in b['rows']:
            u = rng.random()
            if u < 0.82: k = rng.randrange(d['nopt']); penmark(img, *row[k], b['rx'], b['ry'], rng, pen, rng.uniform(0.72, 1.0)); ans.append(L[k])
            elif u < 0.93: ans.append('-')
            else:
                for k in rng.sample(range(d['nopt']), 2): penmark(img, *row[k], b['rx'], b['ry'], rng, pen, rng.uniform(0.75, 1.0))
                ans.append('*')
    for key in ('name', 'roll'):
        if key in marks:   # the student also fills name / roll number bubbles
            cols = {}
            for (ci, rj, x, y) in marks[key]: cols.setdefault(ci, []).append((x, y))
            for ci, pts in cols.items():
                if rng.random() < 0.8: x, y = rng.choice(pts); penmark(img, x, y, 13 if key == 'name' else 18, 13 if key == 'name' else 18, rng, pen, 0.9)
    level = rng.choice([0.3, 0.6, 0.8, 1.0, 1.0, 1.2])
    out = photo(img, rng, level)
    side = rng.choice([1800, 2600, 3200, 4000])
    k = side / max(out.shape[:2]); out = cv2.resize(out, None, fx=k, fy=k, interpolation=cv2.INTER_AREA)
    return d, out, ans, [len(b['rows']) for b in blocks]

if __name__ == '__main__':
    n0, n1 = int(sys.argv[1]), int(sys.argv[2])
    os.makedirs('imgs', exist_ok=True)
    T = json.load(open('truth2.json')) if os.path.exists('truth2.json') and n0 > 0 else {}
    for i in range(n0, n1):
        rng = random.Random(f'g{i}')
        d, out, ans, blocks = make(i, rng)
        k = f'g{i:03d}'
        cv2.imwrite(f'imgs/{k}.jpg', out, [cv2.IMWRITE_JPEG_QUALITY, rng.randint(80, 92)])
        T[k] = {'ans': ''.join(ans), 'opts': d['nopt'], 'blocks': blocks, 'd': d}
    json.dump(T, open('truth2.json', 'w'))
    print(len(T), 'sheets')
