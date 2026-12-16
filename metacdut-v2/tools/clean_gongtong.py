"""Remove the detached canopy above Gongtong from the local SOG copy only."""
import io
import json
import math
from pathlib import Path
import zipfile

import numpy as np
from PIL import Image

folder = Path(__file__).resolve().parents[1] / 'public' / 'gaussian'
index = folder / 'index.json'


def clean(chunk):
    source = folder / chunk['file'].replace('-clean.sog', '.sog')
    with zipfile.ZipFile(source) as original:
        meta = json.loads(original.read('meta.json'))
        means = meta['means']
        count = meta['count']
        if math.expm1(means['maxs'][2]) < 550:
            return 0
        assert meta['sh_degree'] == 0 and len(original.namelist()) == 6

        def pixels(name):
            return np.asarray(Image.open(io.BytesIO(original.read(name))).convert('RGBA'))

        low, high = [pixels(name).reshape(-1, 4)[:count, 2].astype(np.uint16)
                     for name in means['files']]
        # SOG stores signed log coordinates, split into low/high bytes. Z is positive here.
        z = np.expm1(means['mins'][2] + (low + 256 * high) / 65535 *
                     (means['maxs'][2] - means['mins'][2]))
        keep = z < 550
        if not keep.any() or keep.all() or z[keep].max() >= 540 or z[~keep].min() <= 570:
            raise ValueError(f'Unexpected height distribution in {source.name}')
        n = meta['count'] = int(keep.sum())
        dest = source.with_name(source.stem + '-clean.sog')
        tmp = dest.with_suffix('.tmp')
        with zipfile.ZipFile(tmp, 'w') as out:
            out.writestr('meta.json', json.dumps(meta))
            for name in original.namelist():
                if name == 'meta.json':
                    continue
                img = pixels(name)
                width = img.shape[1]
                height = 4 * math.ceil(n / (4 * width))
                result = np.zeros((height, width, 4), dtype=np.uint8)
                result.reshape(-1, 4)[:n] = img.reshape(-1, 4)[:count][keep]
                buf = io.BytesIO()
                Image.fromarray(result).save(buf, 'WEBP', lossless=True, exact=True, method=1)
                buf.seek(0)
                if not np.array_equal(np.asarray(Image.open(buf).convert('RGBA')), result):
                    raise ValueError(f'Lossless roundtrip failed for {name}')
                out.writestr(name, buf.getvalue())
        tmp.replace(dest)
        chunk.update(file=dest.name, count=n)
        print(source.name, count-n, round(z[keep].max(), 1), round(z[~keep].min(), 1), flush=True)
        return count-n


tiles = json.loads(index.read_bytes())
removed = [0]*6
for tile in tiles:
    if tile['id'] in (9, 11, 26):
        for level, chunks in tile['levels'].items():
            removed[int(level)] += sum(clean(chunk) for chunk in chunks)
tmp = index.with_suffix('.tmp')
tmp.write_text(json.dumps(tiles, separators=(',', ':')), encoding='utf8')
tmp.replace(index)
print('Removed per LOD', removed)
