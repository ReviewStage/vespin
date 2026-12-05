import sys,gzip,json,re,os,subprocess,collections
R,MAP,METRO,JSMAP=sys.argv[1:5]
TOOLS=os.path.expanduser('~/vespin-mini-rig/out9159/holds/tools')
holds=json.load(open(R+'/holds-jsonly.json')); t0=holds['t0_ns']
tp=json.load(gzip.open(R+'/js-samples2.json.gz','rt'))
tpb=set((t-t0)//1000000 for (t,_),th in zip(tp['samples'],tp['thread_of']) if 'JavaScript' in th)
hp=json.load(open(R+'/hermes-profile.json')); SF=hp['stackFrames']
jstid=None
for e in hp['traceEvents']:
  if e.get('name')=='thread_name' and 'JavaScript' in e.get('args',{}).get('name',''): jstid=str(e['tid'])
def chain(sf):
  c=[]; s=str(sf)
  while s and s in SF:
    c.append(s); p=SF[s].get('parent'); s=str(p) if p is not None else None
  return c
hs=sorted((int(s['ts']),chain(s['sf'])) for s in hp['samples'] if str(s.get('tid'))==jstid)
def idle(c): return all(SF[x].get('category')=='root' or SF[x].get('name') in ('[root]','(idle)','[Idle]','(program)','[GC]') for x in c) if c else True
symf=R+'/sym.json'
if not os.path.exists(symf):
  pairs=sorted({(SF[k].get('funcVirtAddr'),SF[k].get('offset')) for k in SF if SF[k].get('funcVirtAddr') is not None})
  json.dump(pairs,open(R+'/pairs.json','w'))
  subprocess.run(['node',TOOLS+'/sym.js',MAP,R+'/pairs.json',symf,METRO],check=True)
SYM=json.load(open(symf))
lcf=R+'/symlc.json'
if not os.path.exists(lcf):
  lc=sorted({(SF[k]['line'],SF[k]['column']) for k in SF if SF[k].get('line')})
  json.dump(lc,open(R+'/lcpairs.json','w'))
  subprocess.run(['node',os.path.dirname(os.path.abspath(__file__))+'/symlc.js',JSMAP,R+'/lcpairs.json',lcf,METRO],check=True)
LC=json.load(open(lcf))
def lab(k):
  f=SF[k]; s=SYM.get(f"{f.get('funcVirtAddr')}:{f.get('offset')}") or {}
  if not s.get('source') and f.get('line'):
    q=LC.get(f"{f['line']}:{f['column']}") or {}
    nm=re.sub(r'\(.*','',str(f.get('name') or ''))
    s={'source':q.get('source'),'line':q.get('line'),'functionName':nm or q.get('name')}
  src=re.sub(r'.*/(packages|apps|node_modules)/',r'\1/',s.get('source') or '')
  src=re.sub(r'node_modules/\.pnpm/[^/]+/node_modules/','node_modules/',src)
  return f"{s.get('functionName') or f.get('name')} ({src}:{s.get('line')})" if src else str(f.get('name'))
hbs=set(ts//1000 for ts,c in hs if not idle(c))
def runs(ms):
  ms=sorted(ms); rr=[]; c=[ms[0]]
  for x in ms[1:]:
    if x-c[-1]<=3: c.append(x)
    else: rr.append(c); c=[x]
  rr.append(c); return rr
hr=[r for r in runs(hbs) if r[-1]-r[0]>=100]
tr=[(int(h['start_s']*1000),h['ms']) for h in holds['holds'] if h['ms']>=100]
cands={a[0]-b[0] for a in hr[:40] for b in tr[:40]}
score=lambda off: sum(1 for x in hbs if (x-off) in tpb)
best=max(cands,key=score) if cands else 0
for d in range(-30,31):
  if score(best+d)>score(best): best+=d
print(f"align hermes_ms - tp_ms = {best}; overlap {score(best)} of hermes busy {len(hbs)}, tp busy {len(tpb)}")
h=holds['longest']; a,b=h['t_ns']
ams=(a-t0)/1e6+best; bms=(b-t0)/1e6+best
win=[(ts,c) for ts,c in hs if ams*1000<=ts<=bms*1000]
busy=[(ts,c) for ts,c in win if not idle(c)]
selfc=collections.Counter(lab(c[0]) for _,c in busy if c)
incl=collections.Counter()
for _,c in busy:
  for l in set(lab(k) for k in c): incl[l]+=1
rep={'hold':{'start_s':h['start_s'],'ms':h['ms']},'offset_ms':best,'hermes_samples':len(win),'hermes_busy':len(busy),'top_self':selfc.most_common(10),'top_incl':incl.most_common(20)}
json.dump(rep,open(R+'/longest-hold-top.json','w'),indent=1)
print(f"longest hold {h['start_s']} s {h['ms']} ms; hermes {len(busy)}/{len(win)} busy")
for l,c in selfc.most_common(10): print(f"  self {c:4d}  {l}")
print(" inclusive:")
for l,c in incl.most_common(20): print(f"  incl {c:4d}  {l}")
