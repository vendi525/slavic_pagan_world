"""Make the free downloadable guide PDFs from the website's guide pages,
so the PDF always says the same as the page.

Run from the site root after editing pages/guide.md or cs/guide.md:
    python3 tools/guide_pdf.py
Needs: pip install pymupdf pillow numpy
Writes: assets/guide/kolo-svaroga-2027-guide-en.pdf and ...-cs.pdf, plus preview
images of each page (-1.webp, -1-thumb.webp, ...) for the guide pages.
"""
import re, io, html, pathlib
import numpy as np
import fitz
from PIL import Image, ImageDraw

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / 'assets' / 'guide'
FONTS = {'mono': '/System/Library/Fonts/Supplemental/Courier New Bold.ttf',
         'serif': '/System/Library/Fonts/Supplemental/Georgia.ttf',
         'serifb': '/System/Library/Fonts/Supplemental/Georgia Bold.ttf',
         'serifi': '/System/Library/Fonts/Supplemental/Georgia Italic.ttf'}
BG, INK, ACCENT, RED = (252, 246, 234), '#2b2219', '#5a0505', (138, 47, 30)

LANGS = {
    'en': dict(src='pages/guide.md', url='slavicpaganworld.com/guide',
               kicker='KOLO SVAROGA 2027 · THE WHEEL OF SVAROG',
               foot='Free guide to the Kolo Svaroga 2027 Slavic pagan calendar'),
    'cs': dict(src='cs/guide.md', url='slavicpaganworld.com/cs/guide',
               kicker='KOLO SVAROGA 2027 · SVAROGOVO KOLO',
               foot='Průvodce zdarma ke kalendáři Kolo Svaroga 2027'),
}

def parse(md):
    front, body = md.split('---', 2)[1:]
    body = re.sub(r'<div class="guide-download">.*?\n</div>\n', '', body, flags=re.S)  # the page's download box
    title = re.search(r'^title:\s*"(.*)"', front, re.M).group(1)
    intro, sections = [], []
    for line in body.strip().splitlines():
        if line.startswith('## '):
            sections.append((line[3:].strip(), []))
        elif line.startswith('- ') and sections:
            sections[-1][1].append(line[2:].strip())
        elif line.strip() and not sections and not line.lstrip().startswith('<'):
            intro.append(line.strip())
    return title, ' '.join(intro), sections

def inline(s):
    s = re.sub(r'\[([^\]]+)\]\([^)]+\)', r'\1', s)        # drop link targets
    s = html.escape(s, quote=False)
    return re.sub(r'\*\*(.+?)\*\*', r'<b>\1</b>', s)

def band_png(width_px, cell=6):
    """Horizontal cross-stitch band (same motif as the Etsy photos)."""
    P, Hc = 16, 15
    cols = width_px // cell
    g = np.zeros((Hc, cols), int)
    for c in range(cols):
        g[0, c] = g[Hc - 1, c] = 1
        if c % 2 == 0: g[2, c] = g[Hc - 3, c] = 2
        cc = c % P; dx = cc - P // 2; mid = Hc // 2
        for r in range(4, Hc - 4):
            dy = r - mid; d = abs(dx) + abs(dy)
            if d == 5: g[r, c] = 1
            elif d == 3 and (dx == 0 or dy == 0): g[r, c] = 2
            elif d <= 1: g[r, c] = 2 if d == 0 else 1
        if cc == 0:
            for r in (mid - 1, mid, mid + 1): g[r, c] = 1
    im = Image.new('RGB', (cols * cell, Hc * cell), BG)
    d = ImageDraw.Draw(im); lw = 2
    colours = {1: RED, 2: (217, 130, 43)}
    for r in range(Hc):
        for c in range(cols):
            if g[r, c]:
                x0, y0, x1, y1 = c * cell + 1, r * cell + 1, (c + 1) * cell - 2, (r + 1) * cell - 2
                d.line((x0, y0, x1, y1), fill=colours[g[r, c]], width=lw)
                d.line((x0, y1, x1, y0), fill=colours[g[r, c]], width=lw)
    buf = io.BytesIO(); im.save(buf, 'PNG'); return buf.getvalue()

