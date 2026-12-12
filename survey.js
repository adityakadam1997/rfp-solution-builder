"use strict";
const $ = selector => document.querySelector(selector);
const catalog = {
  A12:{clause:"4.2",title:"10G network ports",unit:"free 10G ports",required:4,max:48,owner:"Network Operations",sku:"NET-10G",rate:1800,ask:"Can the additional 10G ports be delivered before commissioning?"},
  R12:{clause:"5.1",title:"Power redundancy",unit:"independent power feeds",required:2,max:2,owner:"Facilities",sku:null,rate:null,ask:"Can Facilities verify an independent second path and supply a validated rate?"},
  C04:{clause:"6.1",title:"Private cloud cluster",unit:"available compute hosts",required:3,max:16,owner:"Cloud Platform",sku:"HOST-32",rate:42000,ask:"When can the remaining 32-core hosts join the primary cluster?"},
  D07:{clause:"7.3",title:"DR storage",unit:"TB of usable DR storage",required:8,max:64,owner:"Storage Operations",sku:"DR-TB",rate:3200,ask:"Can the recovery site reserve the additional usable TB before replication?"}
};
const active=JSON.parse(localStorage.getItem("rfp:"+location.hash.slice(1))||"null");
const racks=active?Object.fromEntries(active.items.map(i=>[i.rack,{...catalog[i.rack],clause:i.clause,required:i.required,ask:i.question}])):catalog;
const storageName=active?"ledger:"+active.id:"dc27-v2";
const ids=Object.keys(racks);
if(active){
  $(".intro small").textContent="RFP INTELLIGENCE LAB / "+active.name;
  $("progress").max=ids.length;
  document.querySelectorAll("[data-rack]").forEach(b=>b.hidden=!ids.includes(b.dataset.rack));
  $("#setup p:last-of-type").textContent="Ask what rack "+ids[0]+" requires. Report your count, wait for the readback and say Confirm survey.";
}
let selected=ids[0], draft=null, rows=[], ready=false, key;
const latest=rack=>rows.find(r=>r.rack===rack);
const money=n=>"₹"+n.toLocaleString("en-IN");
const source=rack=>{
  const rule=racks[rack];
  return {rack,...rule,text:"Rack "+rack+" requires at least "+rule.required+" "+rule.unit+"."};
};
function showTab(name){
  for(const tab of ["field","bid","log"]) $("#"+tab).hidden=tab!==name;
  document.querySelectorAll("[data-tab]").forEach(b=>b.setAttribute("aria-pressed",b.dataset.tab===name));
}
function bid(){
  const items=ids.map(rack=>{
    const r=latest(rack), rule=source(rack);
    const status=!r?"Unchecked":!r.gap?"Meets clause":rule.sku?"Shortfall":"SKU needed";
    const cost=r?.gap && rule.rate!=null?r.gap*rule.rate:null;
    return {...rule,status,row:r,cost};
  });
  const subtotal=items.reduce((s,v)=>s+(v.cost??0),0);
  const open=items.filter(v=>v.row?.gap).length;
  const unchecked=items.filter(v=>!v.row).length;
  const unmapped=items.filter(v=>v.status==="SKU needed").length;
  return {items,subtotal,open,unchecked,unmapped};
}
function cells(id,values,type){
  const body=$("#"+id),tr=document.createElement("tr");
  const headings=body.parentNode.querySelectorAll("th");
  values.forEach((value,i)=>{
    const cell=document.createElement("td");
    cell.textContent=value;cell.dataset.label=headings[i].textContent;
    if(i===2&&type) cell.className=type;
    tr.append(cell);
  });
  body.append(tr);
}
function refreshLog(){
  const {items,subtotal,open,unchecked,unmapped}=bid();
  $("#progress").textContent=(ids.length-unchecked)+" of "+ids.length+" checked";
  $("progress").value=ids.length-unchecked;
  $("#events").replaceChildren();
  for(const r of rows){
    cells("events",["#"+r.revision,r.rack+" §"+r.clause,r.count+" / "+r.required,r.action,r.order||r.closed||"—",r.owner||racks[r.rack].owner,r.channel,
      new Date(r.at).toLocaleString("en-IN",{timeZone:"Asia/Kolkata",day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit"})]);
  }
  $(".empty").hidden=rows.length>0;
  $("#export").disabled=!rows.length;
  $("#boq").disabled=!rows.length;
  $("#matrix").replaceChildren();$("#queries").replaceChildren();
  $("#open").textContent=open;
  $("#mrc").textContent=items.some(v=>v.cost!==null)?money(subtotal):"—";
  $("#arc").textContent=items.some(v=>v.cost!==null)?money(subtotal*12):"—";
  $("#gate").textContent=unchecked||open?"Hold for review · "+unchecked+" unchecked · "+open+(open===1?" shortfall · ":" shortfalls · ")+unmapped+" unpriced":"All selected checks passed. Awaiting architect review.";
  $("#design").textContent=active?"Reviewed scope · "+items.map(i=>i.required+" "+i.unit+" (§"+i.clause+")").join(" · "):"Proposed baseline for DC-27: three 32-core hosts at the primary site, four free 10G ports, two independent power feeds and 8 TB usable at the recovery site. "+(open||unchecked?"Capacity is still conditional.":"Field counts support the baseline.");
  for(const v of items){
    const r=v.row;
    cells("matrix",[v.rack+" §"+v.clause,(r?.count??"—")+" / "+v.required,v.status,r?.order||"—",v.sku||"Unmapped",r?.gap??"—",
      v.rate?money(v.rate):"—",v.cost?money(v.cost):"—"],!r?"":r.gap?"issue":"ok");
    if(!r||r.gap){
      const li=document.createElement("li");
      li.textContent=v.rack+" · "+(r?v.owner+" — "+v.ask:"Verify "+v.required+" "+v.unit+" on site.");
      $("#queries").append(li);
    }
  }
}
async function browserLedger(opts){
  const {ledgerRequest}=await import('./ledger.mjs');
  const db={prepare(){return {bind(workspace,revision,payload){
    const storage="rfp-ledger-"+workspace;
    const read=()=>JSON.parse(localStorage.getItem(storage)||"[]");
    return {
      all:()=>({results:read().map(payload=>({payload}))}),
      run:()=>{
        const entries=read();
        if(entries.length+1!==revision)return {meta:{changes:0}};
        entries.unshift(payload);
        localStorage.setItem(storage,JSON.stringify(entries));
        return {meta:{changes:1}};
      }
    };
  }}}};
  const action=()=>ledgerRequest(new Request(location.href,opts),db);
  return navigator.locks?navigator.locks.request("rfp-ledger",action):action();
}
async function request(payload){
  const res=await browserLedger({method:payload?"POST":"GET",cache:"no-store",
    headers:{Authorization:"Bearer "+key,"Content-Type":"application/json"},body:payload?JSON.stringify(payload):undefined});
  const data=await res.json();
  if(!res.ok||!Array.isArray(data))throw Error(data.error||"Local record unavailable.");
  rows=data;ready=true;
  $("#sync").textContent="Saved locally · v"+rows.length;
}
async function init(){
  try {
    key=localStorage.getItem(storageName);
    if(!key){
      key=Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,"0")).join("");
      localStorage.setItem(storageName,key);
    }
    if(localStorage.getItem("rfp-survey-v1")){
      $("#legacy").hidden=false;
      $("#legacy").textContent="Previous local survey data remains on this device. ";
      const btn=document.createElement("button");btn.textContent="Export previous CSV";
      btn.onclick=()=>download("original",["at","rack","count","order"],JSON.parse(localStorage.getItem("rfp-survey-v1")).map(r=>[r.at,r.rack,r.count,r.order]));
      $("#legacy").append(btn);
    }
    await request();refreshLog();selectRack(ids[0]);
  } catch(e){
    $("#sync").textContent="Offline";
    $("#error").textContent="Could not open the survey. Allow site storage and reload to reconnect.";
  }
}
function render(mode, count) {
  const rule = source(selected);
  const gap = Math.max(0,rule.required - count);
  const valid = Number.isInteger(count) && count >= 0 && count <= rule.max;
  $("#hint").textContent="Ask “What does rack "+selected+" require?”";
  $("#impact").textContent=!valid ? "A shortfall goes to "+rule.owner+". "+(rule.sku?rule.sku+" costs "+money(rule.rate)+" per unit per month in the sample catalogue.":"This item has no mapped SKU. Pricing will stay on hold.") :
    !gap ? "This check meets the clause. No extra capacity is required." :
    rule.owner+" · "+(rule.sku ? gap+" × "+rule.sku+" at "+money(rule.rate)+" = "+money(gap*rule.rate)+" per month in the draft BOQ." : "No mapped SKU. Hold pricing and request a Facilities quote.");
  $("#clause").textContent = "RACK " + selected + "   /   CLAUSE " + rule.clause;
  $("#title").textContent = rule.title;
  $("#quote").textContent = rule.text;
  $("#target").textContent = rule.required;
  $("#observed").textContent = valid ? count : "—";
  $("#shortfall").textContent = valid ? gap : "—";
  $("#tag").textContent = mode === "form" ? "Inspecting" : mode === "review" ? "In review" : gap ? "Shortfall" : "Meets clause";
  $(".meter").replaceChildren();
  for (let i=0; i<rule.required; i++) {
    const slot = document.createElement("i");
    if (valid) slot.className = count > i ? "present" : "missing";
    $(".meter").append(slot);
  }
  for (const id of ["form","receipt","review"]) $("#" + id).hidden = mode !== id;
  $("#label").textContent = "How many " + rule.unit + " did you find?";
  $("#count").max = rule.max;
  document.querySelectorAll("[data-rack]").forEach(button => {
    button.setAttribute("aria-pressed", button.dataset.rack === selected);
  });
  $("#error").textContent = "";
}

function selectRack(rack, fresh=false) {
  if (!Object.hasOwn(racks,rack)) throw Error("Choose a listed rack.");
  showTab("field");
  selected = rack;
  draft = null;
  const row = latest(rack);
  $("#count").value = "";
  if (!row || fresh) return render("form");
  render("receipt",row.count);
  $("#next").textContent=ids.some(id=>!latest(id))?"Next check":"View bid pack";
  $("#result").textContent = row.gap
    ? "Saved " + row.order + " for " + row.owner + ". Shortfall of " + row.gap + "."
    : row.closed ? "Meets clause. Closed "+row.closed+" and removed the addition from the BOQ." : "Saved. This count meets the requirement. No work order needed.";
}

function propose(rack,count,channel="Manual") {
  if (!Object.hasOwn(racks,rack)) throw Error("Unknown rack.");
  const rule = source(rack);
  if (!Number.isInteger(count) || count<0 || count>rule.max) throw Error("Provide a whole count from 0 to " + rule.max + ".");
  showTab("field");
  selected = rack;
  const gap = Math.max(0,rule.required-count);
  draft = {rack, count, gap, clause:rule.clause, required:rule.required,
    owner:gap ? rule.owner : "", channel, previous:latest(rack)?.id};
  $("#count").value = count;
  render("review",count);
  const summary = rack + " has " + count + " of " + rule.required + " required. " +
    (gap ? "Save a shortfall of " + gap + " for " + rule.owner + "?" : "Save as meeting this clause?");
  $("#summary").textContent = summary;
  return {summary, gap, saved:false};
}

async function confirmSurvey(){
  const proposal=draft;
  if(!proposal||!ready)throw Error("Check your connection and review the count first.");
  $("#save").disabled=true;
  try{
    const {rack,count,channel,previous}=proposal;
    await request({rack,count,channel,previous,...(active?{target:proposal.required,section:proposal.clause}:{})});
    const row=latest(rack);
    if(draft===proposal)selectRack(rack);
    refreshLog();
    return {saved:true,rack,count,gap:row.gap,order:row.order,closed:row.closed,owner:row.owner,revision:row.revision};
  }finally{$("#save").disabled=false;}
}
document.querySelectorAll("[data-tab]").forEach(b=>b.onclick=()=>showTab(b.dataset.tab));
$("#next").onclick=()=>{
  const next=ids.find(id=>!latest(id));
  if(next)selectRack(next);else showTab("bid");
};
function download(name,columns,values){
  const line=arr=>arr.map(v=>{
    let s=String(v??"");
    if(/^\s*[=+@-]/.test(s))s="'"+s;
    return '"'+s.replaceAll('"','""')+'"';
  }).join(",");
  const file=new Blob(["\uFEFF"+[columns,...values].map(line).join("\r\n")],{type:"text/csv;charset=utf-8"});
  const link=document.createElement("a");link.href=URL.createObjectURL(file);
  link.download=(active?"RFP-"+active.id.slice(0,5)+"-":"DC-27-")+name+".csv";link.click();setTimeout(()=>URL.revokeObjectURL(link.href),2000);
}
$("#boq").onclick=()=>download("bid-draft",["Tender","Catalogue","Clause","Requirement","Required","Observed","Status","Owner","Order","SKU","Add qty","Monthly INR per unit","MRC INR","ARC INR","Action","Revision","Approval"],
  bid().items.map(v=>[active?.name||"DC-27","DEMO v1.0",v.clause,v.text,v.required,v.row?.count,v.status,v.owner,v.row?.order,v.sku,v.row?.gap,v.rate,v.cost,v.cost===null?null:v.cost*12,!v.row?"Inspect on site":v.row.gap?v.ask:"Review",v.row?.revision,"Internal draft"]));
$("#export").onclick=()=>{
  const columns=["at","revision","rack","clause","required","count","gap","action","order","closed","owner","channel"];
  download("history",columns,rows.map(r=>columns.map(k=>r[k])));
};
document.querySelectorAll("[data-rack]").forEach(button => {
  button.onclick = () => selectRack(button.dataset.rack);
});
$("#count").oninput = () => render("form",$("#count").valueAsNumber);
for (const [name,delta] of [["minus",-1],["plus",1]]) {
  $("#"+name).onclick = () => {
    const input = $("#count");
    input.value = Math.min(racks[selected].max, Math.max(0,Number(input.value)+delta));
    input.oninput();
  };
}
$("#form").onsubmit = event => {
  event.preventDefault();
  propose(selected,$("#count").valueAsNumber);
};
$("#edit").onclick = () => {
  draft = null;
  render("form",$("#count").valueAsNumber);
  $("#count").focus();
};
$("#again").onclick = () => selectRack(selected,true);
$("#save").onclick = () => confirmSurvey().catch(error => $("#error").textContent = error.message);

showTab("field");refreshLog();selectRack(ids[0]);init();
