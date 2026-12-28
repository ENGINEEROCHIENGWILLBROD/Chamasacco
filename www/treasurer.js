/* Treasurer portal, stage 1. All money data comes through database functions that check the role. */
import{excel,pdf}from"./reports.js";
import{settingsPanel,loansPage}from"./loans.js";
import{auditPanel}from"./events.js";
import{moneyPage}from"./money.js";
import{cashPage}from"./cashbook.js";
import{finesPage}from"./fines.js";
import{reportsPage}from"./finreports.js";
import{receiptsPage}from"./receipts.js";
import{submissionsPage}from"./submissions.js";
import{targetsPage}from"./targets.js";
import{adjustPage,profilePanel}from"./adjust.js";
const PAGES=[["dashboard","Dashboard"],["contributions","Contributions"],["submissions","Payments & Messages"],["loans","Loans & Repayments"],["withdrawal","Withdrawals"],["expense","Expenses"],["targets","Targets & Reminders"],["fines","Fines & Penalties"],["dividend","Dividends"],["cash","Cashbook & Bank"],["receipts","Receipts"],["reports","Financial Reports"],["adjust","Corrections"],["audit","Audit & History"],["settings","Settings"]];
const CATS=["Monthly","Special","Development","Welfare","Registration fee"],METHODS=["Cash","M-Pesa","Bank"];
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const kes=n=>"KES "+Number(n||0).toLocaleString("en-KE",{maximumFractionDigits:2});
const today=()=>new Date().toLocaleDateString("en-CA",{timeZone:"Africa/Nairobi"});
const opts=a=>a.map(v=>`<option>${v}</option>`).join("");
let page="dashboard",logged=false;

export function treasurerOn(ctx){
document.querySelectorAll("[data-sec]").forEach(x=>x.remove());page="dashboard";
const nav=document.getElementById("mainNav");document.getElementById("appView").classList.add("secretary");
const style=document.createElement("style");style.dataset.sec=1;
style.textContent=`.secretary .sidebar{background:#101233}.secretary #mainNav [data-page]{display:none!important}.secretary [data-sec].nav-item{color:#fff}.secretary [data-sec].nav-item.active{background:#e0ac10;color:#101233}.secretary .stat{background:#fff;color:#101233;border-top:4px solid #e0ac10}.secretary .panel h3{color:#101233;border-bottom:2px solid #c4142d;padding-bottom:6px}`;
document.head.append(style);
for(const[key,label]of PAGES){const b=document.createElement("button");b.type="button";b.className="nav-item"+(key===page?" active":"");b.dataset.sec=key;b.textContent=label;
b.onclick=()=>{page=key;document.querySelectorAll("[data-sec].nav-item").forEach(x=>x.classList.toggle("active",x===b));document.getElementById("sidebar").classList.remove("open");ctx.render()};nav.append(b)}}

const row=(e)=>`<span><b>${esc(e.member)} · ${kes(e.amount)}</b><small>${esc(e.date)} · ${esc(e.category)} · ${esc(e.ref)}${e.method?" · "+esc(e.method):""}${e.pay_ref?" "+esc(e.pay_ref):""}${e.reversed?" · REVERSED":""}${e.note?" · "+esc(e.note):""}</small></span>`;