CSS = f"""
@font-face {{font-family: mono; src: url("Courier New Bold.ttf");}}
@font-face {{font-family: serif; src: url("Georgia.ttf");}}
@font-face {{font-family: serif; font-weight: bold; src: url("Georgia Bold.ttf");}}
@font-face {{font-family: serif; font-style: italic; src: url("Georgia Italic.ttf");}}
body {{font-family: serif; font-size: 10.5pt; color: {INK}; line-height: 1.45;}}
.kicker {{font-family: mono; font-size: 9pt; color: {ACCENT}; letter-spacing: 1px; margin: 0 0 4pt 0;}}
h1 {{font-family: mono; font-size: 21pt; color: {ACCENT}; margin: 0 0 8pt 0; line-height: 1.15;}}
.intro {{font-style: italic; margin: 0 0 6pt 0;}}
h2 {{font-family: mono; font-size: 13.5pt; color: {ACCENT}; margin: 16pt 0 6pt 0; text-transform: uppercase;}}
p.item {{margin: 0 0 5pt 0;}}
"""

def build(lang):
    cfg = LANGS[lang]
    title, intro, sections = parse((ROOT / cfg['src']).read_text(encoding='utf-8'))
    parts = [f'<p class="kicker">{cfg["kicker"]}</p>', f'<h1>{inline(title)}</h1>']
    if intro: parts.append(f'<p class="intro">{inline(intro)}</p>')
    for head, items in sections:
        parts.append(f'<h2>{inline(head)}</h2>')
        parts += [f'<p class="item">{inline(it)}</p>' for it in items]
    story = fitz.Story(html=''.join(parts), user_css=CSS,
                       archive=fitz.Archive('/System/Library/Fonts/Supplemental'))

    W, H = fitz.paper_size('a4')
    M = 54
    band = band_png(1600)
    band_h = (W - 2 * M) * 90 / 1596
    content = fitz.Rect(M, M + band_h + 18, W - M, H - M - 30)
    buf = io.BytesIO()
    writer = fitz.DocumentWriter(buf)
    more = 1
    while more:
        dev = writer.begin_page(fitz.Rect(0, 0, W, H))
        more, _ = story.place(content)
        story.draw(dev)
        writer.end_page()
    writer.close()

    doc = fitz.open('pdf', buf.getvalue())
    out = fitz.open()
    for i, src in enumerate(doc):
        p = out.new_page(width=W, height=H)
        p.draw_rect(p.rect, color=None, fill=[c / 255 for c in BG])
        p.insert_image(fitz.Rect(M, M, W - M, M + band_h), stream=band)
        p.show_pdf_page(p.rect, doc, i)
        p.insert_text((M, H - M + 4), f'{cfg["foot"]} · {cfg["url"]}', fontsize=8,
                      fontfile=FONTS['serif'], fontname='g', color=(0.42, 0.33, 0.25))
        p.insert_text((W - M - 20, H - M + 4), f'{i + 1}/{len(doc)}', fontsize=8,
                      fontfile=FONTS['serif'], fontname='g', color=(0.42, 0.33, 0.25))
    out.set_metadata({'title': f'Kolo Svaroga 2027 – {title}', 'author': 'Iza Vene · Slavic Pagan World'})
    OUT.mkdir(parents=True, exist_ok=True)
    path = OUT / f'kolo-svaroga-2027-guide-{lang}.pdf'
    out.subset_fonts()
    out.save(path, garbage=4, deflate=True)
    for i, pg in enumerate(out):                     # preview images for the website
        pix = pg.get_pixmap(dpi=110)
        im = Image.frombytes('RGB', (pix.width, pix.height), pix.samples)
        base = OUT / f'kolo-svaroga-2027-guide-{lang}-{i + 1}'
        im.resize((900, round(900 * im.height / im.width)), Image.LANCZOS).save(f'{base}.webp', quality=82)
        im.resize((240, round(240 * im.height / im.width)), Image.LANCZOS).save(f'{base}-thumb.webp', quality=80)
    print(path, len(out), 'pages', path.stat().st_size // 1024, 'KB')

if __name__ == '__main__':
    for lang in LANGS: build(lang)
