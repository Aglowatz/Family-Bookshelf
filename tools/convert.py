"""Convert storybook PDFs into web-ready page pictures.

Usage:  python tools/convert.py OUT_DIR book1.pdf book2.pdf ...

For each PDF it writes OUT_DIR/<id>/p01.webp ... and cover.webp, and it
(re)writes OUT_DIR/books.js, the list the site reads.
Needs: poppler (pdftoppm, pdfinfo) and Pillow.
"""
import json, re, subprocess, sys, tempfile
from pathlib import Path
from PIL import Image

PAGE_W = 1086      # px width of a stored page
THUMB_W = 420      # px width of the shelf cover
QUALITY = 80


def slug(text):
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


def pdf_title(pdf):
    info = subprocess.run(["pdfinfo", str(pdf)], capture_output=True, text=True).stdout
    m = re.search(r"^Title:\s*(.+)$", info, re.M)
    if m and m.group(1).strip():
        return m.group(1).strip()
    name = re.sub(r"^[0-9a-f]{8}-", "", pdf.stem)
    return name.replace("_", " ")


def convert(pdf, out_dir):
    title = pdf_title(pdf)
    book_id = slug(title)
    dest = out_dir / book_id
    dest.mkdir(parents=True, exist_ok=True)
    pages = []
    with tempfile.TemporaryDirectory() as tmp:
        subprocess.run(["pdftoppm", "-r", "150", "-png", str(pdf), f"{tmp}/p"], check=True)
        for i, png in enumerate(sorted(Path(tmp).glob("p*.png")), start=1):
            im = Image.open(png).convert("RGB")
            if im.width > PAGE_W:
                im = im.resize((PAGE_W, round(im.height * PAGE_W / im.width)), Image.LANCZOS)
            name = f"p{i:02d}.webp"
            im.save(dest / name, quality=QUALITY)
            pages.append(name)
            if i == 1:
                ratio = im.width / im.height
                im.resize((THUMB_W, round(THUMB_W / ratio)), Image.LANCZOS).save(
                    dest / "cover.webp", quality=QUALITY)
    return {"id": book_id, "title": title, "ratio": round(ratio, 4),
            "cover": "cover.webp", "pages": pages}


def main():
    out_dir = Path(sys.argv[1])
    out_dir.mkdir(parents=True, exist_ok=True)
    books = [convert(Path(p), out_dir) for p in sys.argv[2:]]
    (out_dir / "books.js").write_text(
        "window.BOOKS = " + json.dumps(books, indent=1, ensure_ascii=False) + ";\n", encoding="utf-8")
    for b in books:
        print(b["id"], len(b["pages"]), "pages")


if __name__ == "__main__":
    main()
