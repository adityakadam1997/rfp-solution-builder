const {parseHTML}=require("linkedom");
const fs=require("node:fs");
const vm=require("node:vm");
const assert=require("node:assert/strict");
async function check(){
 const {openDemo}=await import("./local.mjs");
 const {ledgerRequest}=await import("./ledger.mjs");
 const db=openDemo();
 const base=fs.existsSync("public/survey.html")?"public/":"";
 const {window,document}=parseHTML(fs.readFileSync(base?base+"survey.html":"index.html","utf8"));
 const localStorage={records:{},getItem(k){return this.records[k]},setItem(k,v){this.records[k]=v}};
 const fetch=(path,opts)=>ledgerRequest(new Request("http://localhost"+path,opts),db);
 const context=vm.createContext({window,document,localStorage,fetch,crypto,console,assert,setTimeout,clearTimeout});
 const frame=n=>{if(process.env.FRAMES)fs.writeFileSync(process.env.FRAMES+"/"+n+".html",document.toString())};
 const src=["survey.js","voice.js"].map(name=>fs.readFileSync(base+name,"utf8")).join("\n");
 vm.runInContext(src,context);
 await new Promise(resolve=>setImmediate(resolve));
 const run=code=>vm.runInContext(code,context);
 assert.equal(run("ready"),true);
 frame(0);
 run("propose('A12',1)");frame(1);
 run("propose('A12',2)");frame(2);
 assert.equal(run("rows.length"),0);
 const order=(await run("confirmSurvey()")).order;frame(3);
 await run("propose('A12',2);confirmSurvey()");
 assert.equal(run("rows.length"),1);
 for(const [rack,count,n] of [["R12",1,4],["C04",3,5],["D07",6,6]]){
   await run("propose('"+rack+"',"+count+");confirmSurvey()");frame(n);
 }
 run("showTab('bid')");frame(7);
 assert.equal(run("bid().subtotal"),10000);
 assert.equal(run("bid().unmapped"),1);
 assert.equal(run("bid().open"),3);
 await run("propose('A12',4);confirmSurvey()");frame(8);
 assert.equal(run("latest('A12').closed"),order);
 run("showTab('bid')");frame(9);
 assert.equal(run("bid().subtotal"),6400);
 run("showTab('log')");frame(10);
 run("$('#setup').setAttribute('open','')");frame(11);
 console.log("PASS   Corrected draft, duplicate save and four cloud checks");
 console.log("PASS   INR 10000 to 6400, same order closed, power unpriced");
 const session={};
 const tool=(name,args={})=>run("runTool")(session,{name,args});
 assert.equal((await tool("read_requirement",{rack:"C04"})).required,3);
 assert.equal((await tool("bid_impact")).pricedMonthlyINR,6400);
 assert.equal((await tool("next_check")).complete,true);
 await assert.rejects(tool("review_count",{rack:"A12",count:-1}));
 await assert.rejects(tool("review_count",{rack:"R12",count:3}));
 await assert.rejects(tool("read_requirement",{rack:"Z7"}));
 await tool("review_count",{rack:"R12",count:2});
 session.input="confirm survey";
 await assert.rejects(tool("save_survey"));
 session.ready=true;
 session.input="don't confirm survey";
 await assert.rejects(tool("save_survey"));
 session.input="Confirm survey.";
 assert.ok((await tool("save_survey")).closed);
 await assert.rejects(tool("save_survey"));
 await tool("review_count",{rack:"A12",count:1});await tool("cancel_review");
 assert.equal(run("rows.length"),6);
 console.log("PASS   Six Gemini tools, early confirmation, negation, replay and cancel");
 await assert.rejects(run('request({rack:"A12",count:0,channel:"Manual",previous:"stale"})'));
 const alt=await fetch("/api/ledger",{headers:{Authorization:"Bearer "+"a".repeat(64)}});
 assert.equal((await alt.json()).length,0);
 assert.equal((await fetch("/api/ledger",{})).status,401);
 await run("request()");
 assert.equal(run("rows.length"),6);
 console.log("PASS   Stale update rejected, second workspace isolated");
 const outbound=[];
 const connection={input:"",output:"",pending:null,ready:false,cancelled:new Set(),playing:new Set(),send:p=>outbound.push(p)};
 context.fixture=connection;
 run("live=fixture");
 const packet=payload=>run("receive")(connection,JSON.stringify(payload));
 const call=async (name,args={})=>{
   await packet({toolCall:{functionCalls:[{id:"test-"+outbound.length,name,args}]}});
   return outbound.at(-1).toolResponse.functionResponses[0].response;
 };
 const speech=text=>packet({serverContent:{inputTranscription:{text}}});
 const end=()=>packet({serverContent:{turnComplete:true}});
 await speech("I see six terabytes");
 await call("review_count",{rack:"D07",count:6});await end();
 await speech("Correction. Eight terabytes");
 await call("review_count",{rack:"D07",count:8});await end();
 await speech("Don't confirm survey");
 assert.ok((await call("save_survey")).error);await end();
 assert.equal(run("rows.length"),6);
 await speech("Confirm ");await speech("survey.");
 const answer=await call("save_survey");
 assert.ok(answer.saved&&answer.closed);
 assert.equal(run("rows.length"),7);
 assert.equal(run("bid().open"),0);
 console.log("PASS   Simulated Live packets, correction, negative phrase and split confirmation");
 // No external requests. This fake socket returns only the selected protocol event.
 const sample="example-test-credential-only";
 const events=[];
 let reply;
 context.AbortSignal=AbortSignal;
 context.AbortController=AbortController;
 context.WebSocket=class {
   constructor(url){assert.ok(url.startsWith("wss://generativelanguage.googleapis.com/"));queueMicrotask(()=>this.onopen?.());}
   send(s){events.push(JSON.parse(s));queueMicrotask(()=>{
     if(reply.close)this.onclose?.({code:reply.close,reason:reply.reason});
     else this.onmessage?.({data:JSON.stringify(reply)});
   });}
   close(){}
 };
 const lookup=[];
 context.fetch=async(url,opts)=>{
   lookup.push(url);assert.equal(opts.headers["x-goog-api-key"],sample);
   return {ok:true,json:async()=>({models:[
     {name:"models/gemini-3.5-transcribe-live",supportedGenerationMethods:["bidiGenerateContent"]},
     {name:"models/gemini-2.5-flash-native-audio-latest",supportedGenerationMethods:["bidiGenerateContent"]},
     {name:"models/gemini-example-text",supportedGenerationMethods:["generateContent"]}
   ]})};
 };
 const el=name=>document.querySelector("#"+name);
 el("connect").reportValidity=()=>true;
 el("key").value=sample;
 reply={setupComplete:{}};
 await run("checkConnection()");
 assert.equal(el("checkResult").dataset.kind,"ok");
 assert.equal(events.length,1);
 assert.equal(events[0].setup.tools[0].functionDeclarations.length,6);
 assert.equal(events[0].setup.generationConfig.responseModalities[0],"AUDIO");
 assert.equal(lookup.length,1);assert.ok(!lookup[0].includes(sample));
 for(const [event,expected] of [
   [{error:{code:400,message:"API key not valid "+sample}},/credential/],
   [{error:{code:403,message:"SERVICE_DISABLED"}},/disabled/],
   [{error:{code:404,message:"NOT_FOUND"}},/Live model/],
   [{close:1008,reason:"Quota exceeded "+sample},/usage limit/],
   [{close:1006,reason:""},/WebSockets/],
   [{close:1011,reason:"You exceeded your current quota, please check your plan and billing details"},/usage limit/],
   [{close:1011,reason:"Billing is required for this project"},/billing requirement/],
   [{close:1011,reason:"Check your plan and billing details"},/without a specific cause/],
   [{close:1011,reason:sample},/1011/]
 ]){
   reply=event;await run("checkConnection()");
   assert.match(el("checkResult").textContent,expected);
   assert.ok(!el("checkResult").textContent.includes(sample));
   assert.equal(el("alternatives").querySelectorAll("button").length,1);
   assert.equal(el("alternatives").querySelector("button").textContent,"Try gemini-2.5-flash-native-audio-latest");
 }
 const requests=lookup.length;
 el("key").value="auth_tokens/single-use";
 await run("checkConnection()");
 assert.equal(lookup.length,requests);
 assert.equal(events.length,10);
 el("setup").onclose();
 assert.equal(el("key").value,"");
 console.log("PASS   Live setup probe, redaction, model filtering, failure categories and token guard");
 console.log("Tool fixtures only. Live speech requires a credential.");
}
check().catch(e=>{console.error(e);process.exitCode=1});
