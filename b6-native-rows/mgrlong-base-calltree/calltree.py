# calltree.py TIMEPROFILE.xml.gz TOC.xml OPEN-DRAWN.json [N=60] -- (3134f892 14:05 UTC Nov 29, for 987e974b B6) the main thread's running samples inside the FIRST open's render..transitionStart window (render = at - rig_stand_raw_ms, transitionStart = render + rig_start_raw_ms, as jsopen.py), from an xctrace time-profile export (not the raw .trace): heaviest leaves (inverted), heaviest frames inclusive, and a top-down tree (children by weight, pruned under 1%)
import sys,re,gzip,json,datetime,collections
import xml.etree.ElementTree as ET
xmlp,tocp,odp=sys.argv[1:4]; N=int(sys.argv[4]) if len(sys.argv)>4 else 60
t0=datetime.datetime.fromisoformat(re.search(r'<start-date>([^<]*)</start-date>',open(tocp).read()).group(1)).timestamp()*1000.0
o=[x for x in json.load(open(odp)) if x.get('open_order')=='first'][0]
r=o['at']-o['rig_stand_raw_ms']-t0; s=r+o['rig_start_raw_ms']
ids={}; stacks=[]
f=gzip.open(xmlp) if xmlp.endswith('.gz') else open(xmlp,'rb')
for ev,el in ET.iterparse(f,events=('end',)):
  tag=el.tag
  if tag=='frame':
    v=ids[el.get('ref')] if el.get('ref') else (el.get('name') or el.get('addr') or '?')
    if el.get('id'): ids[el.get('id')]=v
  elif tag in ('backtrace','tagged-backtrace'):
    if el.get('ref'): v=ids[el.get('ref')]
    else: v=[(ids[x.get('ref')] if x.get('ref') else (x.get('name') or x.get('addr') or '?')) for x in el.findall('frame')]
    if el.get('id'): ids[el.get('id')]=v
  elif tag in ('thread','sample-time','thread-state'):
    if el.get('id'): ids[el.get('id')]=(el.get('fmt') or el.text or '', el.text)
  if tag!='row': continue
  def get(t):
    c=el.find(t)
    if c is None: return None
    return ids.get(c.get('ref')) if c.get('ref') else (c.get('fmt') or c.text or '', c.text)
  th=get('thread'); st=get('sample-time'); ts=get('thread-state')
  if th and re.search(r'main.thread|com\.apple\.main-thread',th[0],re.I) and not (ts and ts[0] and not re.search('running',ts[0],re.I)):
    try: t=int(st[1])/1e6
    except Exception: t=None
    if t is not None and r<=t<=s:
      bb=el.find('tagged-backtrace')
      if bb is None: bb=el.find('backtrace')
      b=None
      if bb is not None:
        inner=bb.find('backtrace')
        if inner is not None: bb=inner
        b=ids.get(bb.get('ref')) if bb.get('ref') else ids.get(bb.get('id'))
      if isinstance(b,list) and b: stacks.append([str(x) for x in b])
  el.clear()
n=len(stacks)
print(f"first open ({o.get('surface')}): render {r/1000:.2f}s .. transitionStart {s/1000:.2f}s after the trace start ({o['rig_start_raw_ms']} ms); main-thread running samples with a stack: {n} (1 sample = 1 ms)")
if not n: sys.exit()
lv=collections.Counter(st[0] for st in stacks); inc=collections.Counter()
for st in stacks:
  for x in set(st): inc[x]+=1
print(f"\n== inverted: heaviest leaves (self), top {N}")
for k,c in lv.most_common(N): print(f"{c:5d} {100*c/n:5.1f}%  {k[:160]}")
print(f"\n== not inverted: heaviest frames inclusive, top {N}")
for k,c in inc.most_common(N): print(f"{c:5d} {100*c/n:5.1f}%  {k[:160]}")
print("\n== top-down tree (root first; children by weight; under 1% pruned; depth <= 40)")
tree={}
for st in stacks:
  node=tree
  for x in reversed(st):
    e=node.setdefault(x,[0,{}]); e[0]+=1; node=e[1]
lines=0
def show(node,depth):
  global lines
  for k,(c,ch) in sorted(node.items(),key=lambda kv:-kv[1][0]):
    if c<0.01*n or depth>40 or lines>400: continue
    print(f"{c:5d} {100*c/n:5.1f}% {'  '*depth}{k[:140]}"); lines+=1; show(ch,depth+1)
show(tree,0)
