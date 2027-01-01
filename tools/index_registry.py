"""Build offline reference data; raw exports and installed mods remain outside version control."""
import json,re,collections,sys
from pathlib import Path
root=Path(sys.argv[1])
out=Path('app/src/main/assets/registry')
out.mkdir(exist_ok=True)
def write(key,obj):
    (out/(str(key)+'.json')).write_bytes(json.dumps(obj,ensure_ascii=False,separators=(',',':')).encode())
def clean(x):
    return re.sub('§.', '', x or '')
machines=[]
for id,key,label,cls,multi,groups in map(json.loads,(root/'machines.ndjson').open(encoding='utf8')):
    if multi or groups:
        mod='GTNL' if cls.startswith('com.science.') else 'TST' if cls.startswith('com.Nxer.') else 'GTNH'
        machines.append([id,clean(label) or key,mod,multi,groups,cls.split('.')[-1]])
ids={}
def compact(entries,fluid):
    result=[]
    for row in entries:
        if fluid:
            name,qty,nbt=row
            key=(name,'fluid')
        else:
            base,damage,qty,name,nbt=row
            key=(clean(name),base+'@'+str(damage))
        result.append([ids.setdefault(key,len(ids)),qty,int(nbt)])
    return result
groups=collections.defaultdict(list)
for r in map(json.loads,(root/'recipes.ndjson').open(encoding='utf8')):
    ins=compact(r[6],False)+compact(r[8],True)
    outs=compact(r[7],False)+compact(r[9],True)
    def chance(i):
        return [(r[i+4] or [])[k] if k<len(r[i+4] or []) else 10000 for k in range(len(r[i]))]
    groups[r[0]].append([*r[1:6],ins,outs, chance(6)+chance(8) if r[10] or r[12] else None,
        chance(7)+chance(9) if r[11] or r[13] else None,r[14]])
meta={}
for i,k in enumerate(sorted(groups)):
    rows=groups[k]
    write(i,rows)
    meta[k]=[i,len(rows)]
write('machines',machines)
write('maps',meta)
write('items',list(ids))
print(len(machines),len(groups),len(ids),sum(map(len,groups.values())))
