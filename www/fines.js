/* Fines and penalties (Treasurer). */
import{excel,pdf}from"./reports.js";
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const kes=n=>"KES "+Number(n||0).toLocaleString("en-KE",{maximumFractionDigits:2});
const today=()=>new Date().toLocaleDateString("en-CA",{timeZone:"Africa/Nairobi"});
const bal=f=>f.cancelled?0:f.amount-f.paid;

export async function finesPage(sb,el,toast,members){
el.innerHTML="<p>Loading…</p>";
const{data:d,error}=await sb.rpc("tr_fines");
if(error){el.innerHTML="<p>Not available yet. Run treasurer-6.sql in Supabase.</p>";return}
el.innerHTML=`<h2>Fines & Penalties</h2><div class="panel"><h3>Record a fine</h3><form class="form-grid"><label>Member<select name="member_id" required><option value="">Select member</option>${members.map(m=>`<option value="${esc(m.id)}">${esc(m.name)}</option>`).join("")}</select></label><label>Category<input name="category" list="fineCats" required maxlength="60"><datalist id="fineCats">${[...new Set(["Late contribution","Meeting absence",...d.map(f=>f.category)])].map(c=>`<option value="${esc(c)}">`).join("")}</datalist></label><label>Amount (KES)<input name="amount" type="number" min="1" step="0.01" required></label><label>Date<input name="date" type="date" value="${today()}" max="${today()}" required></label><label>Note<input name="note" maxlength="300"></label><button class="btn solid">Save fine</button></form></div>
<div class="panel"><h3>Fines</h3><p>Outstanding: <b>${kes(d.reduce((n,f)=>n+bal(f),0))}</b></p><button class="btn outline" data-f="pdf">PDF</button> <button class="btn outline" data-f="xlsx">Excel</button>${d.map(f=>`<details data-id="${esc(f.id)}"><summary><b>${esc(f.member)}</b> · ${kes(f.amount)} · ${f.cancelled?"Cancelled":bal(f)>0?"Owes "+kes(bal(f)):"Paid"}</summary><p>${f.date} · ${esc(f.category)} ${esc(f.note)}${f.cancelled?"<br>Reason: "+esc(f.cancelled):""}</p>${bal(f)>0?`<div class="form-grid"><label>Payment (KES)<input data-amt type="number" min="1" step="0.01" value="${bal(f)}"></label><label>Method<select data-m><option>Cash</option><option>M-Pesa</option><option>Bank</option></select></label><label>Reference<input data-ref maxlength="40"></label><button class="btn solid" data-pay>Record payment</button></div>${f.paid===0?`<label>Reason to cancel<input data-why maxlength="300"></label><button class="btn outline" data-cancel>Cancel fine</button>`:""}`:""}</details>`).join("")||"<p>No fines yet.</p>"}</div>`;
const run=async(b,fn,args,done)=>{b.disabled=true;const{error}=await sb.rpc(fn,args);if(error){b.disabled=false;return toast(error.message)}toast(done);finesPage(sb,el,toast,members)};
el.querySelector("form").onsubmit=e=>{e.preventDefault();run(e.target.querySelector("button"),"tr_fine",{p:Object.fromEntries(new FormData(e.target))},"Fine saved")};
el.querySelectorAll("details").forEach(x=>{const q=s=>x.querySelector(s),pay=q("[data-pay]"),no=q("[data-cancel]");
if(pay)pay.onclick=()=>run(pay,"tr_fine_pay",{p_id:x.dataset.id,p_amount:Number(q("[data-amt]").value),p_method:q("[data-m]").value,p_ref:q("[data-ref]").value},"Payment saved");
if(no)no.onclick=()=>run(no,"tr_fine_cancel",{p_id:x.dataset.id,p_reason:q("[data-why]").value},"Fine cancelled")});
el.querySelectorAll("[data-f]").forEach(b=>b.onclick=()=>(b.dataset.f==="pdf"?pdf:excel)("Fines",[["Date","Member","Category","Fine","Paid","Balance"],...d.map(f=>[f.date,f.member,f.category,Number(f.amount),Number(f.paid),bal(f)])]))}