export async function treasurerRender(ctx){const{sb,toast,name}=ctx,el=document.createElement("div");
el.addEventListener("click",e=>{if(e.target.closest("[data-signout]"))document.getElementById("logoutBtn").click()});
document.getElementById(ctx.hostId).replaceChildren(el);
if(page==="reports")return reportsPage(ctx.sb,el,ctx.toast);
if(page==="receipts")return receiptsPage(ctx.sb,el,ctx.toast);
if(page==="submissions")return submissionsPage(ctx.sb,el,ctx.toast);
if(page==="targets")return targetsPage(ctx.sb,el,ctx.toast);
if(!logged){logged=true;ctx.sb.rpc("my_logins",{p_device:navigator.userAgent}).then(()=>{})}
if(page==="adjust"){const r=await ctx.sb.rpc("tr_data");return adjustPage(ctx.sb,el,ctx.toast,r.data?.members||[])}
if(page==="audit"){return auditPanel(sb,el)}
if(page==="settings"){el.innerHTML=`<h2>Settings</h2><div class="panel"><h3>Change password</h3><p>Signed in: ${esc(ctx.email)}</p><form><label>Current password<input name="old" type="password" autocomplete="current-password" required></label><label>New password<input name="pass" type="password" minlength="8" autocomplete="new-password" required></label><label>Confirm new password<input name="again" type="password" minlength="8" autocomplete="new-password" required></label><button class="btn solid">Change password</button></form></div>`;ctx.wirePassword(el.querySelector("form"));await profilePanel(sb,el,toast);return settingsPanel(sb,el,toast)}
el.innerHTML="<p>Loading…</p>";
const{data:d,error}=await sb.rpc("tr_data");
if(error){el.innerHTML=`<p>Could not load: ${esc(error.message)}</p>`;return}
const total=(f,a)=>a.reduce((n,x)=>n+Number(x[f]||0),0),active=d.members.filter(m=>m.status!=="left");
const missing=d.expected?active.filter(m=>Number(m.this_month)<Number(d.expected)):[];
if(page==="loans")return loansPage(sb,el,toast,d.members,ctx.render);
if(["withdrawal","expense","dividend"].includes(page))return moneyPage(sb,el,toast,page,d.members,ctx.render);
if(page==="fines")return finesPage(sb,el,toast,d.members);
if(page==="cash")return cashPage(sb,el,toast);
if(page==="dashboard"){const{data:book}=await sb.rpc("tr_cashbook");const{data:x}=await sb.rpc("tr_money");if(x)d.members.forEach(m=>m.savings=x.savings[m.id]);
const reqs=x?.requests||[],spent=total("amount",reqs.filter(r=>r.kind==="expense"&&r.status==="paid"));const stat=(l,v)=>`<div class="stat"><small>${l}</small><strong>${v}</strong></div>`;
const{data:au}=await sb.auth.getUser(),waiting=(await sb.rpc("tr_payments")).data?.length||0,asked=reqs.filter(r=>r.status==="requested").length;
el.innerHTML=`<div class="welcome-row"><h2>Welcome, ${esc(au?.user?.user_metadata?.display_name||name)}</h2><button type="button" class="btn outline" data-signout>Sign out</button></div>${au?.user?.user_metadata?.alerts!==false&&waiting+asked?`<div class="panel"><b>Waiting for you:</b> ${waiting} member payments, ${asked} withdrawal requests</div>`:""}<div class="stats">${stat("Total member savings",kes(total("savings",d.members)))}${stat("Loans issued",kes(d.loans_issued))}${stat("Outstanding loans",kes(total("loan",d.members)))}${stat("Behind this month",d.expected?missing.length:"-")}${stat("Expenses paid",kes(spent))}${stat("Cash balance",book?kes(total("amount",book)):"-")}${stat("Waiting for approval",reqs.filter(r=>r.status==="pending").length)}${stat("Approved, to pay",reqs.filter(r=>r.status==="approved").length)}</div><div class="panel"><h3>Contribution deadline</h3><p>${d.due_day?`Day ${d.due_day} of each month · ${kes(d.expected)}`:"Not set by the Chairman yet."}</p></div><div class="panel"><h3>Recent entries</h3>${d.entries.slice(0,8).map(e=>`<div class="p-row">${row(e)}</div>`).join("")||"<p>Nothing yet.</p>"}</div>`;return}
el.innerHTML=`<h2>Contributions</h2><div class="panel"><h3>Record a payment</h3><form class="form-grid" data-add><label>Member<select name="member_id" required><option value="">Select member</option>${active.map(m=>`<option value="${esc(m.id)}">${m.no?m.no+". ":""}${esc(m.name)}</option>`).join("")}</select></label><label>Category<select name="category">${opts(CATS)}</select></label><label>Amount (KES)<input name="amount" type="number" min="1" step="0.01" required></label><label>Date paid<input name="date" type="date" max="${today()}" value="${today()}" required></label><label>Method<select name="method">${opts(METHODS)}</select></label><label>M-Pesa / bank reference<input name="pay_ref" maxlength="40"></label><label>Note<input name="note" maxlength="300"></label><button class="btn solid">Save</button></form></div>
<div class="panel"><h3>Behind this month (${missing.length})</h3><details><summary>Show members</summary>${missing.map(m=>`<p>${esc(m.name)}: paid ${kes(m.this_month)} of ${kes(d.expected)}</p>`).join("")||"<p>None, or no monthly amount is set.</p>"}</details></div>
<div class="panel"><h3>History</h3><label>Search<input data-q type="search" placeholder="Member or reference"></label><label>Category<select data-c><option value="">All</option>${opts(CATS)}</select></label><label>From<input data-from type="date"></label><label>To<input data-to type="date"></label><p data-sum></p><label>Reason (needed to reverse an entry)<input data-why maxlength="200"></label><button class="btn outline" data-pdf>PDF</button> <button class="btn outline" data-xlsx>Excel</button><div data-list></div></div>`;
const q=s=>el.querySelector(s);let shown=[];
const draw=()=>{const t=q("[data-q]").value.toLowerCase(),c=q("[data-c]").value,a=q("[data-from]").value,b=q("[data-to]").value;
shown=d.entries.filter(e=>(!t||`${e.member} ${e.ref} ${e.pay_ref}`.toLowerCase().includes(t))&&(!c||e.category===c)&&(!a||e.date>=a)&&(!b||e.date<=b));
q("[data-sum]").textContent=`${shown.length} entries · ${kes(total("amount",shown))}`;
q("[data-list]").innerHTML=shown.slice(0,100).map(e=>`<div class="p-row">${row(e)}${!e.reversed&&!e.reverses?`<button class="btn outline" data-rev="${esc(e.id)}">Reverse</button>`:""}</div>`).join("")||"<p>No entries.</p>"};
const report=()=>[["Date","Member","Category","Amount","Method","Reference","Receipt"],...shown.map(e=>[e.date,e.member,e.category,Number(e.amount),e.method,e.pay_ref,e.ref])];
el.querySelectorAll("[data-q],[data-c],[data-from],[data-to]").forEach(x=>x.oninput=draw);
q("[data-pdf]").onclick=()=>pdf("Contributions",report());q("[data-xlsx]").onclick=()=>excel("Contributions",report());
q("[data-list]").onclick=async e=>{const b=e.target.closest("[data-rev]");if(!b)return;const why=q("[data-why]").value.trim();if(why.length<3){q("[data-why]").focus();return toast("Type the reason first")}b.disabled=true;
const{error}=await sb.rpc("tr_adjust",{p:{type:"reversal",target:b.dataset.rev,reason:why}});if(error){b.disabled=false;return toast(error.message)}toast("Sent to the Chairman. Finish it under Corrections once approved.");ctx.render()};
q("[data-add]").onsubmit=async e=>{e.preventDefault();const btn=e.target.querySelector("button");btn.disabled=true;
const{data:ref,error}=await sb.rpc("tr_record",{p:Object.fromEntries(new FormData(e.target))});
if(error){btn.disabled=false;return toast("Save failed: "+error.message)}toast("Saved. Receipt "+ref);ctx.render()};
draw()}
