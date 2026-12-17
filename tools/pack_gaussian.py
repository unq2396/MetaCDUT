from pathlib import Path
import json,sys,zipfile
from collections import defaultdict

source=Path(sys.argv[1])
output=Path(__file__).resolve().parents[1]/'public'/'gaussian'
output.mkdir(exist_ok=True)
tiles=[]
for name in json.loads((source/'tiles.json').read_bytes())['blocks']:
    path=source/name
    info=json.loads(path.read_bytes())
    tile=int(path.parent.name.split('_')[-1])
    levels=defaultdict(list)
    for rel in info['filenames']:
        meta=path.parent/rel
        data=json.loads(meta.read_bytes())
        level,chunk=map(int,meta.parent.name.split('_'))
        out=output/f'{tile}-{level}-{chunk}.sog'
        images=[img for part in data.values() if isinstance(part,dict) for img in part.get('files',[])]
        if not out.exists():
            tmp=out.with_suffix('.tmp')
            with zipfile.ZipFile(tmp,'w',compression=zipfile.ZIP_STORED) as z:
                for item in ['meta.json',*images]:
                    z.write(meta.parent/item,item)
            tmp.replace(out)
        levels[level].append(dict(file=out.name,count=data['count']))
    assert len(levels)==6
    tiles.append(dict(id=tile,levels=levels))
assert len({c['file'] for t in tiles for level in t['levels'].values() for c in level})==sum(len(level) for t in tiles for level in t['levels'].values())
(output/'index.json').write_text(json.dumps(tiles,separators=(',',':')),encoding='utf8')
print(len(tiles),len(list(output.glob('*.sog'))))
