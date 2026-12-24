"""Tanam hasil build GUI (folder dist/) ke firmware sebagai src/gui_files.h.

Pakai:
    cd <folder gui> && npm run build
    python tools/embed_gui.py <folder gui>/dist

Setiap file di-gzip lalu ditulis sebagai array byte; net.cpp menyajikannya
di http://<alamat-esp>/ dengan header Content-Encoding: gzip.
"""
import gzip
import mimetypes
import os
import sys

MIME = {".html": "text/html", ".js": "application/javascript", ".css": "text/css",
        ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg",
        ".ico": "image/x-icon", ".json": "application/json", ".woff2": "font/woff2"}


def main():
    if len(sys.argv) < 2:
        sys.exit("pakai: python tools/embed_gui.py <folder dist>")
    dist = sys.argv[1]
    out = os.path.join(os.path.dirname(__file__), "..", "src", "gui_files.h")
    files = []
    for root, _, names in os.walk(dist):
        for n in sorted(names):
            p = os.path.join(root, n)
            rel = "/" + os.path.relpath(p, dist).replace(os.sep, "/")
            ext = os.path.splitext(n)[1].lower()
            mime = MIME.get(ext) or mimetypes.guess_type(n)[0] or "application/octet-stream"
            with open(p, "rb") as f:
                data = gzip.compress(f.read(), 9, mtime=0)
            files.append((rel, mime, data, rel.startswith("/assets/")))
    lines = ["// DIBUAT OTOMATIS oleh tools/embed_gui.py — jangan diedit manual.",
             "#pragma once", "#include <Arduino.h>", "",
             "struct GuiFile { const char *path; const char *mime; const uint8_t *data;"
             " size_t len; bool immutable; };", ""]
    total = 0
    for i, (rel, mime, data, _) in enumerate(files):
        total += len(data)
        lines.append(f"// {rel} ({len(data)} B gzip)")
        lines.append(f"static const uint8_t GUI_F{i}[] PROGMEM = {{")
        for k in range(0, len(data), 24):
            lines.append("  " + ",".join(str(b) for b in data[k:k + 24]) + ",")
        lines.append("};")
    lines.append("")
    lines.append("static const GuiFile GUI_FILES[] = {")
    for i, (rel, mime, data, imm) in enumerate(files):
        lines.append(f'  {{"{rel}", "{mime}", GUI_F{i}, {len(data)}, {"true" if imm else "false"}}},')
    lines.append("};")
    lines.append(f"static const size_t GUI_FILES_N = {len(files)};")
    with open(out, "w", encoding="utf-8", newline="\n") as f:
        f.write("\n".join(lines) + "\n")
    print(f"{len(files)} file, total {total / 1024:.1f} KB gzip -> {os.path.normpath(out)}")
    for rel, _, data, _ in files:
        print(f"  {rel}: {len(data) / 1024:.1f} KB")


if __name__ == "__main__":
    main()
