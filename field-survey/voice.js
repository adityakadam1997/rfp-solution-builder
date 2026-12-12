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

const instruction = `You assist a hands-busy data centre technician with synthetic RFP DC-27.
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
      return {...source(args.rack),lastCount:latest(args.rack)?.count ?? null};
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
  if (packet.error) return stop("Gemini rejected the session. Check model access, credential and quota.");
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
    const base = "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent";
    const suffix = key.startsWith("auth_tokens/") ? "Constrained?access_token=" : "?key=";
    const socket = new WebSocket(base + suffix + encodeURIComponent(key));
    session.socket = socket;
    session.send = value => {
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(value));
    };
    session.timeout = setTimeout(() => {
      if (live === session) stop("Connection timed out. Check access or use manual entry.");
    },15000);
    socket.onopen = () => session.send({setup:{
      model:"models/" + model,
      generationConfig:{responseModalities:["AUDIO"]},
      inputAudioTranscription:{},outputAudioTranscription:{},
      systemInstruction:{parts:[{text:instruction + " Currently selected rack: " + selected}]},
      tools:[{functionDeclarations:actions}]
    }});
    let queue = Promise.resolve();
    socket.onmessage = event => {
      queue = queue.then(() => receive(session,event.data)).catch(() => {
        if (live === session) stop("Audio session interrupted. Review the survey log before retrying.");
      });
    };
    socket.onclose = () => {
      if (live === session) stop("Disconnected. Check Gemini access, model and quota, or enter the count manually.");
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
$("#setup").onclose = () => $("#key").value = "";
$("#connect").onsubmit = event => {
  event.preventDefault();
  const key = $("#key").value.trim();
  $("#key").value = "";
  $("#setup").close();
  if (key) connect(key,$("#model").value.trim());
};
window.addEventListener("pagehide",() => { if (live) stop(); });
