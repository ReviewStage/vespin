import sys,gzip,json,statistics
R=sys.argv[1]; win=float(sys.argv[2])
d=json.load(gzip.open(R+'/js-samples.json.gz','rt'))
ss=[s[0] for s in d['samples']]
t0=ss[0]; ss=[t for t in ss if t-t0<=win*1e9]
runs=[]; c=[ss[0]]
for t in ss[1:]:
  if t-c[-1]<=3e6: c.append(t)
  else: runs.append(c); c=[t]
runs.append(c)
gaps=[b-a for a,b in zip(ss,ss[1:]) if b-a<=3e6]
iv=statistics.median(gaps)/1e6 if gaps else 1.0
hs=[{"start_s":round((r[0]-t0)/1e9,3),"ms":round((r[-1]-r[0])/1e6+1)} for r in runs]
h50=[h for h in hs if h["ms"]>50]; h16=[h for h in hs if h["ms"]>16]
out={"window_s":[0,win],"threads":d['threads'],"samples":len(ss),"interval_ms":round(iv,3),"total_js_ms":round(len(ss)*iv),
 "h50_count":len(h50),"h50_total_ms":sum(h["ms"] for h in h50),"longest_ms":max([h["ms"] for h in hs] or [0]),
 "h16_count":len(h16),"h16_total_ms":sum(h["ms"] for h in h16),"t0_ns":t0,
 "longest":max(hs,key=lambda h:h["ms"]),"h50":h50}
json.dump(out,open(R+'/holds.json','w'),indent=1)
with open(R+'/holds-all.txt','w') as f:
  f.write(f"jsholdsmin rule: JS thread (javascript|hermes) running samples, gaps <=3 ms, window 0-{win:g} s after t0 (first JS sample)\n")
  f.write(f"threads {d['threads']}\nsamples {len(ss)} interval_ms {iv:.3f} total_js_ms {out['total_js_ms']}\n")
  f.write(f"holds>50ms count {len(h50)} total {out['h50_total_ms']} ms longest {out['longest_ms']} ms\n")
  f.write(f"holds>16ms count {len(h16)} total {out['h16_total_ms']} ms\n")
  f.write("start_s\tms\t(every hold over 16 ms)\n")
  for h in h16: f.write(f"{h['start_s']}\t{h['ms']}{'  *' if h['ms']>50 else ''}\n")
print(json.dumps({k:out[k] for k in ('samples','interval_ms','total_js_ms','h50_count','h50_total_ms','longest_ms','h16_count','longest')}))
