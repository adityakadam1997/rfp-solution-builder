// One append-only stream per anonymous demonstration. Credentials never enter the record.
const rules = {
  A12:[4,48,"Network Operations","4.2"], R12:[2,2,"Facilities","5.1"],
  C04:[3,16,"Cloud Platform","6.1"], D07:[8,64,"Storage Operations","7.3"]
};
function json(data,status=200){
  return Response.json(data,{status,headers:{"Cache-Control":"private, no-store"}});
}
export async function ledgerRequest(req,db) {
  const token=req.headers.get("authorization")||"";
  if(!/^Bearer [a-f0-9]{64}$/.test(token)) return json({error:"Missing workspace key."},401);
  const hash=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token));
  const workspace=Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,"0")).join("");
  const list=async()=> (await db.prepare("SELECT payload FROM survey_ledger WHERE workspace=? ORDER BY revision DESC").bind(workspace).all()).results.map(r=>JSON.parse(r.payload));
  if(req.method==="GET") return json(await list());
  if(req.method!=="POST" || !req.headers.get("content-type")?.startsWith("application/json")) return json({error:"JSON required."},400);
  if(Number(req.headers.get("content-length"))>1024)return json({error:"Unexpected request size."},413);
  const body=await req.json().catch(()=>null);
  if(!body || !Object.hasOwn(rules,body.rack) || typeof body.rack!=="string")return json({error:"Unknown check."},400);
  const {rack,count,previous,channel}=body;
  const [base,max,team,ref]=rules[rack];
  const required=body.target??base,clause=body.section??ref;
  if(!Number.isInteger(required)||required<1||required>max||typeof clause!=="string"||clause.length>24||!/^\d+(?:\.\d+)*$/.test(clause))return json({error:"Invalid requirement."},400);
  if(!Number.isInteger(count)||count<0||count>max||!["Manual","Gemini Live"].includes(channel))
    return json({error:"Invalid count or input method."},400);
  const rows=await list(), prior=rows.find(r=>r.rack===rack);
  if((prior?.id??null)!==(previous??null))return json({error:"This check changed since review. Refresh and review again."},409);
  if(prior&&(prior.required!==required||prior.clause!==clause))return json({error:"Start a new survey for a changed baseline."},409);
  if(prior?.count===count)return json(rows);
  if(rows.length>=200)return json({error:"This demonstration has reached 200 revisions."},409);
  const id=crypto.randomUUID(),gap=Math.max(0,required-count);
  const order=gap?(prior?.order||"WO-"+id.slice(0,8).toUpperCase()):"";
  const action=gap?(prior?.order?"Updated":"Opened"):prior?.order?"Closed":"Verified";
  const event={revision:rows.length+1,id,rack,clause,count,required,gap,owner:gap?team:"",order,
    closed:action==="Closed"?prior.order:"",action,channel,at:new Date().toISOString()};
  // The composite primary key is a compare-and-swap on the stream revision.
  const result=await db.prepare("INSERT OR IGNORE INTO survey_ledger(workspace,revision,payload) VALUES(?,?,?)")
    .bind(workspace,event.revision,JSON.stringify(event)).run();
  if(!result.meta.changes)return json({error:"A concurrent save won. Reload before retrying."},409);
  return json([event,...rows],201);
}
