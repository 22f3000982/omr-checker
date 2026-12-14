# Four printable A4 OMR answer sheets, 50 questions each (300 dpi PNG + one PDF).
import cairocffi as cairo, math, os

DPI = 300; MM = DPI / 25.4
PW, PH = round(210 * MM), round(297 * MM)
L = 'ABCD'
REC = None   # when a list: answer bubbles are recorded as (q, option, x_mm, y_mm, rx_mm, ry_mm)
def rec(q, o, x, y, rx, ry=None):
    if REC is not None: REC.append((q, o, x, y, rx, ry or rx))

class C:
    def __init__(s, surf, col, scale=1.0):
        s.c = cairo.Context(surf); s.c.scale(scale, scale); s.col = col
        s.c.set_source_rgb(1, 1, 1); s.c.paint()
    def rgb(s, c): s.c.set_source_rgb(*c)
    def text(s, x, y, t, size, col=None, bold=True, align='l', font='DejaVu Sans'):
        c = s.c; c.new_path(); s.rgb(col or s.col)
        c.select_font_face(font, cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_BOLD if bold else cairo.FONT_WEIGHT_NORMAL)
        c.set_font_size(size * MM); xb, yb, w, h = c.text_extents(t)[:4]
        dx = {'l': -xb, 'c': -(w / 2 + xb), 'r': -(w + xb)}[align]
        c.move_to(x * MM + dx, y * MM - (h / 2 + yb)); c.show_text(t)
    def rect(s, x, y, w, h, fill=None, line=None, lw=0.35, r=0):
        c = s.c; c.new_path()
        X, Y, W, H, R = x * MM, y * MM, w * MM, h * MM, r * MM
        if R:
            c.arc(X + W - R, Y + R, R, -math.pi / 2, 0); c.arc(X + W - R, Y + H - R, R, 0, math.pi / 2)
            c.arc(X + R, Y + H - R, R, math.pi / 2, math.pi); c.arc(X + R, Y + R, R, math.pi, 1.5 * math.pi); c.close_path()
        else: c.rectangle(X, Y, W, H)
        if fill: s.rgb(fill); c.fill_preserve()
        if line is not False: s.rgb(line or s.col); c.set_line_width(lw * MM); c.stroke()
        else: c.new_path()
    def line(s, x1, y1, x2, y2, lw=0.3, col=None, dash=None):
        c = s.c; c.new_path(); s.rgb(col or s.col); c.set_line_width(lw * MM)
        if dash: c.set_dash([d * MM for d in dash])
        c.move_to(x1 * MM, y1 * MM); c.line_to(x2 * MM, y2 * MM); c.stroke(); c.set_dash([])
    def bubble(s, x, y, rx, ry=None, label=None, lw=0.3, fill=None, lsize=None):
        ry = ry or rx; c = s.c; c.new_path(); c.save(); c.translate(x * MM, y * MM); c.scale(rx * MM, ry * MM)
        c.arc(0, 0, 1, 0, 2 * math.pi); c.restore()
        if fill: s.rgb(fill); c.fill_preserve()
        s.rgb(s.col); c.set_line_width(lw * MM); c.stroke()
        if label: s.text(x, y + 0.05, label, lsize or ry * 1.15, bold=False, align='c')

def light(c, k): return tuple(1 - (1 - v) * k for v in c)
BLACK = (0.1, 0.1, 0.1)

def methods(d, x, y, r=1.7):
    d.text(x, y, 'CORRECT', 2.4); d.text(x, y + 5.5, 'WRONG', 2.4)
    for i in range(4): d.bubble(x + 20 + i * 5, y, r, fill=BLACK if i == 2 else None)
    xs = x + 20
    for i, k in enumerate(['tick', 'cross', 'dot', 'half']):
        cx, cy = xs + i * 5, y + 5.5; d.bubble(cx, cy, r)
        c = d.c; d.rgb(BLACK); c.set_line_width(0.35 * MM); c.new_path()
        if k == 'tick': c.move_to((cx - 1) * MM, cy * MM); c.line_to((cx - 0.2) * MM, (cy + 0.9) * MM); c.line_to((cx + 1.2) * MM, (cy - 1) * MM); c.stroke()
        if k == 'cross': c.move_to((cx - 1) * MM, (cy - 1) * MM); c.line_to((cx + 1) * MM, (cy + 1) * MM); c.move_to((cx + 1) * MM, (cy - 1) * MM); c.line_to((cx - 1) * MM, (cy + 1) * MM); c.stroke()
        if k == 'dot': c.arc(cx * MM, cy * MM, 0.5 * MM, 0, 7); c.fill()
        if k == 'half': c.arc(cx * MM, cy * MM, r * MM * 0.85, -math.pi / 2, math.pi / 2); c.close_path(); c.fill()

