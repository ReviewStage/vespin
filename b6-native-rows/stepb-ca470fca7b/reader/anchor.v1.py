# anchor.py DIR -- maps tasksrec's video frame indices onto the screenshot poller's clock.
# poller/<start_ms>-<end_ms>.png are simctl screenshots; each is matched to the video frame it shows best
# (downscaled gray, mean abs diff), only for shots that differ from the shot before (distinctive), and
# offset = shot_mid_ms - frame_index*1000/60. The median offset turns touch/first-row/settled frames into ms.
import sys,os,re,json,glob,subprocess,statistics
D=sys.argv[1]; W,H=60,130
def gray(args):
    r=subprocess.run(['ffmpeg','-hide_banner','-loglevel','error']+args+['-vf','scale=%d:%d,format=gray'%(W,H),'-f','rawvideo','-'],capture_output=True); return r.stdout
v=subprocess.run(['ffmpeg','-hide_banner','-loglevel','error','-i',D+'/screen.mp4','-vf','fps=60,scale=%d:%d,format=gray'%(W,H),'-f','rawvideo','-'],capture_output=True).stdout
n=len(v)//(W*H); fr=[v[i*W*H:(i+1)*W*H] for i in range(n)]
def d(a,b): return sum(abs(x-y) for x,y in zip(a,b))/len(a)
shots=[]
for p in sorted(glob.glob(D+'/poller/*.png')):
    m=re.match(r'(\d+)-(\d+)\.png',os.path.basename(p))
    if not m: continue
    g=gray(['-i',p])
    if len(g)==W*H: shots.append(((int(m.group(1))+int(m.group(2)))/2,int(m.group(2))-int(m.group(1)),g))
t=open(D+'/times.txt').read(); rs=int(re.search(r'rec_start_ms=(\d+)',t).group(1))
offs=[]; used=[]
for k,(mid,dur,g) in enumerate(shots):
    if k and d(g,shots[k-1][2])<1.0: continue
    guess=int((mid-rs)*60/1000); lo=max(0,guess-240); hi=min(n,guess+240)
    if hi<=lo: continue
    sc=sorted((d(g,fr[i]),i) for i in range(lo,hi)); best,bi=sc[0]
    if best>2.0: continue
    # distinctive: the best match must clearly beat frames 10+ away
    far=[s for s,i in sc if abs(i-bi)>10]
    if far and far[0]-best<0.8: continue
    offs.append(mid-bi*1000/60); used.append((int(mid),dur,bi,round(best,2)))
out={'rec_start_ms':rs,'frames':n,'shots':len(shots),'anchors':len(offs)}
if offs:
    off=statistics.median(offs); out.update(offset_ms=round(off,1),spread_ms=round(max(offs)-min(offs),1),rec_start_vs_anchor_ms=round(off-rs,1))
    tr=json.load(open(D+'/tasksrec.json')) if os.path.exists(D+'/tasksrec.json') else {}
    def tof(ms): return None if ms is None else (ms-rs)*60/1000
    for k in ('touch_ms','first_row_ms','settled_ms'):
        f=tof(tr.get(k)); out['anchored_'+k]=None if f is None else round(off+f*1000/60)
    fg=tr.get('tap_finger_ms')
    if fg:
        for k in ('touch_ms','first_row_ms','settled_ms'):
            a=out.get('anchored_'+k); out['finger_to_'+k.replace('_ms','')+'_ms']=None if a is None else a-fg
        for k in ('first_row_ms','settled_ms'):
            if tr.get(k): out['raw_video_finger_to_'+k.replace('_ms','')+'_ms']=tr[k]-fg
out['anchor_detail']=used
json.dump(out,open(D+'/anchor.json','w'),indent=1)
print('anchor: '+' '.join('%s=%s'%(k,v) for k,v in out.items() if k!='anchor_detail'))
