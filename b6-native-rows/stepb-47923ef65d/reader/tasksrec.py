# tasksrec.py DIR -- (3134f892 08:05 UTC Nov 30, the Manager 07:54: the real Tasks-tab open for Charles's slow opens) from a 60 fps screen recording (screen.mp4, rec_start_ms in times.txt) and Maestro's stamped lines (tasks60.out): the touch frame (first scene change from the tap's first stamp), and the first frame that matches the settled Tasks list (the recording's last frame) and stays matched for 10 frames; prints touch -> first task row drawn and touch -> settled ms (the Manager 07:57: both frames)
import sys,re,subprocess
import os
D=sys.argv[1]; t=open(D+'/times.txt').read(); rs=int(re.search(r'rec_start_ms=(\d+)',t).group(1))
AO=os.environ.get('ANCHOR_OFFSET_MS'); rs=int(round(float(AO))) if AO else rs
OUTJ=os.environ.get('TASKSREC_OUT','tasksrec.json')
tap=done=paint=None
for l in open(D+'/tasks60.out'):
  ms,_,rest=l.partition(' ')
  if tap is None and 'tasks-tab' in rest: tap=int(ms)
  if done is None and 'Tap on id: tasks-tab' in rest and 'COMPLETED' in rest: done=int(ms)
  if paint is None and done and 'is visible' in rest and 'COMPLETED' in rest and 'not' not in rest: paint=int(ms)
W,H=60,130
r=subprocess.run(['ffmpeg','-hide_banner','-loglevel','error','-i',D+'/screen.mp4','-vf','fps=60,scale=%d:%d,format=gray'%(W,H),'-f','rawvideo','-'],capture_output=True)
b=r.stdout; n=len(b)//(W*H); fr=[b[i*W*H:(i+1)*W*H] for i in range(n)]
SB=8*W
def d(a,c): return sum(abs(x-y) for x,y in zip(a[SB:],c[SB:]))/(len(a)-SB)
if n<60 or tap is None: print('tasksrec: no frames (%d) or no tap stamp'%n); sys.exit(0)
# Note that (3134f892 04:30 UTC Dec 1) the touch search starts at Maestro's own start of the tapOn step (commands.json timestamp), not at its "COMPLETED" line: the step runs ~4 s (hierarchy fetch, tap, settle) and the touch falls inside it, so a search from the COMPLETED stamp starts after the screen has already changed (jtasksrec2: touch None in every round)
import glob,json
ts=None
for c in glob.glob(D+'/flow/**/commands*.json',recursive=True):
  try:
    for e in json.load(open(c)):
      if next(iter(e.get('command',{})),'')=='tapOnElement': ts=e.get('metadata',{}).get('timestamp'); break
  except Exception: pass
  if ts: break
# Note that the finger lands at maestro.log's "Try tapping at" line; its offset from the step's RUNNING line, added to commands.json's step start (epoch ms), is the tap time (tapx)
import re as _re
tapx=None
def _ms(h): hh,mm,ss=h.split(':'); return int((int(hh)*3600+int(mm)*60+float(ss))*1000)
for lg in glob.glob(D+'/flow/**/maestro.log',recursive=True):
  run=tr=None
  for l in open(lg,errors='replace'):
    m=_re.match(r'(\d\d:\d\d:\d\d\.\d+)',l)
    if not m: continue
    if run is None and 'Tap on id: tasks-tab RUNNING' in l: run=_ms(m.group(1))
    if run is not None and tr is None and 'Try tapping at' in l: tr=_ms(m.group(1)); break
  if ts and run is not None and tr is not None: tapx=ts+(tr-run)
  break
ti=max(1,int(((tapx or ts or tap)-rs)/1000*60)-(1 if (tapx or ts) else 6))
print('tasksrec: finger down (maestro.log) %s, %s ms into the tap step'%(tapx,(tapx-ts) if tapx else '?'))
print('tasksrec: tap step start %s, COMPLETED stamp %s (%s ms apart)'%(ts,tap,(tap-ts) if ts else '?'))
touch=next((i for i in range(ti,n) if d(fr[i],fr[i-1])>1.0),None)
fin=fr[-1]
pre=fr[max(0,touch-3)] if touch is not None else fr[0]
def line(f,y): return f[y*W:(y+1)*W]
def ld(a,c): return sum(abs(x-y) for x,y in zip(a,c))/W
# Note that "first row" is the first frame after the touch in which at least 6 scanlines of the list area (15%-88% of the height, about one row at this scale) already match the settled Tasks list while differing from the pre-tap Inbox frame: content that is new and final, not background both screens share
Y0,Y1=int(H*0.15),int(H*0.88)
cand=[y for y in range(Y0,Y1) if ld(line(fin,y),line(pre,y))>8]
first=None
if touch is not None:
  for i in range(touch,n):
    if sum(1 for y in cand if ld(line(fr[i],y),line(fin,y))<4)>=6: first=i; break
lst=None
if touch is not None:
  L0=int(H*0.25); bg=sorted(fin[L0*W:Y1*W])[len(fin[L0*W:Y1*W])*9//10]; cl=[y for y in cand if y>=L0 and sum(abs(x-bg) for x in line(fin,y))/W>6]
  for i in range(touch,n):
    if sum(1 for y in cl if ld(line(fr[i],y),line(fin,y))<4)>=6: lst=i; break
painted=None
if touch is not None:
  for i in range(touch,n-10):
    if all(d(fr[j],fin)<2.5 for j in range(i,i+10)): painted=i; break
ms=lambda f:int(f*1000/60)
mae='%d ms'%(paint-done) if paint and done else 'not read'
if touch is None or painted is None: print('tasksrec: touch frame %s, first-row frame %s, settled frame %s (frames %d); Maestro tap->paint %s'%(touch,first,painted,n,mae)); sys.exit(0)
fr_ms='%d ms (frame %d)'%(ms(first-touch),first) if first is not None else 'not found'
import json
json.dump({'touch_ms':rs+ms(touch),'first_row_ms':(rs+ms(first)) if first is not None else None,'settled_ms':rs+ms(painted),'list_row_ms':(rs+ms(lst)) if lst is not None else None,'touch_frame':touch,'list_row_frame':lst,'settled_frame':painted,'tap_finger_ms':tapx,'maestro_tap_ms':done,'maestro_paint_ms':paint},open(D+'/'+OUTJ,'w'))
print('tasksrec: touch -> first task row drawn %s; touch -> settled Tasks list %d ms (frame %d); touch frame %d of %d at 60 fps, %d ms after the tap stamp; Maestro tap->paint %s'%(fr_ms,ms(painted-touch),painted,touch,n,ms(touch)-(tap-rs),mae))