def rollgrid(d, x, y, n, r, sp, title='ROLL NO.', head=None):
    d.text(x, y, title, 2.8)
    for i in range(n): d.rect(x + i * sp - r - 0.3, y + 2.5, sp - 0.6, 6, line=None, lw=0.3)
    for j in range(10):
        for i in range(n): d.bubble(x + i * sp, y + 12 + j * sp * 1.02, r, label=str(j), lsize=r * 1.2)
    return y + 12 + 10 * sp * 1.02

def field(d, x, y, w, label, h=8.5):
    d.text(x, y + 3, label, 2.6); d.line(x + len(label) * 1.75 + 2, y + h - 2.5, x + w, y + h - 2.5, lw=0.25, col=light(d.col, 0.6))

# ---------------- Design 1: maroon, 5 blocks of 10, letters in circles ----------------
def design1(surf, scale=1):
    col = (0.61, 0.11, 0.26); d = C(surf, col, scale)
    d.rect(8, 8, 194, 281, line=col, lw=0.6, r=3)
    d.rect(8, 8, 194, 18, fill=col, line=False, r=3); d.rect(8, 18, 194, 8, fill=col, line=False)
    d.text(105, 15.5, 'OMR ANSWER SHEET', 7, col=(1, 1, 1), align='c'); d.text(105, 22.5, '50 Questions  ·  4 Options (A B C D)', 3, col=(1, 0.88, 0.92), bold=False, align='c')
    field(d, 14, 31, 118, 'Institute:'); field(d, 14, 41, 118, "Student's Name:"); field(d, 14, 51, 57, 'Test:'); field(d, 75, 51, 57, 'Date:'); field(d, 14, 61, 57, 'Class / Batch:'); field(d, 75, 61, 57, 'Stream:')
    rollgrid(d, 141, 33, 5, 1.9, 5.6)
    d.rect(14, 73, 118, 29, line=light(col, 0.5), lw=0.3, r=2)
    d.text(18, 78, 'INSTRUCTIONS', 2.8)
    for k, t in enumerate(['Use a blue or black ball pen only.', 'Fill the circle completely and darkly.', 'Do not fold, tear or make stray marks.', 'Only one answer per question.']):
        d.text(18, 83.5 + k * 4.2, '•  ' + t, 2.4, col=BLACK, bold=False)
    methods(d, 92, 84)
    top = 112; bw = 36.6; gap = 2.5; x0 = 105 - (5 * bw + 4 * gap) / 2
    for b in range(5):
        bx = x0 + b * (bw + gap)
        d.rect(bx, top, bw, 165, line=col, lw=0.4, r=1.5)
        d.rect(bx, top, bw, 8, fill=col, line=False, r=1.5); d.rect(bx, top + 4, bw, 4, fill=col, line=False)
        d.text(bx + bw / 2, top + 4.2, f'Q {b * 10 + 1} – {b * 10 + 10}', 2.9, col=(1, 1, 1), align='c')
        for r in range(10):
            cy = top + 16 + r * 15.2
            if r % 2 == 0: d.rect(bx + 0.5, cy - 7.6, bw - 1, 15.2, fill=light(col, 0.07), line=False)
            d.text(bx + 2.6, cy, f'{b * 10 + r + 1:02d}', 3.2, align='l')
            for o in range(4): d.bubble(bx + 13 + o * 6.6, cy, 2.5, label=L[o], lsize=2.7); rec(b * 10 + r + 1, o, bx + 13 + o * 6.6, cy, 2.5)
    d.line(14, 282, 196, 282, lw=0.25, col=light(col, 0.5))
    d.text(14, 285.5, "Student's signature: ______________________", 2.5, col=BLACK, bold=False)
    d.text(196, 285.5, "Invigilator's signature: ______________________", 2.5, col=BLACK, bold=False, align='r')

