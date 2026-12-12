"use strict";
const rackField = {type:"STRING",enum:Object.keys(racks)};
const actions = [
  {name:"bid_impact",description:"Show saved compliance, open work orders and monthly sample cost. Never use a draft count."},
  {name:"next_check",description:"Find the next unchecked rack after saving."},
  {name:"read_requirement",description:"Look up the exact RFP clause and last saved count.",
    parameters:{type:"OBJECT",properties:{rack:rackField},required:["rack"]}},
  {name:"review_count",description:"Prepare an observed count for human review. Does not save.",
    parameters:{type:"OBJECT",properties:{rack:rackField,count:{type:"INTEGER"}},required:["rack","count"]}},
  {name:"save_survey",description:"Save the reviewed observation only after the technician says Confirm survey."},
  {name:"cancel_review",description:"Discard the pending observation."}
];

const instruction = `You assist a hands-busy data centre technician with a synthetic RFP. Only these checks are active: ${ids.join(", ")}.
Use A12 for network, R12 for power, C04 for compute and D07 for usable recovery storage. Use next_check when asked what is next. Use bid_impact for the bid summary. All prices are synthetic INR, excluding unpriced items. Use read_requirement before quoting a requirement.
Mention its clause. Never invent observations, availability, pricing or ticket IDs.
When the user states an observed count, call review_count. If ambiguous, ask.
Read back the rack, count, gap and team in a short sentence. Ask the user to say "Confirm survey" or correct the count.
Stop and wait. Only call save_survey on a separate explicit confirmation. For corrections call review_count again.
Call cancel_review for a cancellation. Report success only from a saved tool response, with the exact work order ID if any.
Orders are stored in our demo database. Never claim external dispatch. Use concise speech. Answer in the speaker's language, keeping the confirmation phrase in English.`;

let live;
const statusLine = $("#voiceStatus");
function statusMessage(message) {
  statusLine.hidden = !message;
  statusLine.textContent = message;
}
function silence(session) {
  for (const node of session.playing) node.stop();
  session.playing.clear();
  session.next = 0;
}
function stop(message="Microphone off.") {
  const current = live;
  live = null;
  if (current) {
    clearTimeout(current.timeout);
    silence(current);
    current.stream?.getTracks().forEach(t => t.stop());
    current.socket?.close();
    current.audio.close();
  }
  $("#voice").textContent = "Gemini Live";
  statusMessage(message);
}

async function runTool(session,call) {
  const args = call.args || {};
  switch (call.name) {
    case "bid_impact": {
      const {subtotal,open,unchecked,unmapped,items}=bid();
      showTab("bid");
      return {pricedMonthlyINR:subtotal||null,open,unchecked,unmapped,fictional:true,
        checks:items.map(v=>({rack:v.rack,status:v.status,order:v.row?.order,monthlyINR:v.cost}))};
    }
    case "next_check": {
      if(draft) throw Error("Finish the pending review first.");
      const next=ids.find(id=>!latest(id));
      if(!next){showTab("bid");return {complete:true};}
      selectRack(next);return source(next);
    }
    case "read_requirement":
      if (!Object.hasOwn(racks,args.rack)) throw Error("Rack outside this RFP.");
      if (!draft) selectRack(args.rack);
      const {ask,...requirement}=source(args.rack);return {...requirement,lastCount:latest(args.rack)?.count ?? null};
    case "review_count": {
      const review = propose(args.rack,args.count,"Gemini Live");
      session.pending = draft;
      session.input = "";
      session.ready = false;
      return review;
    }
    case "cancel_review":
      session.pending = null;
      selectRack(selected);
      return {cancelled:true};
    case "save_survey": {
      // Require a separate turn with a tightly scoped transcript in addition to model intent.
      const phrase = session.input.toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
      if (!draft || session.pending !== draft || !session.ready || phrase !== "confirm survey")
        throw Error("Save blocked. Ask for the exact words Confirm survey again or use the on-screen confirmation.");
      session.pending = null;
      session.input = "";
      return confirmSurvey();
    }
    default: throw Error("Unsupported function.");
  }
}

