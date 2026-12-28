/* Loan rules, loans and repayments (Treasurer), and loan approval (Chairman). */
import{moneyApprovals}from"./money.js";
import{adjustApprovals}from"./adjust.js";
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const kes=n=>"KES "+Number(n||0).toLocaleString("en-KE",{maximumFractionDigits:2});
const today=()=>new Date().toLocaleDateString("en-CA",{timeZone:"Africa/Nairobi"});
const terms=l=>`${l.rate}% per ${l.period}, ${l.method==="flat"?"flat":"reducing balance"}`;
const due=(start,n)=>{const[y,m,d]=start.split("-").map(Number),last=new Date(y,m+n,0).getDate();return new Date(y,m-1+n,Math.min(d,last)).toLocaleDateString("en-CA")};
export function arrears(l){if(l.status!=="disbursed")return 0;let n=0;while(n<l.months&&due(l.disbursed_on,n+1)<today())n++;
return Math.max(0,Math.min(Number(l.total),n===l.months?Number(l.total):n*l.installment)-l.paid)}

export async function settingsPanel(sb,el,toast){const box=document.createElement("div");el.appendChild(box);
const{data,error}=await sb.rpc("tr_loans");
if(error){box.innerHTML=`<div class="panel"><p>Loan rules are not available yet.</p></div>`;return}
const s=data.settings||{},o=(v,cur,l)=>`<option value="${v}"${v===cur?" selected":""}>${l}</option>`;
box.innerHTML=`<div class="panel"><h3>Loan rules for this group</h3><form class="form-grid"><label>Interest rate (%)<input name="rate" type="number" min="0" max="100" step="0.01" required value="${esc(s.rate)}"></label><label>Charged per<select name="period">${o("month",s.period,"Month")}${o("year",s.period,"Year")}</select></label><label>Method<select name="method">${o("flat",s.method,"Flat")}${o("reducing",s.method,"Reducing balance")}</select></label><label>Guarantors needed<input name="guarantors" type="number" min="0" max="10" required value="${esc(s.guarantors)}"></label><button class="btn solid">Save and apply</button></form><p><small>Applies to new loans. Existing loans keep their terms.</small></p></div>`;
box.querySelector("form").onsubmit=async e=>{e.preventDefault();const{error}=await sb.rpc("tr_save_settings",{p:Object.fromEntries(new FormData(e.target))});toast(error?"Save failed: "+error.message:"Loan rules are now live")}}