# ---------------- Design 2: blue, 2 big columns of 25, ovals, stripes ----------------
def design2(surf, scale=1):
    col = (0.11, 0.30, 0.66); d = C(surf, col, scale)
    for y in range(18, 286, 8): d.rect(3, y, 5, 2.2, fill=BLACK, line=False); d.rect(202, y, 5, 2.2, fill=BLACK, line=False)
    d.text(105, 14, 'ANSWER SHEET', 8, align='c'); d.text(105, 21, 'Objective Test  ·  Questions 1 – 50', 3.2, bold=False, align='c', col=BLACK)
    d.rect(14, 27, 182, 44, line=col, lw=0.45, r=2)
    field(d, 18, 30, 110, 'Name:'); field(d, 18, 40, 110, 'Institute:'); field(d, 18, 50, 52, 'Test Code:'); field(d, 76, 50, 52, 'Date:'); field(d, 18, 60, 110, 'Batch / Class:')
    d.line(134, 29, 134, 69, lw=0.3, col=light(col, 0.5))
    d.text(139, 33, 'SET', 2.8)
    for i, t in enumerate('ABCD'): d.bubble(152 + i * 9, 33, 2.4, label=t, lsize=2.6)
    d.text(139, 44, 'Mark like this:', 2.4, col=BLACK, bold=False)
    for i in range(4): d.bubble(165 + i * 6.5, 44, 2.6, 1.8, fill=BLACK if i == 1 else None)
    d.text(139, 54, 'Use dark blue / black pen.', 2.3, col=BLACK, bold=False); d.text(139, 59, 'Fill the oval fully.', 2.3, col=BLACK, bold=False); d.text(139, 64, 'No cutting or overwriting.', 2.3, col=BLACK, bold=False)
    top = 79; colw = 84
    for b in range(2):
        bx = 18 + b * (colw + 6)
        d.rect(bx, top, colw, 200, line=col, lw=0.45, r=2)
        d.text(bx + 9, top + 5, 'Q.No.', 2.6, align='c')
        for o in range(4): d.text(bx + 30 + o * 14, top + 5, L[o], 3.4, align='c')
        d.line(bx, top + 9, bx + colw, top + 9, lw=0.35)
        for r in range(25):
            cy = top + 14.5 + r * 7.6
            if r % 2 == 1: d.rect(bx + 0.4, cy - 3.8, colw - 0.8, 7.6, fill=light(col, 0.08), line=False)
            if r % 5 == 4 and r < 24: d.line(bx + 2, cy + 3.8, bx + colw - 2, cy + 3.8, lw=0.2, col=light(col, 0.45))
            d.text(bx + 9, cy, f'{b * 25 + r + 1:02d}', 3.4, align='c', col=BLACK)
            for o in range(4): d.bubble(bx + 30 + o * 14, cy, 3.6, 2.3); rec(b * 25 + r + 1, o, bx + 30 + o * 14, cy, 3.6, 2.3)
    d.text(105, 287, 'Check that your name and test code are filled before handing over the sheet.', 2.5, bold=False, align='c', col=BLACK)

# ---------------- Design 3: green, 3 blocks on top + 2 below, digits in circles ----------------
def design3(surf, scale=1):
    col = (0.08, 0.45, 0.25); d = C(surf, col, scale)
    d.rect(10, 10, 190, 277, line=col, lw=0.5)
    d.rect(10, 10, 190, 13, fill=light(col, 0.12), line=col, lw=0.5)
    d.text(105, 16.5, 'TEST ANSWER SHEET  (OMR)', 6, align='c')
    field(d, 15, 27, 115, 'Name of Student:'); field(d, 15, 37, 115, 'Institute / School:'); field(d, 15, 47, 55, 'Subject:'); field(d, 75, 47, 55, 'Date:')
    field(d, 15, 57, 55, 'Class:'); field(d, 75, 57, 55, 'Roll No.:')
    rollgrid(d, 142, 27, 4, 1.8, 5.0, title='ROLL NUMBER')
    d.rect(15, 69, 115, 16, line=light(col, 0.5), lw=0.3)
    d.text(18, 73.5, 'Darken one circle per question with a black/blue pen.', 2.5, col=BLACK, bold=False)
    d.text(18, 79.5, 'Options: 1 = A, 2 = B, 3 = C, 4 = D', 2.5, col=BLACK, bold=False)
    for i in range(4): d.bubble(100 + i * 6.5, 79.5, 2.2, fill=BLACK if i == 0 else None)
    def block(bx, by, q0):
        bw, bh = 54, 88
        d.rect(bx, by, bw, bh, line=col, lw=0.45)
        d.rect(bx, by, bw, 8, fill=col, line=False)
        d.text(bx + 8, by + 4, 'Q.No', 2.6, col=(1, 1, 1), align='c'); d.text(bx + 34, by + 4, 'ANSWER', 2.8, col=(1, 1, 1), align='c')
        for r in range(10):
            cy = by + 13.5 + r * 7.7
            d.text(bx + 8, cy, f'{q0 + r}.', 3.2, align='c', col=BLACK)
            for o in range(4): d.bubble(bx + 21 + o * 8.6, cy, 2.7, label=str(o + 1), lsize=2.8); rec(q0 + r, o, bx + 21 + o * 8.6, cy, 2.7)
    for b in range(3): block(17 + b * 60, 93, 1 + b * 10)
    for b in range(2): block(47 + b * 60, 190, 31 + b * 10)
    d.text(105, 284, 'Signature of student: ____________________      Signature of invigilator: ____________________', 2.4, bold=False, align='c', col=BLACK)