async function receive(session,data) {
  const packet = JSON.parse(typeof data === "string" ? data : await data.text());
  if (live !== session) return;
  if (packet.error) return stop(issueForPacket(packet.error,session.connected?"audio":"setup"));
  if (packet.setupComplete) {
    clearTimeout(session.timeout);
    session.connected = true;
    statusMessage("Listening • Ask what rack " + selected + " requires.");
    return;
  }
  const content = packet.serverContent;
  if (content?.interrupted) { silence(session); session.output=""; }
  if (content?.inputTranscription?.text) session.input += content.inputTranscription.text;
  if (content?.outputTranscription?.text) {
    session.output += content.outputTranscription.text;
    statusMessage(session.output.slice(-240));
  }
  for (const part of content?.modelTurn?.parts || []) {
    if (!part.inlineData?.mimeType.startsWith("audio/")) continue;
    const bytes = Uint8Array.from(atob(part.inlineData.data),c => c.charCodeAt(0));
    const samples = new Int16Array(bytes.buffer);
    const buffer = session.audio.createBuffer(1,samples.length,24000);
    buffer.copyToChannel(Float32Array.from(samples,v => v/32768),0);
    const node = session.audio.createBufferSource();
    node.buffer = buffer;
    node.connect(session.audio.destination);
    session.next = Math.max(session.next,session.audio.currentTime);
    session.playing.add(node);
    node.onended = () => session.playing.delete(node);
    node.start(session.next);
    session.next += buffer.duration;
  }
  if (content?.turnComplete) {
    session.input = "";
    session.output = "";
    session.ready = !!session.pending;
  }
  if (packet.toolCallCancellation) {
    for (const id of packet.toolCallCancellation.ids||[]) session.cancelled.add(id);
  }
  if (packet.toolCall) {
    const functionResponses = [];
    for (const call of packet.toolCall.functionCalls) {
      if(live!==session||session.cancelled.has(call.id))continue;
      let response;
      try { response = await runTool(session,call); }
      catch (error) { response = {error:error.message}; }
      functionResponses.push({id:call.id,name:call.name,response});
    }
    if (functionResponses.length)session.send({toolResponse:{functionResponses}});
  }
}

