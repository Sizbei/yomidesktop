import json,sys,collections
rs=json.loads([l for l in open(sys.argv[1]) if l.startswith('[')][-1])
by=collections.OrderedDict()
for r in rs: by.setdefault((r['sweep']['page'],r['sweep']['query'],r['sweep']['w'],r['sweep']['h']),[]).append(r)
tp=tf=0
for k,v in by.items():
    f=[r for r in v if not r['pass']]; tp+=len(v)-len(f); tf+=len(f)
    print(f"{k[0]:5} {k[2]}x{k[3]} {k[1]:32} pass {len(v)-len(f):3} fail {len(f)}")
    for r in f: print(f"    #{r['id']} {r['name'][:70]} -> {r['detail'][:200]}")
print('TOTAL pass',tp,'fail',tf)
