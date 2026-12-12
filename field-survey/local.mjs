import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {createServer} from "node:http";
import {ledgerRequest} from "./ledger.mjs";
import {pathToFileURL} from "node:url";
export function openDemo(file=":memory:"){
  const sql=new DatabaseSync(file);
  sql.exec("CREATE TABLE IF NOT EXISTS survey_ledger(workspace TEXT NOT NULL,revision INTEGER NOT NULL,payload TEXT NOT NULL,PRIMARY KEY(workspace,revision))");
  return {prepare(query){
    const statement=sql.prepare(query);
    return {bind:(...args)=>({all:()=>({results:statement.all(...args)}),run:()=>({meta:statement.run(...args)})})};
  }};
}
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url){
  const db=openDemo("demo.sqlite");
  const types={"vertex-setup.html":"text/html","intake.js":"text/javascript","extract.mjs":"text/javascript","survey.html":"text/html","index.html":"text/html","style.css":"text/css","survey.js":"text/javascript","voice.js":"text/javascript","mic.js":"text/javascript","demo.html":"text/html"};
  createServer(async(req,res)=>{
    try{
      const url=new URL(req.url,"http://localhost:8080");
      if(url.pathname==="/api/ledger"){
        let body="";
        for await(const chunk of req){body+=chunk;if(body.length>1024){res.writeHead(413).end();return;}}
        const out=await ledgerRequest(new Request(url,{method:req.method,headers:req.headers,body:body||undefined}),db);
        res.writeHead(out.status,Object.fromEntries(out.headers)).end(await out.text());return;
      }
      const path=url.pathname.slice(1)||"index.html";
      if(path==="demo.html"){res.writeHead(302,{Location:"https://adityakadam1997.github.io/rfp-solution-builder/demo.html"}).end();return;}
      if(!Object.hasOwn(types,path)){res.writeHead(404).end();return;}
      res.writeHead(200,{"content-type":types[path]+";charset=utf-8"}).end(readFileSync(path==="survey.html"?"index.html":path));
    }catch{res.writeHead(500).end();}
  }).listen(8080,"127.0.0.1",()=>console.log("Open http://127.0.0.1:8080"));
}
