const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const kes=v=>"KES "+Number(v||0).toLocaleString("en-KE");
const day=d=>new Date(d+"T00:00:00").toLocaleDateString("en-GB",{day:"numeric",month:"short",year:"numeric"});
export function hideMember(){document.getElementById("memberView")?.remove()}
const MON=["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const row=(a,b,c)=>`<div class="p-row"><span><b>${a}</b><small>${b}</small></span><b>${c}</b></div>`;
const panel=(title,rows,none)=>`<div class="panel"><h3>${title}</h3>${rows.length?rows.join(""):`<p>${none}</p>`}</div>`;
const note=a=>a.note?" · "+esc(a.note):"";
const missed=s=>s.months.slice(0,s.year<new Date().getFullYear()?12:new Date().getMonth()).map((v,i)=>({i,v:Number(v)})).filter(x=>s.expected?x.v<s.expected:x.v===0);
function statement(s){
const rows=[["Savings statement",s.name,s.chama],["Total savings",s.total],["Deductions",s.deductions],[],["Month "+s.year,"Amount"],...s.months.map((v,i)=>[MON[i],v]),[],["Date","Type","Amount","Note"],...s.history.map(a=>[a.date,"Contribution",a.amount,a.note]),...s.moves.map(a=>[a.date,a.kind,a.amount,a.note])];
const csv=rows.map(r=>r.map(v=>{let t=String(v??"");if(/^[=+\-@]/.test(t))t="'"+t;return'"'+t.replace(/"/g,'""')+'"'}).join(",")).join("\n");
const a=document.createElement("a");a.href=URL.createObjectURL(new Blob(["\ufeff"+csv],{type:"text/csv"}));a.download="savings-statement.csv";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)}
function savingsView(s){return`<div class="stat"><small>Total savings to date</small><strong>${kes(s.total)}</strong><small>Deductions: ${kes(s.deductions)}</small></div>
<p><button class="btn solid" id="statement">Download statement</button></p>
${panel("Missed or short contributions",missed(s).map(x=>row(MON[x.i]+" "+s.year,s.expected?"Expected "+kes(s.expected):"Nothing recorded",kes(x.v))),"None.")}
${panel("Monthly contributions "+s.year,s.months.map((v,i)=>row(MON[i],"",kes(v))),"")}
${panel("Deposits and withdrawals",s.moves.map(a=>row(a.kind==="deposit"?"Deposit":"Withdrawal",day(a.date)+note(a),kes(a.amount))),"None yet.")}
${panel("Contribution history",s.history.map(a=>row(day(a.date),"Contribution"+note(a),kes(a.amount))),"No dated entries yet.")}`}
export async function showMember(sb){
const{data:d,error}=await sb.rpc("member_dashboard");
if(error||!d)return false;
const{data:s}=await sb.rpc("member_savings");
if(s)d.savings=s.total;
hideMember();
document.getElementById("authView").classList.add("hidden");
document.getElementById("appView").classList.add("hidden");
const card=(label,value,note="")=>`<div class="stat"><small>${label}</small><strong>${value}</strong><small>${note}</small></div>`;
const el=document.createElement("main");el.id="memberView";
el.style.cssText="max-width:720px;margin:0 auto;padding:16px";
el.innerHTML=`<div class="page-head"><div><h2>Welcome, ${esc(d.name)}</h2><p>${esc(d.chama)}</p></div><button class="btn outline" id="memberOut">Sign out</button></div>
<p><button class="btn outline" data-tab="home">Dashboard</button> <button class="btn outline" data-tab="save">My Savings</button></p><div id="tabHome"><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin-bottom:16px">
${card("Total savings",kes(d.savings),"After deductions")}${card("Total contributions",kes(d.contributions))}${card("Outstanding loan",kes(d.loan))}
${card("Next contribution due",d.due_date?day(d.due_date):"Not set",d.due_amount?kes(d.due_amount):"")}</div>
<div class="panel"><h3>Recent account activity</h3>${d.activity.length?d.activity.map(a=>`<div class="p-row"><span><b>${esc(a.type)}</b><small>${day(a.date)}${a.note?" · "+esc(a.note):""}</small></span><b>${kes(a.amount)}</b></div>`).join(""):"<p>No activity yet.</p>"}</div></div><div id="tabSave" hidden>${s?savingsView(s):"<p>Savings are not available yet.</p>"}</div>`;
document.body.appendChild(el);
el.querySelector("#memberOut").onclick=async()=>{await sb.auth.signOut();location.reload()};
el.querySelectorAll("[data-tab]").forEach(b=>b.onclick=()=>{el.querySelector("#tabHome").hidden=b.dataset.tab!=="home";el.querySelector("#tabSave").hidden=b.dataset.tab!=="save"});
if(s)el.querySelector("#statement").onclick=()=>statement(s);
return true}