export async function loansPage(sb,el,toast,members,reload){
el.innerHTML="<p>Loading…</p>";
const{data:d,error}=await sb.rpc("tr_loans");
if(error){el.innerHTML="<p>Loans are not available yet.</p>";return}
const s=d.settings;if(!s){el.innerHTML=`<h2>Loans</h2><div class="panel"><p>Set the interest rate and guarantors in <b>Settings</b> first.</p></div>`;return}
const active=members.filter(m=>m.status!=="left"),name=Object.fromEntries(members.map(m=>[m.id,m.name]));
const who=`<option value="">Select member</option>${active.map(m=>`<option value="${esc(m.id)}">${esc(m.name)}</option>`).join("")}`;
el.innerHTML=`<h2>Loans & Repayments</h2><div class="panel"><h3>New loan</h3><p>${terms(s)} · ${s.guarantors} guarantors</p><form class="form-grid" data-new>${d.applications.length?`<label>Approved application<select name="application_id"><option value="">None</option>${d.applications.map(a=>`<option value="${esc(a.id)}">${esc(name[a.member_id])} · ${kes(a.approved_amount)}</option>`).join("")}</select></label>`:""}<label>Member<select name="member_id" required>${who}</select></label><label>Amount (KES)<input name="amount" type="number" min="1" step="0.01" required></label><label>Months to repay<input name="months" type="number" min="1" max="36" required></label>${Array.from({length:s.guarantors},(_,i)=>`<label>Guarantor ${i+1}<select data-g required>${who}</select></label>`).join("")}<button class="btn solid">Save loan</button></form></div>
<div class="panel"><h3>Loans</h3><p>Outstanding: <b>${kes(d.loans.filter(l=>l.status==="disbursed").reduce((n,l)=>n+l.total-l.paid,0))}</b> · In arrears: <b>${kes(d.loans.reduce((n,l)=>n+arrears(l),0))}</b></p>${d.loans.map(l=>`<details><summary><b>${esc(l.member)}</b> · ${kes(l.principal)} · ${{pending:"Waiting for Chairman",approved:"Approved",rejected:"Rejected",disbursed:"Running",cleared:"Cleared"}[l.status]}${arrears(l)>0?" · OVERDUE":""}</summary><p>${terms(l)}<br>Total to repay ${kes(l.total)} · ${l.months} payments of ${kes(l.installment)}<br>Paid ${kes(l.paid)} · Balance ${kes(l.total-l.paid)}${l.disbursed_on?`<br>Paid out ${l.disbursed_on} · First due ${due(l.disbursed_on,1)} · Last due ${due(l.disbursed_on,l.months)}`:""}<br>Guarantors: ${l.guarantors.map(g=>esc(name[g])).join(", ")||"None"}</p>${l.status==="approved"?`<input data-ref placeholder="Payment reference"> <button class="btn solid" data-pay="${esc(l.id)}">Mark as paid out</button>`:""}${l.status==="disbursed"?`<form class="form-grid" data-repay="${esc(l.id)}"><label>Repayment (KES)<input name="amount" type="number" min="1" step="0.01" required></label><label>Date<input name="date" type="date" max="${today()}" value="${today()}" required></label><label>Method<select name="method"><option>Cash</option><option>M-Pesa</option><option>Bank</option></select></label><label>Reference<input name="pay_ref" maxlength="40"></label><button class="btn solid">Record repayment</button></form>`:""}${d.payments.filter(x=>x.loan_id===l.id).map(x=>`<div class="p-row"><span><b>${kes(x.amount)}</b><small>${x.date} · ${x.ref} ${esc(x.method)}${x.reversed?" · REVERSED":""}</small></span>${!x.reversed&&!x.reverses?`<button class="btn outline" data-undo="${esc(x.id)}">Reverse</button>`:""}</div>`).join("")}</details>`).join("")||"<p>No loans yet.</p>"}</div>`;
const run=async(btn,fn,args,done)=>{btn.disabled=true;const{error}=await sb.rpc(fn,args);if(error){btn.disabled=false;return toast(error.message)}toast(done);reload()};
const form=el.querySelector("[data-new]");
if(form.application_id)form.application_id.onchange=()=>{const a=d.applications.find(x=>x.id===form.application_id.value);if(a){form.member_id.value=a.member_id;form.amount.value=a.approved_amount;form.months.value=a.months}};
el.querySelectorAll("form").forEach(f=>f.onsubmit=e=>{e.preventDefault();const p=Object.fromEntries(new FormData(f)),btn=f.querySelector("button");
if(f.dataset.repay)return run(btn,"tr_repay",{p:{...p,loan_id:f.dataset.repay}},"Repayment saved");
p.guarantors=[...f.querySelectorAll("[data-g]")].map(x=>x.value);run(btn,"tr_new_loan",{p},"Loan saved")});
el.querySelectorAll("[data-pay]").forEach(b=>b.onclick=()=>run(b,"tr_disburse",{p_id:b.dataset.pay,p_ref:b.parentElement.querySelector("[data-ref]").value},"Loan paid out"));
el.querySelectorAll("[data-undo]").forEach(b=>b.onclick=()=>{if(b.dataset.sure)return run(b,"tr_reverse_repayment",{p_id:b.dataset.undo},"Payment reversed");b.dataset.sure=1;b.textContent="Tap again to reverse"})}

export async function loanApprovals(sb,el,toast){moneyApprovals(sb,el,toast);adjustApprovals(sb,el,toast);const box=document.createElement("div");el.appendChild(box);
const{data,error}=await sb.rpc("chair_pending_loans");if(error||!data.length)return;
box.innerHTML=`<div class="panel"><h3>Treasurer loans to approve</h3>${data.map(l=>`<div class="p-row"><span><b>${esc(l.member)} · ${kes(l.principal)}</b><small>${l.months} months · ${terms(l)} · total ${kes(l.total)}</small></span><span><button class="btn solid" data-id="${esc(l.id)}" data-ok="1">Approve</button> <button class="btn outline" data-id="${esc(l.id)}">Reject</button></span></div>`).join("")}</div>`;
box.onclick=async e=>{const b=e.target.closest("[data-id]");if(!b)return;b.disabled=true;const{error}=await sb.rpc("chair_loan",{p_id:b.dataset.id,p_approve:!!b.dataset.ok});
if(error){b.disabled=false;return toast(error.message)}toast(b.dataset.ok?"Loan approved":"Loan rejected");box.remove();loanApprovals(sb,el,toast)}}
