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
