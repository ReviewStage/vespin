# anchor.py DIR -- maps video frame indices onto the screenshot poller's clock (wall = offset_ms + idx*1000/60).
# Each poller shot poller/<start>-<end>.png was captured at some moment in [start,end]. It is matched (60x130 gray,
# status bar rows masked) against every video frame; the frames within 0.6 of its best match must form one
# contiguous run [a,b] (gaps <=3), else the shot is ambiguous and skipped. The shot then bounds the offset:
# offset in [start-(b+1)*1000/60, end-a*1000/60]. The anchor is the intersection of all bounds (its width is the
# uncertainty); on a conflict it falls back to the median of the per-shot interval midpoints.
import sys,os,re,json,glob,subprocess,statistics
D=sys.argv[1]; W,H=60,130; SB=8*W; F=1000/60
def gray(args): return subprocess.run(['ffmpeg','-hide_banner','-loglevel','error']+args+['-vf','scale=%d:%d,format=gray'%(W,H),'-f','rawvideo','-'],capture_output=True).stdout
v=subprocess.run(['ffmpeg','-hide_banner','-loglevel','error','-i',D+'/screen.mp4','-vf','fps=60,scale=%d:%d,format=gray'%(W,H),'-f','rawvideo','-'],capture_output=True).stdout
n=len(v)//(W*H); fr=[v[i*W*H:(i+1)*W*H] for i in range(n)]
def d(a,b): return sum(abs(x-y) for x,y in zip(a[SB:],b[SB:]))/(len(a)-SB)
rs=int(re.search(r'rec_start_ms=(\d+)',open(D+'/times.txt').read()).group(1))
bounds=[]; used=[]
for p in sorted(glob.glob(D+'/poller/*.png')):
    m=re.match(r'(\d+)-(\d+)\.png',os.path.basename(p))
    if not m: continue
    s0,s1=int(m.group(1)),int(m.group(2)); g=gray(['-i',p])
    if len(g)!=W*H: continue
    sc=[d(g,f) for f in fr]; best=min(sc)
    if best>4.0: continue
    idx=[i for i,x in enumerate(sc) if x<=best+0.6]
    if any(b-a>4 for a,b in zip(idx,idx[1:])): continue
    a,b=idx[0],idx[-1]
    if a==0 or b==n-1: lo,hi=(s0-(b+1)*F if b<n-1 else -1e18),(s1-a*F if a>0 else 1e18)
    else: lo,hi=s0-(b+1)*F,s1-a*F
    bounds.append((lo,hi)); used.append((s0,s1,a,b,round(best,2)))
out={'rec_start_ms':rs,'frames':n,'shots':len(glob.glob(D+'/poller/*.png')),'anchors':len(bounds)}
if bounds:
    pts=sorted(set([x for x,_ in bounds if x>-1e17]+[y for _,y in bounds if y<1e17]))
    best=None
    for i,x in enumerate(pts):
        for y in pts[i:]:
            k=sum(1 for lo,hi in bounds if lo<=x and y<=hi)
            if best is None or k>best[0] or (k==best[0] and y-x>best[2]-best[1]): best=(k,x,y)
            if k<len(bounds) and best[0]>k: break
    k,lo,hi=best; off=(lo+hi)/2
    viol=[round(max(lo2-off,off-hi2),1) for lo2,hi2 in bounds if not (lo2<=off<=hi2)]
    out.update(offset_ms=round(off,1),width_ms=round(hi-lo,1),agree=k,violations_ms=sorted(viol)[-5:],rec_start_vs_anchor_ms=round(off-rs,1))
out['anchor_detail']=used
json.dump(out,open(D+'/anchor.json','w'),indent=1)
print('anchor: '+' '.join('%s=%s'%(k,v) for k,v in out.items() if k!='anchor_detail'))
