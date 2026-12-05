import sys,json,os,glob,re,statistics
B=os.path.expanduser('~/vespin-mini-rig/out/n5ab')
def rd(p):
  try: return json.load(open(p))
  except Exception: return {}
def load(p):
  s=open(p).read() if os.path.exists(p) else ''
  a=re.search(r'start_uptime.*load averages: ([\d.]+)',s); b=re.search(r'end_uptime.*load averages: ([\d.]+)',s)
  t1=re.search(r'start_utc (\S+)',s); t2=re.search(r'end_utc (\S+)',s)
  return (a and a.group(1), b and b.group(1), t1 and t1.group(1), t2 and t2.group(1), 'ABOVE10' in s)
rows=[]
for d in sorted(glob.glob(B+'/*-*x-*')):
  if not os.path.isdir(d): continue
  n=os.path.basename(d); m=re.match(r'(.*)-([AB])-(\d)x-(\d)$',n)
  if not m: continue
  ls=rd(d+'/launch-stages.json'); ar=rd(d+'/app-ready.json'); h=rd(d+'/holds.json')
  cpu=open(d+'/stub-cpu-ms').read().strip() if os.path.exists(d+'/stub-cpu-ms') else ''
  l=load(d+'/load.txt')
  rows.append(dict(name=n,sc=m.group(1)+'-'+m.group(3)+'x',arm=m.group(2),rnd=m.group(4),
    rowsDrawn=ls.get('rowsDrawn'),keptRows=ls.get('keptRows'),screens=ls.get('screens'),inboxAnswered=ls.get('inboxAnswered'),
    launch_ms=ar.get('launch_ms'),first_rows=ar.get('first_rows'),kept_rows_ms=ar.get('kept_rows_ms'),
    total_js=h.get('total_js_ms'),h50n=h.get('h50_count'),h50t=h.get('h50_total_ms'),longest=h.get('longest_ms'),
    longest_at=(h.get('longest') or {}).get('start_s'),h16n=h.get('h16_count'),stubcpu=cpu,
    load0=l[0],load1=l[1],t0=l[2],t1=l[3],above=l[4],threads=len(h.get('threads',[]))))
json.dump(rows,open(B+'/summary.json','w'),indent=1)
f=lambda v:'-' if v is None or v=='' else (f'{v:.0f}' if isinstance(v,float) else str(v))
for r in rows: print('\t'.join(f(r[k]) for k in ('name','rowsDrawn','keptRows','launch_ms','first_rows','screens','inboxAnswered','total_js','h50n','h50t','longest','longest_at','h16n','stubcpu','load0','load1','t0','t1','above','threads')))
med={}
for r in rows: med.setdefault((r['sc'],r['arm']),[]).append(r)
print('MEDIANS')
for (sc,arm),rs in sorted(med.items()):
  def md(k):
    v=[float(x[k]) for x in rs if x[k] not in (None,'')]
    return statistics.median(v) if v else None
  print(sc,arm,len(rs),' '.join(f'{k}={f(md(k))}' for k in ('rowsDrawn','keptRows','launch_ms','screens','total_js','h50n','h50t','longest','h16n','stubcpu')))
