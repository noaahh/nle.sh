# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow"]
# ///
"""The mountains around the walk, coarser than the walk itself, for the view on
the 404 page. Reads public Terrarium tiles and writes terrain/oberland.json:
`dem` = [width, height, lowest, highest, cell in metres, base64 of 16-bit
little-endian heights], `origin` = the north-west corner in metres east and
south of the shelter. uv run tools/peaks.py
"""
import base64, io, json, math, struct, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
WEST, SOUTH, EAST, NORTH = 7.78, 46.50, 8.26, 46.80
CELL, ZOOM, SHELTER = 130, 12, (46.6710487589473, 8.004788380908192)

near = json.loads((ROOT / "terrain/schynige-platte.json").read_text())
gw, gh, _, _, cell = near["dem"][:5]
w, s, e, n = near["bbox"]
kx, ky = (gw - 1) * cell / (e - w), (gh - 1) * cell / (n - s)  # same scale as the inner map


def pixel(lat, lon):
    size = 256 * 2**ZOOM
    return (lon + 180) / 360 * size, (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * size


def tile(at):
    url = f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{ZOOM}/{at[0]}/{at[1]}.png"
    with urllib.request.urlopen(url, timeout=30) as r:
        return at, Image.open(io.BytesIO(r.read())).convert("RGB").load()


(x0, y0), (x1, y1) = pixel(NORTH, WEST), pixel(SOUTH, EAST)
wanted = [(x, y) for x in range(int(x0) // 256, int(x1 + 2) // 256 + 1) for y in range(int(y0) // 256, int(y1 + 2) // 256 + 1)]
with ThreadPoolExecutor(8) as pool:
    tiles = dict(pool.map(tile, wanted))


def height(lat, lon):
    x, y = pixel(lat, lon)
    i, j, h = int(x), int(y), 0
    for dx, dy in ((0, 0), (1, 0), (0, 1), (1, 1)):
        r, g, b = tiles[(i + dx) // 256, (j + dy) // 256][(i + dx) % 256, (j + dy) % 256]
        h += (r * 256 + g + b / 256 - 32768) * (x - i if dx else 1 - x + i) * (y - j if dy else 1 - y + j)
    return h


cols, rows = int((EAST - WEST) * kx / CELL) + 1, int((NORTH - SOUTH) * ky / CELL) + 1
grid = [height(NORTH - j * CELL / ky, WEST + i * CELL / kx) for j in range(rows) for i in range(cols)]
lo, hi = min(grid), max(grid)
data = b"".join(struct.pack("<H", round((h - lo) / (hi - lo) * 65535)) for h in grid)
out = ROOT / "terrain/oberland.json"
out.write_text(json.dumps({
    "source": "Terrarium", "sourceUrl": "https://github.com/tilezen/joerd/blob/master/docs/attribution.md",
    "origin": [round((WEST - SHELTER[1]) * kx, 1), round((SHELTER[0] - NORTH) * ky, 1)],
    "dem": [cols, rows, round(lo, 1), round(hi, 1), CELL, base64.b64encode(data).decode()],
}, separators=(",", ":")))
print(f"{len(tiles)} tiles, {cols} x {rows}, {lo:.0f} to {hi:.0f} m, {out.stat().st_size // 1024} KB")
