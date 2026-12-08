# summ.py DIR -- one summary from tasksrec.json (video index from rec_start_ms, raw), anchor.json and tasksrec-anchored.json
import sys,json,os
D=sys.argv[1]; L=lambda f: json.load(open(os.path.join(D,f))) if os.path.exists(os.path.join(D,f)) else {}
r,a,t=L('tasksrec.json'),L('anchor.json'),L('tasksrec-anchored.json')
fg=t.get('tap_finger_ms') or r.get('tap_finger_ms')
def sub(x,y): return None if x is None or y is None else x-y
o={'tap_finger_ms':fg,'anchor_offset_vs_rec_start_ms':a.get('rec_start_vs_anchor_ms'),'anchor_width_ms':a.get('width_ms'),'anchor_agree':'%s/%s'%(a.get('agree'),a.get('anchors')),
 'video_touch_to_first_row_ms':sub(t.get('first_row_ms'),t.get('touch_ms')),'video_touch_to_list_row_ms':sub(t.get('list_row_ms'),t.get('touch_ms')),'video_touch_to_settled_ms':sub(t.get('settled_ms'),t.get('touch_ms')),
 'anchored_finger_to_touch_ms':sub(t.get('touch_ms'),fg),'anchored_finger_to_first_row_ms':sub(t.get('first_row_ms'),fg),'anchored_finger_to_list_row_ms':sub(t.get('list_row_ms'),fg),'anchored_finger_to_settled_ms':sub(t.get('settled_ms'),fg),
 'raw_finger_to_touch_ms':sub(r.get('touch_ms'),fg),'raw_finger_to_first_row_ms':sub(r.get('first_row_ms'),fg),'raw_finger_to_settled_ms':sub(r.get('settled_ms'),fg),
 'frames':{'touch':t.get('touch_frame'),'list_row':t.get('list_row_frame'),'settled':t.get('settled_frame')}}
json.dump(o,open(os.path.join(D,'summary.json'),'w'),indent=1)
print('summary: '+' '.join('%s=%s'%(k.replace('_ms',''),v) for k,v in o.items()))
an={'anchor_offset_ms':a.get('offset_ms'),'anchor_width_ms':a.get('width_ms'),'anchor_half_window_ms':None if a.get('width_ms') is None else a.get('width_ms')/2,'anchor_agree':'%s/%s'%(a.get('agree'),a.get('anchors')),'anchor_rec_start_vs_anchor_ms':a.get('rec_start_vs_anchor_ms'),
 'slice_finger_ms':fg,'slice_list_row_ms':t.get('list_row_ms'),'slice_window_ms':sub(t.get('list_row_ms'),fg)}
for f in ('tasksrec.json','tasksrec-anchored.json'):
  p=os.path.join(D,f)
  if os.path.exists(p): j=json.load(open(p))
  elif f=='tasksrec.json': j={'raw_read':'no frames found on the rec_start clock','raw_rec_start_off_ms':a.get('rec_start_vs_anchor_ms'),'anchored_read':'tasksrec-anchored.json','frames':o['frames']}
  else: continue
  j.update(an); json.dump(j,open(p+'.tmp','w'),indent=1); os.replace(p+'.tmp',p)
print('anchor: offset_ms=%s width_ms=%s slice=%s..%s (%s ms)'%(an['anchor_offset_ms'],an['anchor_width_ms'],fg,an['slice_list_row_ms'],an['slice_window_ms']))