// Whitelist useful diagnoses. Never print provider text, the request URL or a credential.
function connectionIssue(code,reason="",stage="setup") {
  const label="Live "+stage+" · "+(Number.isInteger(code)&&code>0 ? code : "no code")+" · ";
  const msg=String(reason).toLowerCase();
  let advice;
  if(/api.key.invalid|api key not valid|invalid api key|api key expired|key was reported|key.*leaked|unauthenticated|invalid authentication/.test(msg)||code===401)
    advice="Google rejected the credential. Copy a current Gemini API key from AI Studio or use a fresh token.";
  else if(/billing[_ ]disabled|billing (?:is |has been )?(?:required|disabled|not enabled)|enable billing|billing account.*(?:suspended|closed|inactive)|prepay|insufficient credit|credit balance|payment required/.test(msg))
    advice="Google indicated a billing requirement. Check the key’s project and billing status in AI Studio before spending.";
  else if(code===429||/quota|resource.exhausted|rate.limit|too many|concurrent/.test(msg))
    advice="Google reported a usage limit. End other sessions and check this model’s limits in AI Studio before retrying.";
  else if(/service_disabled|api has not been used|api.*disabled/.test(msg))
    advice="The Gemini API is disabled for this key’s project. Check the Generative Language API in Google Cloud.";
  else if(/user location|unsupported region|location is not supported/.test(msg))
    advice="Google reported a location restriction. Check Gemini API availability for your region.";
  else if(/referer|referrer|origin.*block|api_key_.*blocked|restriction/.test(msg))
    advice="The key’s restrictions blocked this request. Review this site’s origin and Gemini API permissions in Google Cloud.";
  else if(/billing/.test(msg))
    advice="Google mentioned billing without a specific cause. Check this model’s rate limits and project status in AI Studio before spending.";
  else if(/expired|invalid token|auth.token|token.*used/.test(msg))
    advice="The session token may have expired or been used. Start with a new short-lived token.";
  else if(code===404||/model.*(not found|not supported|does not exist|unavailable|not available)|not_found/.test(msg))
    advice="Google could not open this Live model. Check connection to see the Live models listed for your key.";
  else if(code===403||/permission.denied|forbidden|access denied|not authorized/.test(msg))
    advice="Google denied access. Verify the key’s project, model access and API restrictions in AI Studio.";
  else if(code===1006)
    advice="The connection ended without a server reason. Check the connection again. If it repeats, test Gemini Live in AI Studio and check that your network allows WebSockets.";
  else if(code===1007||code===400||/invalid.argument|invalid json|malformed/.test(msg))
    advice="Google rejected the session settings. Check the Live model name and supported audio and tools.";
  else if(code===1008)
    advice="Google declined the session without a specific cause. Check the API key, model and access in AI Studio.";
  else if(code===1011||code===1013||code>=500&&code<600)
    advice="The service could not finish the session. Wait briefly and try again.";
  else advice="Session closed. Run Check connection with a Gemini API key to test setup.";
  return label+advice;
}
function issueForPacket(error,stage){
  const details=Array.isArray(error.details)?error.details.map(x=>x?.reason).join(" "):"";
  return connectionIssue(Number(error.code),[error.status,error.message,details].join(" "),stage);
}
function setupMessage(model){
  return {setup:{
    model:"models/"+model,
    generationConfig:{responseModalities:["AUDIO"]},
    inputAudioTranscription:{},outputAudioTranscription:{},
    systemInstruction:{parts:[{text:instruction+" Currently selected rack: "+selected}]},
    tools:[{functionDeclarations:actions}]
  }};
}
function openLiveSocket(key){
  const base="wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent";
  return new WebSocket(base+(key.startsWith("auth_tokens/")?"Constrained?access_token=":"?key=")+encodeURIComponent(key));
}
function eligibleModels(models){
  return [...new Set(models.filter(m=>Array.isArray(m.supportedGenerationMethods)&&
    m.supportedGenerationMethods.some(method=>/^bidiGenerateContent$/i.test(method)))
    .map(m=>String(m.name).replace(/^models\//,""))
    .filter(id=>/^gemini-[a-z0-9._-]+$/i.test(id) && !/translat|transcri|image|robotics/i.test(id)))]
    .sort((a,b)=>modelRank(a)-modelRank(b));
}
function modelRank(id){
  if(id==="gemini-2.5-flash-native-audio-latest")return 0;
  if(/-live$/.test(id)&&!id.includes("preview"))return 1;
  if(/-preview-\d{2}-\d{4}$/.test(id))return 3;
  return 2;
}
function invalidCredential(key){
  if(/^\d+$/.test(key)||key==="rfp-solution-builder"||key.length<15||/\s/.test(key))
    return "Enter the full Gemini API key from AI Studio. A project ID, project number or coupon cannot start a session.";
  return "";
}
function testSocket(key,model,signal){
  return new Promise(resolve=>{
    let ws,done=false;
    const finish=(ok,message)=>{
      if(done)return;
      done=true;
      clearTimeout(timer);
      signal.removeEventListener("abort",cancel);
      if(ws){ws.onmessage=ws.onclose=ws.onopen=null;ws.close();}
      resolve({ok,message});
    };
    const cancel=()=>finish(false,"Check stopped.");
    const timer=setTimeout(()=>finish(false,"Live setup timed out. Check your network and try again."),15000);
    if(signal.aborted)return cancel();
    signal.addEventListener("abort",cancel,{once:true});
    try{ws=openLiveSocket(key);}catch{return finish(false,"Browser could not open the Google Live connection.");}
    ws.onopen=()=>ws.send(JSON.stringify(setupMessage(model)));
    ws.onclose=e=>finish(false,connectionIssue(e.code,e.reason,"setup"));
    ws.onmessage=async e=>{
      try{
        const data=JSON.parse(typeof e.data==="string"?e.data:await e.data.text());
        if(data.error)finish(false,issueForPacket(data.error,"setup"));
        else if(data.setupComplete) finish(true,"Live setup passed for "+model+". Click Start microphone and allow access.");
      }catch{finish(false,"Could not read Google's setup response.");}
    };
  });
}
let pendingCheck;
const helpText=$("#checkResult").textContent;
function checkStatus(text,kind=""){
  $("#checkResult").dataset.kind=kind;
  $("#checkResult").textContent=text;
}
function checking(value){
  for(const name of ["checkLive","startLive","model","key"])$("#"+name).disabled=value;
}
function clearCheck(){
  pendingCheck?.abort();pendingCheck=null;
  checking(false);checkStatus(helpText);
  $("#alternatives").replaceChildren();$("#liveModels").replaceChildren();
}
function suggestModels(ids,chosen){
  const list=$("#liveModels");
  list.replaceChildren();
  for(const id of ids){
    const option=document.createElement("option");option.value=id;list.append(option);
  }
  const alternatives=ids.filter(id=>id!==chosen);
  for(const id of alternatives.slice(0,3)){
    const button=document.createElement("button");
    button.type="button";button.textContent="Try "+id;
    button.onclick=()=>{$("#model").value=id;checkConnection();};
    $("#alternatives").append(button);
  }
}
async function checkConnection(){
  if(pendingCheck||!$("#connect").reportValidity())return;
  clearCheck();
  const key=$("#key").value.trim(),model=$("#model").value.trim();
  if(!model.startsWith("gemini-")||model===key)return checkStatus("Use a Gemini model ID in the model field.","error");
  if(invalidCredential(key))return checkStatus(invalidCredential(key),"error");
  if(key.startsWith("auth_tokens/"))return checkStatus("This check would consume a single-use token. Use Start microphone directly.");
  const controller=new AbortController();
  pendingCheck=controller;checking(true);
  const active=()=>pendingCheck===controller;
  checkStatus("Checking the models Google lists for this key…");
  let ids=[],hint="";
  try{
    try{
      const out=await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000",{
        headers:{"x-goog-api-key":key},signal:AbortSignal.any([controller.signal,AbortSignal.timeout(7000)]),
        cache:"no-store",credentials:"omit",redirect:"error",referrerPolicy:"no-referrer"
      });
      const body=await out.json();
      if(out.ok&&Array.isArray(body.models))ids=eligibleModels(body.models);
      else if(!out.ok)hint=issueForPacket({...body.error,code:out.status},"model list");
    }catch{hint="Model lookup was unavailable.";}
    if(!active())return;
    checkStatus("Opening a test session with Google. Microphone is off…");
    const result=await testSocket(key,model,controller.signal);
    if(!active())return;
    if(!result.ok){
      suggestModels(ids,model);
      const links=document.createElement("p");
      for(const [title,path] of [["Rate limits","rate-limit"],["Project status","projects"]]){
        const anchor=document.createElement("a");
        anchor.textContent=title;anchor.href="https://aistudio.google.com/"+path;
        anchor.target="_blank";anchor.rel="noopener noreferrer";
        links.append(anchor,"  ");
      }
      $("#alternatives").append(links);
    }
    checkStatus((result.ok?"":model+" · ")+result.message+(!result.ok&&hint?" "+hint:""),result.ok?"ok":"error");
  }finally{
    if(active()){pendingCheck=null;checking(false);}
  }
}
$("#checkLive").onclick=checkConnection;
$("#model").oninput=$("#key").oninput=clearCheck;

