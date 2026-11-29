# jspost.py (3134f892 14:10 UTC Nov 29, for ebe26035: the window after the push, transitionStart..stand+3 s and stand..stand+3 s, where the read mark lands and the chat derives again) -- from jsopen.py TIMEPROFILE.xml.gz TOC.xml OPEN-DRAWN.json -- 3134f892 22:10 UTC Nov 25, for 5a35f610's A4 check: per open:drawn entry (the rig keeper's "at" = transitionEnd, wall clock; render = at - rig_stand_raw_ms; transitionStart = render + rig_start_raw_ms), the JS thread's running samples inside render..transitionStart (1 sample = 1 ms) and the longest contiguous JS hold (gaps <= 3 ms) overlapping that window, with its overlap; last line: the worst overlap in ms.
import sys,re,gzip,json,datetime
import xml.etree.ElementTree as ET
xmlp,tocp,odp=sys.argv[1:4]
t0=datetime.datetime.fromisoformat(re.search(r'<start-date>([^<]*)</start-date>',open(tocp).read()).group(1)).timestamp()*1000.0
opens=json.load(open(odp)); ids={}; ts=[]
f=gzip.open(xmlp) if xmlp.endswith('.gz') else open(xmlp,'rb')
for ev,el in ET.iterparse(f,events=('end',)):
  tag=el.tag
  if tag in ('thread','sample-time','thread-state'):
    if el.get('id'): ids[el.get('id')]=(el.get('fmt') or el.text or '', el.text)
  if tag!='row': continue
  def get(t):
    c=el.find(t)
    if c is None: return None
    return ids.get(c.get('ref')) if c.get('ref') else (c.get('fmt') or c.text or '', c.text)
  th=get('thread'); st=get('sample-time'); s=get('thread-state')
  if th and re.search(r'javascript|hermes|mqt_js',th[0],re.I) and not (s and s[0] and not re.search('running',s[0],re.I)):
    try: ts.append(int(st[1])/1e6)
    except Exception: pass
  el.clear()
ts.sort(); runs=[]
for t in ts:
  if runs and t-runs[-1][1]<=3: runs[-1][1]=t
  else: runs.append([t,t])
tend=ts[-1] if ts else 0
def win(a,b):
  inwin=sum(1 for t in ts if a<=t<=b)
  ov=[(max(x,a),min(y+1,b),x,y) for x,y in runs if y+1>=a and x<=b]
  lo=max(ov,key=lambda q:q[1]-q[0]) if ov else None
  return inwin,((lo[3]-lo[2]+1) if lo else 0),((lo[1]-lo[0]) if lo else 0)
for o in opens:
  st,sd=o.get('rig_start_raw_ms'),o.get('rig_stand_raw_ms')
  if st is None or sd is None: print(o.get('surface'),'no raw times'); continue
  r=o['at']-sd-t0; s=r+st; d=o['at']-t0; e=d+3000
  if s>tend: print(f"{o.get('surface')} {o.get('open_order')}: past the trace's last JS sample ({tend/1000:.1f}s); not measured"); continue
  a1,h1,i1=win(s,e); a2,h2,i2=win(d,e)
  print(f"{o.get('surface')} {o.get('open_order')}: transitionStart {s/1000:.2f}s, stand {d/1000:.2f}s after the trace start; transitionStart..stand+3s: JS running {a1} ms, longest hold touching it {h1:.0f} ms ({i1:.0f} inside); stand..stand+3s: JS running {a2} ms, longest hold {h2:.0f} ms ({i2:.0f} inside)" + (" [window runs past the trace end]" if e>tend else ""))
