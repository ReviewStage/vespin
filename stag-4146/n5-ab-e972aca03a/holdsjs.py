import sys,gzip,json,re
R=sys.argv[1]; win=float(sys.argv[2]); src=sys.argv[3]
d=json.load(gzip.open(src,'rt'))
ss=[s[0] for s,th in zip(d['samples'],d['thread_of']) if re.search('JavaScript',th)]
t0=ss[0]; ss=[t for t in ss if t-t0<=win*1e9]
runs=[]; c=[ss[0]]
for t in ss[1:]:
  if t-c[-1]<=3e6: c.append(t)
  else: runs.append(c); c=[t]
runs.append(c)
hs=[{"start_s":round((r[0]-t0)/1e9,3),"ms":round((r[-1]-r[0])/1e6+1),"t_ns":[r[0],r[-1]]} for r in runs]
h50=[h for h in hs if h['ms']>50]; h16=[h for h in hs if h['ms']>16]
out={"rule":"JS thread only (name contains JavaScript), else as jsholdsmin","threads":sorted(set(th for th in d['thread_of'] if re.search('JavaScript',th))),
 "samples":len(ss),"total_js_ms":len(ss),"h50_count":len(h50),"h50_total_ms":sum(h['ms'] for h in h50),"longest_ms":max(h['ms'] for h in hs),
 "h16_count":len(h16),"t0_ns":t0,"longest":max(hs,key=lambda h:h['ms']),"holds":h16}
json.dump(out,open(R+'/holds-jsonly.json','w'),indent=1)
print(json.dumps({k:out[k] for k in ('samples','total_js_ms','h50_count','h50_total_ms','longest_ms','h16_count','longest')}))
