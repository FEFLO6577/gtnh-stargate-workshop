#!/usr/bin/env python3
"""Compare stdout of EngineParity runs (original reference vs recovered)."""
import json, math, re, sys
a, b = (open(p,encoding="utf-8").read().splitlines() for p in sys.argv[1:3])
assert len(a)==len(b),(len(a),len(b))
numbers=re.compile(r"[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[Ee][-+]?\d+)?")
for i,(x,y) in enumerate(zip(a,b),1):
    if x==y:continue
    if x.startswith("SAVE ") and y.startswith("SAVE "):
        xx,yy=json.loads(x[5:]),json.loads(y[5:])
        xx.pop("ts",None);yy.pop("ts",None)
        assert xx==yy,("save differs",i)
        continue
    if x.startswith(("[","GRID ","NODE ")) and y.startswith(("[","GRID ","NODE ")):
        xx,yy=numbers.findall(x),numbers.findall(y)
        if len(xx)==len(yy) and all(math.isclose(float(k),float(l),rel_tol=1e-9,abs_tol=1e-8) for k,l in zip(xx,yy)):continue
    raise AssertionError((i,x,y))
print(f"PASS: {len(a)} comparison lines; save matches excluding timestamp")