# ---------------- Design 4: black, NEET style, 4 columns, letters above ----------------
def design4(surf, scale=1):
    col = (0.12, 0.12, 0.12); d = C(surf, col, scale)
    for y in range(20, 284, 6): d.rect(4, y, 6, 2.4, fill=BLACK, line=False)
    for x0, y0 in [(10, 10), (194, 10), (10, 281), (194, 281)]: d.rect(x0, y0, 6, 6, fill=BLACK, line=False)
    d.text(105, 14.5, 'OMR RESPONSE SHEET', 7, align='c'); d.text(105, 21, 'Total Questions: 50     Marking: +4 / –1', 2.9, bold=False, align='c')
    d.rect(16, 26, 178, 72, line=col, lw=0.4)
    field(d, 20, 29, 100, 'Candidate Name:'); field(d, 20, 39, 100, 'Centre / Institute:'); field(d, 20, 49, 48, 'Test No.:'); field(d, 72, 49, 48, 'Date:')
    d.text(20, 63, 'BOOKLET CODE', 2.6)
    for i, t in enumerate('PQRS'): d.bubble(52 + i * 8, 63, 2.4, label=t, lsize=2.6)
    d.text(20, 73, 'Correct:', 2.5, bold=False)
    for i in range(4): d.bubble(38 + i * 6, 73, 2.0, fill=BLACK if i == 3 else None)
    d.text(66, 73, 'Wrong:', 2.5, bold=False)
    for i in range(3): d.bubble(80 + i * 6, 73, 2.0)
    d.line(79, 72, 81, 74, lw=0.4); d.line(81, 72, 79, 74, lw=0.4); d.c.new_path(); d.c.arc(86 * MM, 73 * MM, 0.5 * MM, 0, 7); d.c.fill()
    d.line(128, 26, 128, 98, lw=0.3)
    rollgrid(d, 136, 30, 6, 1.9, 5.6, title='ROLL NUMBER')
    top = 104; cols = [(1, 13), (14, 13), (27, 12), (39, 12)]; cw = 42
    for b, (q0, n) in enumerate(cols):
        bx = 18 + b * (cw + 2.7)
        d.rect(bx, top, cw, 176, line=col, lw=0.35)
        for o in range(4): d.text(bx + 15 + o * 6.6, top + 4.5, L[o], 3, align='c')
        d.line(bx, top + 8, bx + cw, top + 8, lw=0.3)
        for r in range(n):
            cy = top + 15 + r * 12.7
            d.text(bx + 4, cy, f'{q0 + r}', 3.2, align='l')
            for o in range(4): d.bubble(bx + 15 + o * 6.6, cy, 2.3); rec(q0 + r, o, bx + 15 + o * 6.6, cy, 2.3)
            if r < n - 1: d.line(bx + 2, cy + 6.35, bx + cw - 2, cy + 6.35, lw=0.15, col=(0.75, 0.75, 0.75), dash=[0.8, 0.8])
    d.text(105, 285, 'Do not write anything outside the boxes. Do not fold this sheet.', 2.4, bold=False, align='c')

DESIGNS = [('1-maroon-5-blocks', design1), ('2-blue-2-columns', design2), ('3-green-3+2-blocks', design3), ('4-black-neet-style', design4)]
if __name__ == '__main__':
    os.makedirs('out', exist_ok=True)
    pdf = cairo.PDFSurface('out/OMR-Sheets-50Q-4-designs.pdf', 595.276, 841.89)
    for name, fn in DESIGNS:
        s = cairo.ImageSurface(cairo.FORMAT_RGB24, PW, PH); fn(s); s.write_to_png(f'out/OMR-{name}.png')
        fn(pdf, scale=72 / DPI); pdf.show_page()
    pdf.finish(); print('done')
