/* Cashbook, bank and M-Pesa records, and reconciliation (Treasurer). */
import{excel,pdf}from"./reports.js";
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const kes=n=>"KES "+Number(n||0).toLocaleString("en-KE",{maximumFractionDigits:2});
const today=()=>new Date().toLocaleDateString("en-CA",{timeZone:"Africa/Nairobi"});
const ACCTS=["Cash","Bank","M-Pesa"],opts=(a,cur)=>a.map(v=>`<option${v===cur?" selected":""}>${v}</option>`).join("");
const sum=a=>a.reduce((n,x)=>n+Number(x.amount),0);

export async function cashPage(sb,el,toast){
el.innerHTML="<p>Loading…</p>";
const{data:d,error}=await sb.rpc("tr_cashbook");
if(error){el.innerHTML="<p>Not available yet. Run treasurer-4.sql in Supabase.</p>";return}
el.innerHTML=`<h2>Cashbook, Bank & M-Pesa</h2><div class="stats">${[...ACCTS,""].map(a=>`<div class="stat"><small>${a||"No account chosen"}</small><strong>${kes(sum(d.filter(x=>x.account===a)))}</strong></div>`).join("")}</div>
<div class="panel"><h3>Opening balance or transfer</h3><form class="form-grid"><label>From<select name="from"><option value="">Opening balance</option>${opts(ACCTS)}</select></label><label>To<select name="to">${opts(ACCTS)}</select></label><label>Amount (KES)<input name="amount" type="number" step="0.01" required></label><label>Date<input name="date" type="date" value="${today()}" max="${today()}" required></label><label>Note or reference<input name="note" maxlength="300"></label><button class="btn solid">Save</button></form></div>
<div class="panel"><h3>Cashbook</h3><label>Account<select data-a><option value="">All</option>${opts(ACCTS)}</select></label><label>From<input data-from type="date"></label><label>To<input data-to type="date"></label><label><input data-un type="checkbox"> Unmatched only</label><p data-sum></p><button class="btn outline" data-f="pdf">PDF</button> <button class="btn outline" data-f="xlsx">Excel</button><div data-list></div></div>`;
const q=s=>el.querySelector(s);let rows=[];
const draw=()=>{const a=q("[data-a]").value,f=q("[data-from]").value,t=q("[data-to]").value;
const mine=d.filter(x=>!a||x.account===a);let bal=sum(mine.filter(x=>f&&x.date<f));
const open=bal;const range=mine.filter(x=>(!f||x.date>=f)&&(!t||x.date<=t)).map(x=>({...x,bal:bal+=Number(x.amount)}));
rows=range.filter(x=>!q("[data-un]").checked||!x.matched);
q("[data-sum]").textContent=`Opening ${kes(open)} · In ${kes(sum(range.filter(x=>x.amount>0)))} · Out ${kes(-sum(range.filter(x=>x.amount<0)))} · Closing ${kes(bal)}`;
q("[data-list]").innerHTML=[...rows].reverse().slice(0,150).map(x=>`<div class="p-row" data-key="${esc(x.key)}"><span><b>${esc(x.what)} · ${kes(x.amount)}</b><small>${x.date} · ${esc(x.ref)} ${esc(x.code)} · Balance ${kes(x.bal)}</small></span><span><select${x.fixed?" disabled":""}><option value="">Account?</option>${opts(ACCTS,x.account)}</select> <label><input type="checkbox"${x.matched?" checked":""}> Matched</label></span></div>`).join("")||"<p>No entries.</p>"};
el.querySelectorAll("[data-a],[data-from],[data-to],[data-un]").forEach(x=>x.onchange=draw);
q("[data-list]").onchange=async e=>{const r=e.target.closest("[data-key]"),x=d.find(v=>v.key===r.dataset.key),acct=r.querySelector("select").value,m=r.querySelector("input").checked;
const{error}=await sb.rpc("tr_cash_mark",{p_ref:x.key,p_account:x.fixed?"":acct,p_matched:m});
if(error){toast(error.message);return draw()}cashPage(sb,el,toast)};
q("form").onsubmit=async e=>{e.preventDefault();const b=e.target.querySelector("button");b.disabled=true;
const{error}=await sb.rpc("tr_cash_add",{p:Object.fromEntries(new FormData(e.target))});
if(error){b.disabled=false;return toast(error.message)}toast("Saved");cashPage(sb,el,toast)};
el.querySelectorAll("[data-f]").forEach(b=>b.onclick=()=>(b.dataset.f==="pdf"?pdf:excel)("Cashbook",[["Date","Reference","Details","Account","Amount","Balance","Matched"],...rows.map(x=>[x.date,x.ref,x.what,x.account,Number(x.amount),x.bal,x.matched?"Yes":"No"])]));
draw()}
