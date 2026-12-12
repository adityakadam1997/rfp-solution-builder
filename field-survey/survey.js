"use strict";
const $ = selector => document.querySelector(selector);
const racks = {
  A12: {clause:"4.2", title:"10G network ports", unit:"free 10G ports", required:4, max:48, owner:"Network Operations"},
  R12: {clause:"5.1", title:"Power redundancy", unit:"independent power feeds", required:2, max:2, owner:"Facilities"}
};
const storageKey = "rfp-survey-v1";
let selected = "A12";
let draft = null;
const readLog = () => JSON.parse(localStorage.getItem(storageKey) || "[]");
const latest = rack => readLog().find(row => row.rack === rack);
const source = rack => {
  const rule = racks[rack];
  return {rack, ...rule, text:"Rack " + rack + " requires at least " + rule.required + " " + rule.unit + "."};
};

function refreshLog() {
  const rows = readLog();
  const done = new Set(rows.map(row => row.rack)).size;
  $("#progress").textContent = done + " of 2 checked";
  $("progress").value = done;
  $("tbody").replaceChildren();
  for (const row of rows) {
    const tr = $("tbody").insertRow();
    const values = [row.rack, "§ " + row.clause, row.count + " / " + row.required,
      row.gap ? row.gap + " short" : "Meets clause", row.order || "—", row.owner || "—"];
    for (const value of values) tr.insertCell().textContent = value;
    tr.cells[3].className = row.gap ? "issue" : "ok";
  }
  $(".empty").hidden = rows.length > 0;
  $("#export").disabled = !rows.length;
}

function render(mode, count) {
  const rule = source(selected);
  const gap = Math.max(0,rule.required - count);
  const valid = Number.isInteger(count) && count >= 0 && count <= rule.max;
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
  if (!Object.hasOwn(racks,rack)) throw Error("Choose A12 or R12.");
  selected = rack;
  draft = null;
  const row = latest(rack);
  $("#count").value = "";
  if (!row || fresh) return render("form");
  render("receipt",row.count);
  $("#result").textContent = row.gap
    ? "Saved " + row.order + " for " + row.owner + ". Shortfall of " + row.gap + "."
    : "Saved. This count meets the requirement. No work order needed.";
}

function propose(rack,count,channel="Manual") {
  if (!Object.hasOwn(racks,rack)) throw Error("Unknown rack.");
  const rule = source(rack);
  if (!Number.isInteger(count) || count<0 || count>rule.max) throw Error("Provide a whole count from 0 to " + rule.max + ".");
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

async function confirmSurvey() {
  const proposal = draft;
  if (!proposal) throw Error("Review a count first.");
  return navigator.locks.request(storageKey, () => {
    if (draft !== proposal) throw Error("Please review again.");
    const rows = readLog();
    const prior = latest(proposal.rack);
    if (prior?.id !== proposal.previous) throw Error("Survey changed in another tab. Select the rack again.");
    let row = prior;
    if (prior?.count !== proposal.count) {
      const id = crypto.randomUUID();
      const order = proposal.gap ? prior?.order || "WO-" + id.slice(0,6).toUpperCase() : "";
      row = {...proposal,id,order,at:new Date().toISOString()};
      rows.unshift(row);
      localStorage.setItem(storageKey,JSON.stringify(rows));
    }
    selectRack(row.rack);
    refreshLog();
    return {saved:true, rack:row.rack, count:row.count, gap:row.gap, order:row.order, owner:row.owner};
  });
}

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
$("#export").onclick = () => {
  const columns = ["at","rack","clause","required","count","gap","order","owner","channel"];
  const lines = readLog().map(row => columns.map(key => row[key]).join(","));
  const file = new Blob([[columns.join(","),...lines].join("\r\n")],{type:"text/csv"});
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = "DC-27-survey.csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href),1000);
};
window.addEventListener("storage", event => {
  if (event.key === storageKey) {
    refreshLog();
    if (!draft) selectRack(selected);
  }
});
try {
  refreshLog();
  selectRack("A12");
} catch {
  $("#error").textContent = "Allow site storage to use the survey.";
}
