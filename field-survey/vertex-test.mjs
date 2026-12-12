import {createRequire} from "node:module";
import {once} from "node:events";
import assert from "node:assert/strict";
import {openDemo} from "./local.mjs";
import {createDemo} from "./vertex.mjs";
const {WebSocket,WebSocketServer}=createRequire(import.meta.url)("ws");
const origin="https://8080-example.cloudshell.dev";
const mock=new WebSocketServer({host:"127.0.0.1",port:0});
await once(mock,"listening");
let sent=[];
mock.on("connection",ws=>ws.on("message",b=>{
  const msg=JSON.parse(b);sent.push(msg);
  if(msg.setup)ws.send(JSON.stringify({setupComplete:{}}));
  if(msg.realtimeInput)ws.send(JSON.stringify({toolCall:{functionCalls:[{name:"read_requirement",id:"abc",args:{rack:"A12"}}]}}));
  if(msg.toolResponse)ws.send(JSON.stringify({serverContent:{turnComplete:true}}));
}));
const server=createDemo({project:"example-survey",db:openDemo(),origins:[origin],connect:async()=>new WebSocket("ws://127.0.0.1:"+mock.address().port)});
server.listen(0,"127.0.0.1");await once(server,"listening");
const root="http://127.0.0.1:"+server.address().port;
try{
  const html=await (await fetch(root)).text();
  assert.ok(html.includes("Vertex AI · Gemini Live")&&!html.includes("Session credential"));
  const nonce=html.match(/data-model="gemini-3.8-live" content="([a-f0-9]+)"/)[1];
  const addr=root.replace("http","ws")+"/vertex-live";
  const denied=new WebSocket(addr,nonce,{origin:"https://example.org"});
  await once(denied,"error");
  const headers={"x-survey-key":"b".repeat(64),"content-type":"application/json"};
  const payload={rack:"A12",count:2,channel:"Gemini Live"};
  const result=await fetch(root+"/api/ledger",{method:"POST",headers,body:JSON.stringify(payload)});
  assert.equal(result.status,201);
  const rows=await (await fetch(root+"/api/ledger",{headers})).json();
  assert.equal(rows[0].gap,2);
  const client=new WebSocket(addr,nonce,{origin});
  await once(client,"open");
  const send=async msg=>{const p=once(client,"message");client.send(JSON.stringify(msg));return JSON.parse((await p)[0]);};
  const ready=await send({setup:{model:"not-used",tools:[],systemInstruction:{parts:[{text:"Test."}]}}});
  assert.ok(ready.setupComplete);
  assert.equal(sent[0].setup.model,"projects/example-survey/locations/asia-south1/publishers/google/models/gemini-3.8-live");
  const reply=await send({realtimeInput:{audio:{mimeType:"audio/pcm;rate=16000",data:"AAA="}}});
  assert.equal(reply.toolCall.functionCalls[0].id,"abc");
  const end=await send({toolResponse:{functionResponses:[{id:"abc",name:"read_requirement",response:{required:4}}]}});
  assert.ok(end.serverContent.turnComplete);
  client.close();await once(client,"close");
  console.log("PASS: private preview, origin check, local ledger, Vertex setup, audio frame and tool response (mock endpoint).");
}finally{
  for(const ws of mock.clients)ws.terminate();
  server.close();mock.close();
}
