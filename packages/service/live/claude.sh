# as agent. $1 = first|resume  $2 = prompt  $3 = session
set -u
C=/opt/agent/claude-agent-sdk/node_modules/@anthropic-ai/claude-agent-sdk-linux-x64/claude
mkdir -p "$HOME/live"; cat > "$HOME/live/fake.mjs" <<'J'
import http from "node:http"; import fs from "node:fs";
http.createServer((q,s)=>{let b="";q.on("data",c=>b+=c);q.on("end",()=>{
 if(!q.url.startsWith("/v1/messages")||q.url.includes("count_tokens")){s.writeHead(200,{"content-type":"application/json"});return s.end('{"input_tokens":1}');}
 const r=JSON.parse(b);const said=r.messages.map(m=>m.role+":"+(typeof m.content==="string"?m.content:m.content.map(c=>c.text??"").join(" ")));
 fs.appendFileSync(process.argv[2],JSON.stringify({n:r.messages.length,first:said.some(t=>t.includes("KEEP-WORD-ORCHID")),answer:said.some(t=>t.startsWith("assistant:")&&t.includes("ANSWER-ONE"))})+"\n");
 const text=said.some(t=>t.includes("ANSWER-ONE"))?"ANSWER-TWO":"ANSWER-ONE";
 const msg={id:"msg_1",type:"message",role:"assistant",model:r.model,content:[],stop_reason:null,stop_sequence:null,usage:{input_tokens:1,output_tokens:1}};
 if(!r.stream){s.writeHead(200,{"content-type":"application/json"});return s.end(JSON.stringify({...msg,content:[{type:"text",text}],stop_reason:"end_turn"}));}
 s.writeHead(200,{"content-type":"text/event-stream"});const e=(t,d)=>s.write(`event: ${t}\ndata: ${JSON.stringify({type:t,...d})}\n\n`);
 e("message_start",{message:msg});e("content_block_start",{index:0,content_block:{type:"text",text:""}});e("content_block_delta",{index:0,delta:{type:"text_delta",text}});e("content_block_stop",{index:0});e("message_delta",{delta:{stop_reason:"end_turn",stop_sequence:null},usage:{output_tokens:1}});e("message_stop",{});s.end();
});}).listen(9911,"127.0.0.1");
J
L="$HOME/live/api-$1.log"; : > "$L"
node "$HOME/live/fake.mjs" "$L" & N=$!; sleep 1; cd "$HOME/outside"
export ANTHROPIC_BASE_URL=http://127.0.0.1:9911 ANTHROPIC_API_KEY=live-fake CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1
if [ "$1" = first ]; then O=$(timeout 60 $C -p "$2" --output-format json </dev/null 2>&1); else O=$(timeout 60 $C -p "$2" --resume "$3" --output-format json </dev/null 2>&1); fi
kill $N; echo "$O" | tail -1 | jq -c '{session_id,result,is_error}' 2>/dev/null || echo "raw $(echo "$O"|tail -c 400)"
echo "api $(tail -1 "$L")"
