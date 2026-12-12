// Private Cloud Shell Web Preview only. Do not expose as a public service.
import {model as analysisModel,extraction} from "./extract.mjs";
import {createRequire} from "node:module";
import {createServer} from "node:http";
import {randomBytes} from "node:crypto";
import {readFileSync,mkdirSync} from "node:fs";
import {homedir} from "node:os";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {openDemo} from "./local.mjs";
import {ledgerRequest} from "./ledger.mjs";
const {WebSocket,WebSocketServer}=createRequire(import.meta.url)("ws");
const execute=promisify(execFile);
const model="gemini-3.8-live", region="asia-south1";
const endpoint="wss://asia-south1-aiplatform.googleapis.com/ws/google.cloud.aiplatform.v1.LlmBidiService/BidiGenerateContent";
const read=file=>readFileSync(new URL(file,import.meta.url),"utf8");

function render(project,nonce){
  const dialog=[
    '<dialog id="setup"><form id="connect"><h2>Vertex AI · Gemini Live</h2>',
    '<p><b>'+project+'</b><br>'+model+' · '+region+'</p>',
    '<p>Cloud Shell handles authentication. Audio and sample observations go to Google Cloud. Usage may incur charges. Sessions stop after three minutes.</p>',
    '<input type="hidden" id="key"><input type="hidden" id="model">',
    '<button type="button" id="checkLive">Check connection</button>',
    '<div role="status" id="checkResult">Test the Live session before starting your microphone.</div>',
    '<div id="alternatives"></div><datalist id="liveModels"></datalist>',
    '<p>Ask “What does rack A12 need?” Report two free ports. Wait for the readback, then say “Confirm survey”.</p>',
    '<div class="row"><button type="button" id="cancel">Cancel</button><button class="primary" id="startLive">Start microphone</button></div>',
    '</form></dialog>'
  ].join("\n");
  const html=read("index.html").replace(/<dialog id="setup">[\s\S]*?<\/dialog>/,dialog)
    .replace("</head>",'<meta name="vertex-session" data-model="'+model+'" content="'+nonce+'"><script src="/vertex-client.js" defer></script></head>')
    .replace("wss://generativelanguage.googleapis.com https://generativelanguage.googleapis.com","wss: ws:")
    .replace("Hands-free inspection","Vertex AI · Hands-free inspection")
    .replace("Cloud records linked to this browser","Private Cloud Shell records linked to this browser");
  if(html.includes("Session credential")||!html.includes("Vertex AI · Gemini Live"))throw Error("Check survey template compatibility.");
  return html;
}
async function googleSocket(){
  // The access token remains in the server process. Never print or forward it.
  const {stdout}=await execute("gcloud",["auth","print-access-token","--quiet"],{timeout:10000});
  if(!stdout.trim())throw Error("AUTH");
  return new WebSocket(endpoint,{headers:{Authorization:"Bearer "+stdout.trim()},handshakeTimeout:10000,followRedirects:false,perMessageDeflate:false});
}
function category(code,reason){
  const s=String(reason).toLowerCase();
  if(code===401||/unauthenticated|expired token/.test(s))return "AUTH";
  if(code===429||/quota|resource.exhausted|rate.limit/.test(s))return "QUOTA";
  if(/billing.*disabled|billing.*required|enable billing/.test(s))return "BILLING";
  if(code===403||/permission|forbidden|disabled|not authorized/.test(s))return "ACCESS";
  if(code===400||code===404||/invalid.argument|not.found|not supported/.test(s))return "CONFIG";
  return "NETWORK";
}
export function createDemo({project,db,origins,connect=googleSocket}){
  if(!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(project))throw Error("Invalid project ID.");
  const nonce=randomBytes(24).toString("hex");
  const files=new Map([
    ["/",["text/html",render(project,nonce)]],
    ["/survey.html",["text/html",render(project,nonce)]],
    ["/vertex-setup.html",["text/html",read("vertex-setup.html")]],
    ["/extract.mjs",["text/javascript",read("extract.mjs")]],
    ["/intake.js",["text/javascript",read("intake.js")]],
    ["/demo.html",["text/html",read("demo.html").replace('src="walkthrough.mp4"','src="https://adityakadam1997.github.io/rfp-solution-builder/walkthrough.mp4"')]],
    ["/style.css",["text/css",read("style.css")]],
    ["/mic.js",["text/javascript",read("mic.js")]],
    ["/voice.js",["text/javascript",read("voice.js")]],
    ["/vertex-client.js",["text/javascript",read("vertex-client.js")]],
    ["/survey.js",["text/javascript",read("survey.js").replace("Cloud synced","Cloud Shell saved").replace('Authorization:"Bearer "+key','"X-Survey-Key":key')]]
  ]);
  const server=createServer(async(req,res)=>{
    res.setHeader("Cache-Control","private, no-store");
    res.setHeader("X-Content-Type-Options","nosniff");
    res.setHeader("Referrer-Policy","no-referrer");
    try{
      const path=new URL(req.url,"http://localhost").pathname;
      if(req.headers["sec-fetch-site"]==="cross-site"&&req.headers["sec-fetch-mode"]!=="navigate")return res.writeHead(403).end();
      if(path==="/api/extract"){
        if(req.method!=="POST"||req.headers["x-session"]!==nonce||!origins.includes(req.headers.origin))return res.writeHead(403).end();
        let raw="";
        req.setEncoding("utf8");
        for await(const chunk of req){raw+=chunk;if(raw.length>5500000)return res.writeHead(413).end();}
        const file=JSON.parse(raw);
        if(!(typeof file.pdf==="string"&&file.pdf.startsWith("JVBER")&&/^[A-Za-z0-9+/=]+$/.test(file.pdf))&&
          !(typeof file.text==="string"&&!file.pdf&&file.text.length<=50000))return res.writeHead(400).end();
        const {stdout}=await execute("gcloud",["auth","print-access-token","--quiet"],{timeout:10000});
        const response=await fetch("https://aiplatform.googleapis.com/v1/projects/"+project+"/locations/global/publishers/google/models/"+analysisModel+":generateContent",{
          method:"POST",redirect:"error",headers:{Authorization:"Bearer "+stdout.trim(),"Content-Type":"application/json"},
          body:JSON.stringify(extraction(file)),signal:AbortSignal.timeout(85000)});
        if(!response.ok)return res.writeHead(response.status).end();
        return res.writeHead(200,{"Content-Type":"application/json"}).end(await response.text());
      }
      if(path==="/api/ledger"){
        let body="";
        for await(const chunk of req){body+=chunk;if(body.length>1024)return res.writeHead(413).end();}
        const headers={"content-type":"application/json",authorization:"Bearer "+(req.headers["x-survey-key"]||"")};
        const response=await ledgerRequest(new Request("http://localhost/api/ledger",{method:req.method,headers,body:body||undefined}),db);
        res.writeHead(response.status,Object.fromEntries(response.headers)).end(await response.text());return;
      }
      if(!files.has(path))return res.writeHead(404).end();
      const [type,data]=files.get(path);
      res.writeHead(200,{"Content-Type":type+"; charset=utf-8"}).end(data);
    }catch{res.writeHead(500).end();}
  });
  const relay=new WebSocketServer({noServer:true,maxPayload:65536,perMessageDeflate:false});
  let active;
  server.on("upgrade",(req,socket,head)=>{
    if(req.url!=="/vertex-live"||!origins.includes(req.headers.origin)||req.headers["sec-websocket-protocol"]!==nonce){
      socket.end("HTTP/1.1 403 Forbidden\r\n\r\n");return;
    }
    relay.handleUpgrade(req,socket,head,ws=>relay.emit("connection",ws));
  });
  relay.on("connection",client=>{
    if(active){client.close(1013,"BUSY");return;}
    active=client;
    let upstream,started=false,ready=false;
    const timeout=setTimeout(()=>client.close(1000,"TIME"),180000);
    const fail=(why)=>{if(client.readyState===1)client.close(1011,why);};
    client.on("error",()=>client.terminate());
    client.on("close",()=>{
      clearTimeout(timeout);if(active===client)active=null;
      if(upstream&&upstream.readyState<2)upstream.close();
    });
    client.on("message",async data=>{
      let payload;
      try{payload=JSON.parse(data.toString());}catch{return fail("CONFIG");}
      if(!started){
        if(!payload?.setup||!Array.isArray(payload.setup.tools))return fail("CONFIG");
        started=true;
        const setup={
          model:"projects/"+project+"/locations/"+region+"/publishers/google/models/"+model,
          generationConfig:{responseModalities:["AUDIO"]},
          systemInstruction:payload.setup.systemInstruction,tools:payload.setup.tools,
          inputAudioTranscription:{},outputAudioTranscription:{}
        };
        try{upstream=await connect();}catch{return fail("AUTH");}
        upstream.on("error",()=>fail("NETWORK"));
        upstream.on("unexpected-response",(_req,res)=>{res.resume();fail(category(res.statusCode,""));});
        if(client.readyState!==1){upstream.close();return;}
        upstream.on("open",()=>upstream.send(JSON.stringify({setup})));
        upstream.on("close",(code,reason)=>fail(category(code,reason)));
        upstream.on("message",buf=>{
          if(client.readyState!==1)return;
          let msg;
          try{msg=JSON.parse(buf.toString());}catch{return fail("NETWORK");}
          if(msg.error)return fail(category(msg.error.code,msg.error.status+" "+msg.error.message));
          if(msg.setupComplete)ready=true;
          if(client.bufferedAmount>2097152)return fail("NETWORK");
          client.send(JSON.stringify(msg));
        });
        return;
      }
      if(!ready||upstream?.readyState!==1)return fail("CONFIG");
      if(upstream.bufferedAmount>1048576)return fail("NETWORK");
      const audio=payload?.realtimeInput?.audio;
      if(audio?.mimeType==="audio/pcm;rate=16000"&&typeof audio.data==="string")
        upstream.send(JSON.stringify({realtimeInput:{audio:{mimeType:audio.mimeType,data:audio.data}}}));
      else if(Array.isArray(payload?.toolResponse?.functionResponses))
        upstream.send(JSON.stringify({toolResponse:{functionResponses:payload.toolResponse.functionResponses}}));
      else fail("CONFIG");
    });
  });
  return server;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const project=process.argv[2],port=Number(process.env.RFP_PORT||8080);
  const origin=process.env.WEB_HOST?"https://"+port+"-"+process.env.WEB_HOST:"http://127.0.0.1:"+port;
  const dir=join(homedir(),".rfp-survey-demo");
  mkdirSync(dir,{recursive:true,mode:0o700});
  const db=openDemo(join(dir,"survey.sqlite"));
  const server=createDemo({project,db,origins:[origin,"http://localhost:"+port,"http://127.0.0.1:"+port]});
  server.listen(port,"127.0.0.1",()=>{
    console.log("Private preview ready. Open "+origin);
    console.log("Choose Gemini Live, then Check connection. Use only sample data. Ctrl+C stops the server.");
  });
}
