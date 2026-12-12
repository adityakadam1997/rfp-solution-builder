(async()=>{
 const vertex=document.querySelector('meta[name="vertex-session"]');
 const {model,extraction}=await import("./extract.mjs");
 const dlg=$("#intake"), note=$("#notice"), txt=$("#raw"), pick=$("#doc");
 let pdf="", name="", results=[], extras=[], method="";
 const example="4.2 Provide 6 free 10G ports.\n5.1 Provide 2 independent power feeds.\n6.1 Supply 4 compute hosts.\n7.3 Reserve 12 TB of usable DR storage.";
 const patterns=[/(\d+)\s+(?:free\s+)?10\s*g(?:bps|be)?\s+(?:network\s+)?ports?\b/i,/(\d+)\s+(?:independent\s+)?power feeds?\b/i,/(\d+)\s+(?:physical |compute |physical compute )?hosts?\b/i,/(\d+)\s*tb\s+(?:of )?(?:usable )?(?:dr|disaster recovery) storage/i];
 const questions=["Should the 10G ports be split across redundant switches, and who supplies optics?","Must each feed support the full rack load during failover?","Does the required host count include N+1 capacity, and what CPU and RAM are required per host?","Is usable DR capacity measured after protection overhead and before deduplication?"];
 const clean=(s,n)=>typeof s==="string"?s.trim().slice(0,n):"";
 function clear(){results=[];extras=[];$("#reviewRfp").hidden=true;note.textContent=""}
 function display(items,qs,origin){
   clear();method=origin;
   const container=$("#found");container.replaceChildren();
   extras=qs.map(q=>clean(q,420)).filter(Boolean).slice(0,10);
   for(const item of items.slice(0,40)){
     if(!Object.hasOwn(catalog,item?.rack))continue;
     const {rack}=item,rule=catalog[rack];
     if(items.filter(i=>i?.rack===rack).length>1){
       const q="Please confirm the applicable quantity for "+rule.unit+" across the listed clauses.";
       if(!extras.includes(q))extras.push(q);continue;
     }
     const card=document.createElement("section");
     card.innerHTML='<b></b><p></p><div class="fields"><label>Include<input type="checkbox" checked></label><label>Clause or page<input required maxlength="24" placeholder="4.2"></label><label>Required<input type="number" min="1" required></label></div><label>Pre-bid question<textarea rows="2"></textarea></label>';
     const [use,cl,num]=card.querySelectorAll("input"),q=card.querySelector("textarea");
     const quote=clean(item.quote,320);
     card.querySelector("b").textContent=rack+" · "+rule.unit+" (1–"+rule.max+")";
     card.querySelector("p").textContent=quote||"Check quantity against the original document.";
     cl.value=clean(String(item.clause??""),24);num.max=rule.max;num.value=item.required??"";
     q.value=clean(item.question,420)||questions[Object.keys(catalog).indexOf(rack)];
     results.push({use,cl,num,q,rack,quote});container.append(card);
   }
   $("#extra").value=extras.join("\n");
   $("#reviewRfp").hidden=!results.length&&!extras.length;
   $("#approve").disabled=!results.length;
   note.textContent=origin+" · "+results.length+" checks found. "+(results.length?"Verify each excerpt, clause and quantity before starting.":"Use the example format or review the clarification questions.");
 }
 function local(){
   const items=[],qs=[];
   for(const line of txt.value.split(/\n/)){
     if(!line.trim())continue;
     const clause=line.match(/^\s*(?:clause\s*)?(\d+(?:\.\d+)*)[.):\s-]/i)?.[1]||"";
     let matched=false;
     patterns.forEach((p,i)=>{
       const m=line.match(p);if(!m)return;
       matched=true;
       if(/\b(?:optional|maximum|up to|not required|or)\b|\d[.,–-]\d+\s*(?:tb|free|10g|hosts|compute|power|independent)/i.test(line)){
         qs.push("Please confirm the minimum quantity for "+catalog[Object.keys(catalog)[i]].unit+" in clause "+clause+"?");return;
       }
       items.push({rack:Object.keys(catalog)[i],required:Number(m[1]),quote:line,clause});
     });
     if(!matched&&qs.length<8)qs.push("Please clarify the measurable acceptance criteria for “"+line.slice(0,130)+"”?");
   }
   display(items,qs,"Local rules");
 }
 function read(){
   const items=results.filter(r=>r.use.checked).map(({rack,cl,num,q,quote})=>({rack,clause:cl.value.trim(),required:num.valueAsNumber,question:q.value.trim().slice(0,420),quote}));
   return {name:name||"Pasted RFP",method,items,questions:$("#extra").value.split("\n").map(q=>q.trim().slice(0,420)).filter(Boolean).slice(0,25)};
 }
 function csv(d){
   download("pre-bid",["Tender","Check","Clause or page","Required","Unit","Source excerpt","Question","Status"],[
    ...d.items.map(i=>[d.name,i.rack,i.clause,i.required,catalog[i.rack].unit,i.quote,i.question,"Draft"]),
    ...d.questions.map(q=>[d.name,"","","","","",q,"Draft"])]);
 }
 $("#openRfp").onclick=()=>{if(live||draft){$("#error").textContent="End the voice session and finish or edit the observation first.";return}dlg.showModal()};
 $("#dismiss").onclick=()=>dlg.close();
 dlg.onclose=()=>$("#analysisKey").value="";
 $("#example").onclick=()=>{clear();pdf="";pick.value="";name="DC-28";txt.value=example;local()};
 txt.oninput=()=>{clear();name="";pdf="";pick.value=""};
 pick.onchange=async()=>{
   clear();pdf="";txt.value="";name="";
   const f=pick.files[0];if(!f)return;
   if(f.size>4000000||!/[.](pdf|txt|md|csv)$/i.test(f.name)){note.textContent="Choose a PDF or text file up to 4 MB.";return}
   name=f.name;
   if(/\.pdf$/i.test(name)){
     const reader=new FileReader();
     reader.onload=()=>{if(pick.files[0]===f){pdf=reader.result.split(",")[1];note.textContent="PDF ready. Select Analyse with Gemini."}};
     reader.readAsDataURL(f);
   }else{const data=await f.text();if(pick.files[0]===f)txt.value=data}
 };
 $("#rules").onclick=()=>{if(pdf||!txt.value.trim()||txt.value.length>50000){note.textContent="Paste up to 50,000 characters for local extraction, one requirement per line.";return}local()};
 $("#credentials").hidden=!!vertex;
 $("#analyse").onclick=async()=>{
   const keyInput=$("#analysisKey");
   if(!pdf&&(!txt.value.trim()||txt.value.length>50000)){note.textContent="Choose a PDF or enter up to 50,000 characters.";return}
   if(!vertex&&!keyInput.value.trim()){note.textContent="Enter a Gemini API key or use local text extraction.";return}
   clear();note.textContent="Reading clauses with Gemini…";$("#inputs").disabled=true;
   try{
     const file=pdf?{pdf}:{text:txt.value};
     const res=await fetch(vertex?"/api/extract":"https://generativelanguage.googleapis.com/v1beta/models/"+model+":generateContent",{
       method:"POST",headers:{"Content-Type":"application/json",...(vertex?{"X-Session":vertex.content}:{"x-goog-api-key":keyInput.value.trim()})},
       body:JSON.stringify(vertex?file:extraction(file)),signal:AbortSignal.timeout(90000)});
     if(!res.ok)throw Error(String(res.status));
     const data=await res.json(),answer=JSON.parse(data.candidates[0].content.parts.filter(p=>!p.thought).map(p=>p.text).join(""));
     display(answer.items||[],answer.questions||[],"Gemini");
   }catch(e){note.textContent="Gemini could not extract the document "+(/^\d+$/.test(e.message)?"("+e.message+")":"")+". Check access and quota, or paste text and use local rules."}
   finally{$("#inputs").disabled=false;keyInput.value=""}
 };
 $("#preCsv").onclick=()=>csv(read());
 $("#approve").onclick=()=>{
   const d=read();
   if(!d.items.length||d.items.some(i=>!/^\d+(?:\.\d+)*$/.test(i.clause)||!Number.isInteger(i.required)||i.required<1||i.required>catalog[i.rack].max)){
     note.textContent="Select a check, enter a numeric clause or page and use whole quantities within the displayed limits.";note.scrollIntoView();return;
   }
   d.id=crypto.randomUUID();
   localStorage.setItem("rfp:"+d.id,JSON.stringify(d));location.replace(location.pathname+location.search+"#"+d.id);location.reload();
 };
 function list(){
   const select=$("#tenders");
   for(const k of Object.keys(localStorage).filter(k=>k.startsWith("rfp:"))){
     try{const d=JSON.parse(localStorage.getItem(k));select.add(new Option(d.name+" · "+d.id.slice(0,5),d.id))}catch{}
   }
   select.value=active?.id||"";
   select.onchange=()=>{location.hash=select.value;location.reload()};
 }
 list();
 if(active){
   $("#savedQuestions").hidden=false;$("#savedCsv").onclick=()=>csv(active);
   for(const q of [...active.items.map(i=>i.rack+" §"+i.clause+" · "+i.question),...active.questions]){
     const li=document.createElement("li");li.textContent=q;$("#savedList").append(li);
   }
 }
})();
