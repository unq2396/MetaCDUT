"""Build two lightweight mobile SOG layers from the cleaned local LOD5."""
import io
import json
import math
import zipfile
from pathlib import Path

import numpy as np
from PIL import Image

folder = Path(__file__).resolve().parents[1] / 'public' / 'gaussian'


def morton(v):
    x = v.astype(np.uint64) & 0xffff
    x = (x | x << 16) & 0x1f0000ff0000ff
    x = (x | x << 8) & 0x100f00f00f00f00f
    x = (x | x << 4) & 0x10c30c30c30c30c3
    return (x | x << 2) & 0x1249249249249249


def simplify(tile, level, target):
    chunk, = tile['levels']['5']
    with zipfile.ZipFile(folder / chunk['file']) as src:
        meta = json.loads(src.read('meta.json'))
        assert meta['version'] == 2 and meta['sh_degree'] == 0
        n = meta['count']
        images = {f: np.asarray(Image.open(io.BytesIO(src.read(f))).convert('RGBA')).reshape(-1,4)[:n]
                  for f in src.namelist() if f.endswith('.webp')}
    m = meta['means']
    low, high = [images[f][:,:3].astype(float) for f in m['files']]
    z = np.array(m['mins']) + (np.array(m['maxs'])-m['mins'])*(low+256*high)/65535
    xyz = np.sign(z)*np.expm1(abs(z))
    # Separate distant surfaces and preserve sharp color changes along a spatial curve.
    q = (xyz-xyz.min(0))*65534/max(np.ptp(xyz,axis=0))
    order = np.argsort(morton(q[:,0]) | morton(q[:,1])<<1 | morton(q[:,2])<<2)
    sh = images['sh0.webp'][order]
    color = np.array(meta['sh0']['codebook'])[sh[:,:3]]*.282095
    scales = np.array(meta['scales']['codebook'])[images['scales.webp'][order,:3]]
    mass = np.maximum(.001,sh[:,3]/255)*np.exp(np.sort(scales)[:,1:].sum(1))
    gap = np.linalg.norm(np.diff(xyz[order],axis=0),axis=1)
    gap += 1.5*np.linalg.norm(np.diff(color,axis=0),axis=1)
    cuts = np.sort(np.argpartition(gap,n-target)[n-target:])+1
    start = np.r_[0,cuts]
    group = np.repeat(np.arange(target),np.diff(np.r_[start,n]))
    total = np.add.reduceat(mass,start)
    center = np.add.reduceat(xyz[order]*mass[:,None],start,axis=0)/total[:,None]
    score = mass**.6/(.35+np.linalg.norm(xyz[order]-center[group],axis=1))
    best = np.maximum.reduceat(score,start)
    keep = np.minimum.reduceat(np.where(score==best[group],np.arange(n),n),start)
    # Keep the chosen splat's orientation and thickness. Expand its two broad axes
    # to compensate for the projected area lost to merging.
    logs = scales[keep].copy()
    growth = .5*np.log(np.clip(total/mass[keep],1,5))
    logs += growth[:,None]
    logs[np.arange(target),scales[keep].argmin(1)] -= growth
    book = np.linspace(logs.min(),logs.max(),256)
    meta['scales']['codebook'] = book.tolist()
    meta['count'] = target
    dest = folder / f"{tile['id']}-{level}-mobile.sog"
    tmp = dest.with_suffix('.tmp')
    width = math.ceil(math.sqrt(target)/4)*4
    height = math.ceil(target/(4*width))*4
    with zipfile.ZipFile(tmp,'w') as out:
        out.writestr('meta.json',json.dumps(meta,separators=(',',':')))
        for name,values in images.items():
            img = np.zeros((height,width,4),dtype=np.uint8)
            flat = img.reshape(-1,4)[:target]
            flat[:] = values[order[keep]]
            if name=='scales.webp':
                flat[:,:3] = np.searchsorted((book[:-1]+book[1:])/2,logs)
            buf=io.BytesIO()
            Image.fromarray(img).save(buf,'WEBP',lossless=True,exact=True,method=2)
            out.writestr(name,buf.getvalue())
    tmp.replace(dest)
    tile['levels'][str(level)] = [dict(file=dest.name,count=target)]


index = folder/'index.json'
tiles = json.loads(index.read_bytes())
counts = np.array([t['levels']['5'][0]['count'] for t in tiles])
for level, amount in [(6,1000000),(7,500000)]:
    targets = np.diff(np.r_[0,np.rint(counts.cumsum()*amount/counts.sum()).astype(int)])
    for tile,target in zip(tiles,targets):
        simplify(tile,level,int(target))
    print(level,targets.sum(),sum((folder/t['levels'][str(level)][0]['file']).stat().st_size for t in tiles),flush=True)
tmp = index.with_suffix('.tmp')
tmp.write_text(json.dumps(tiles,separators=(',',':')),encoding='utf8')
tmp.replace(index)