async function connect(key,model) {
  const audio = new AudioContext({sampleRate:16000});
  const session = {audio,cancelled:new Set(),playing:new Set(),next:0,input:"",output:"",ready:false};
  live = session;
  $("#voice").textContent = "End session";
  statusMessage("Connecting microphone…");
  try {
    await audio.resume();
    const stream = await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true}});
    if (live !== session) return stream.getTracks().forEach(track => track.stop());
    session.stream = stream;
    await audio.audioWorklet.addModule("mic.js");
    if (live !== session) return;
    const mic = new AudioWorkletNode(audio,"microphone");
    audio.createMediaStreamSource(stream).connect(mic);
    mic.connect(audio.destination);
    statusMessage("Opening Gemini Live…");
    const socket = openLiveSocket(key);
    session.socket = socket;
    session.send = value => {
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(value));
    };
    session.timeout = setTimeout(() => {
      if (live === session) stop("Connection timed out. Check access or use manual entry.");
    },15000);
    socket.onopen = () => {
      if (live!==session) return;
      statusMessage("Checking Gemini Live setup…");
      session.send(setupMessage(model));
    };
    let queue = Promise.resolve();
    socket.onmessage = event => {
      queue = queue.then(() => receive(session,event.data)).catch(() => {
        if (live === session) stop("Audio session interrupted. Review the survey log before retrying.");
      });
    };
    socket.onclose = event => {
      queue.finally(()=>{
        if(live===session)stop(connectionIssue(event.code,event.reason,session.connected?"audio":"setup"));
      });
    };
    mic.port.onmessage = event => {
      if (session.connected && socket.bufferedAmount < 65536) {
        const data = btoa(String.fromCharCode(...new Uint8Array(event.data)));
        session.send({realtimeInput:{audio:{mimeType:"audio/pcm;rate=16000",data}}});
      }
    };
  } catch {
    if (live === session) stop("Could not start audio. Check microphone permissions and use Chrome over HTTPS or localhost.");
  }
}

$("#voice").onclick = () => live ? stop() : $("#setup").showModal();
$("#cancel").onclick = () => $("#setup").close();
$("#setup").onclose = () => {clearCheck();$("#key").value = "";};
$("#connect").onsubmit = event => {
  event.preventDefault();
  if(pendingCheck)return;
  const key = $("#key").value.trim();
  if(invalidCredential(key))return checkStatus(invalidCredential(key),"error");
  $("#key").value = "";
  $("#setup").close();
  if (key) connect(key,$("#model").value.trim());
};
window.addEventListener("pagehide",() => { if (live) stop(); });
