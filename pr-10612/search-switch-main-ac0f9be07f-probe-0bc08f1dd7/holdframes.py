# holdframes.py TIMEPROFILE.xml.gz TOC.xml FROM_EPOCH_MS TO_EPOCH_MS (3134f892 14:30 UTC Nov 29, for 7c7d5b75 and ce991f15: every JS hold over 50 ms inside a wall-clock window, each with its top self and inclusive frames) -- from jsholds.py -- 3134f892 12:15 UTC Nov 25 (for 5a35f610, N2a: launch-load's longtask count reads 0 in Release simulator builds, so it is "not measured"): from an xctrace time-profile export, the app's JS thread(s) (name matching JavaScript/hermes), its holds = runs of samples no more than 3 ms apart; prints holds over 50 ms in the first WINDOW_S seconds after the JS thread's first sample (count, total, longest) and the longest hold's top self and inclusive frames.
import sys,re,gzip,collections
import xml.etree.ElementTree as ET
p=sys.argv[1]; import datetime; T0=datetime.datetime.fromisoformat(re.search(r'<start-date>([^<]*)</start-date>',open(sys.argv[2]).read()).group(1)).timestamp()*1000; A=float(sys.argv[3]); B=float(sys.argv[4])
f=gzip.open(p) if p.endswith('.gz') else open(p,'rb')
ids={}; samples=[]; names=collections.Counter()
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
  names[tf.split(' (')[0][:60]]+=1
  if not re.search(r'javascript|hermes',tf,re.I): el.clear(); continue
  if ts and ts[0] and not re.search(r'running',ts[0],re.I): el.clear(); continue
  try: t=int(st[1]) if st and st[1] else 0
  except Exception: t=0
  b=None; bb=el.find('tagged-backtrace')
  if bb is None: bb=el.find('backtrace')
  if bb is not None:
    inner=bb.find('backtrace')
    if inner is not None: bb=inner
    b=ids.get(bb.get('ref')) if bb.get('ref') else ids.get(bb.get('id'))
  samples.append((t,b)); el.clear()
samples.sort(key=lambda s:s[0])
samples=[x for x in samples if A<=x[0]/1e6+T0<=B]
if not samples: print('no JS samples in the window'); sys.exit()
runs=[]; cur=[samples[0]]
for x in samples[1:]:
  if x[0]-cur[-1][0]<=3e6: cur.append(x)
  else: runs.append(cur); cur=[x]
runs.append(cur)
dur=lambda r:(r[-1][0]-r[0][0])/1e6+1
big=[r for r in runs if dur(r)>50]
print(f'window {B-A:.0f} ms: JS running {len(samples)} ms, holds over 50 ms: {len(big)}, total {sum(dur(r) for r in big):.0f} ms')
NOISE=re.compile(r'^(start|thread_start|_pthread_start|0x|\?)|hermes::vm::Interpreter|RuntimeExecutor|MessageQueueThread|CFRunLoop|NSThread|facebook::react::RCTMessageThread|std::__1::__function')
for r in sorted(big,key=lambda r:r[0][0]):
  sc=collections.Counter(); ic=collections.Counter()
  for t,b in r:
    if b: sc[str(b[0])]+=1; [ic.__setitem__(str(x),ic[str(x)]+1) for x in set(b)]
  print(f'\nhold at +{(r[0][0]/1e6+T0-A):.0f} ms into the window, {dur(r):.0f} ms, {len(r)} samples; top self:')
  for k,n in sc.most_common(8): print(f'  {n:5d} {k[:150]}')
  print('  top inclusive (runtime plumbing left out):'); shown=0
  for k,n in ic.most_common(200):
    if NOISE.search(k): continue
    print(f'  {n:5d} {k[:150]}'); shown+=1
    if shown>=14: break
