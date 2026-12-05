import sys,re,gzip,json
import xml.etree.ElementTree as ET
p=sys.argv[1]; out=sys.argv[2]
f=gzip.open(p) if p.endswith('.gz') else open(p,'rb')
ids={}; js=[]; mainth=[]
for ev,el in ET.iterparse(f,events=('end',)):
  tag=el.tag
  if tag=='frame':
    v=ids[el.get('ref')] if el.get('ref') else (el.get('name') or el.get('addr') or '?')
    if el.get('id'): ids[el.get('id')]=v
  elif tag in ('backtrace','tagged-backtrace'):
    if el.get('ref'): v=ids[el.get('ref')]
    else: v=[(ids[x.get('ref')] if x.get('ref') else (x.get('name') or x.get('addr') or '?')) for x in el.findall('frame')]
    if el.get('id'): ids[el.get('id')]=v
  elif tag in ('thread','process','sample-time','thread-state'):
    if el.get('id'): ids[el.get('id')]=(el.get('fmt') or el.text or '', el.text)
  if tag!='row': continue
  def get(t):
    c=el.find(t)
    if c is None: return None
    return ids.get(c.get('ref')) if c.get('ref') else (c.get('fmt') or c.text or '', c.text)
  st=get('sample-time'); th=get('thread'); ts=get('thread-state')
  tf=th[0] if th else ''
  isjs=re.search(r'javascript|hermes',tf,re.I)
  if not isjs: el.clear(); continue
  if ts and ts[0] and not re.search(r'running',ts[0],re.I): el.clear(); continue
  try: t=int(st[1]) if st and st[1] else 0
  except Exception: t=0
  b=None; bb=el.find('tagged-backtrace')
  if bb is None: bb=el.find('backtrace')
  if bb is not None:
    inner=bb.find('backtrace')
    if inner is not None: bb=inner
    b=ids.get(bb.get('ref')) if bb.get('ref') else ids.get(bb.get('id'))
  js.append((t,b or [],tf)); el.clear()
js.sort(key=lambda s:s[0])
json.dump({"threads":sorted(set(s[2] for s in js)),"samples":[[s[0],s[1]] for s in js],"thread_of":[s[2] for s in js]},gzip.open(out,'wt'))
print(len(js),"js samples; threads",sorted(set(s[2] for s in js)))
