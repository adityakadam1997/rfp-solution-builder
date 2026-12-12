"use strict";
// Private Cloud Shell edition. Reuse the survey's audio capture, tools and save gate.
const vertexConfig=document.querySelector('meta[name="vertex-session"]');
const vertexModel=vertexConfig.dataset.model;
const vertexProtocol=vertexConfig.content;
openLiveSocket=function(){
  const endpoint=new URL("/vertex-live",location.href);
  endpoint.protocol=location.protocol==="https:"?"wss:":"ws:";
  return new WebSocket(endpoint,vertexProtocol);
};
const googleAdvice=connectionIssue;
connectionIssue=function(code,reason,stage){
  const category=String(reason||"");
  const hints={
    AUTH:"Cloud Shell could not authorize this project. Restart the launcher and authorize gcloud.",
    ACCESS:"Check the project, Agent Platform API and your Vertex AI user permission.",
    QUOTA:"Check Vertex AI quotas and capacity in asia-south1. Retry after a short wait.",
    BILLING:"Check the Cloud Billing account linked to this project and the promotion scope.",
    CONFIG:"Vertex rejected this model or setup in asia-south1. Check model access.",
    TIME:"The private demo reached its three-minute limit. Start a new session if needed.",
    BUSY:"Another voice session is open. End it before retrying.",
    NETWORK:"Cloud Shell could not reach the regional Vertex endpoint. Retry the check."
  };
  const hint=hints[category]|| (code===1006?"Reopen Cloud Shell Web Preview on port 8080, then retry.":null);
  return hint?"Vertex "+stage+" · "+code+" · "+hint:googleAdvice(code,reason,stage).replaceAll("AI Studio","Google Cloud");
};
$("#checkLive").onclick=async()=>{
  if(pendingCheck)return;
  const control=new AbortController();
  pendingCheck=control;checking(true);
  checkStatus("Checking Vertex AI without microphone audio…");
  try{
    const result=await testSocket("",vertexModel,control.signal);
    if(pendingCheck===control)checkStatus(result.message,result.ok?"ok":"error");
  } finally {
    if(pendingCheck===control){pendingCheck=null;checking(false);}
  }
};
$("#connect").onsubmit=event=>{
  event.preventDefault();
  if(pendingCheck)return;
  $("#setup").close();
  connect("",vertexModel);
};
