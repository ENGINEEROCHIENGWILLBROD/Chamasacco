/* Savings targets and repayment reminders. */
import{arrears}from"./loans.js";
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const kes=n=>"KES "+Number(n||0).toLocaleString("en-KE",{maximumFractionDigits:2});
const progress=x=>x.target?`Saved ${kes(x.savings)} of ${kes(x.target)} (${Math.min(100,Math.floor(x.savings/x.target*100))}%) by ${x.by}`:`Saved ${kes(x.savings)} · No target set`;

export async function targetsPage(sb,el,toast){
el.innerHTML="<p>Loading…</p>";
const[a,b]=await Promise.all([sb.rpc("tr_targets"),sb.rpc("tr_loans")]);
if(a.error||b.error){el.innerHTML=`<p>Could not load: ${esc((a.error||b.error).message)}</p>`;return}
const late=b.data.loans.map(l=>({l,due:arrears(l)})).filter(x=>x.due>0);
el.innerHTML=`<h2>Targets & Reminders</h2><div class="panel"><h3>Loan arrears</h3>${late.map(({l,due})=>{const m=a.data.find(v=>v.id===l.member_id),msg=`Reminder: ${kes(due)} of your loan repayment is overdue. Please pay or contact the Treasurer.`;
return`<div class="p-row"><span><b>${esc(l.member)}</b><small>Overdue ${kes(due)}</small></span><span><button class="btn solid" data-remind="${esc(l.member_id)}" data-msg="${esc(msg)}">Send reminder</button>${m?.phone?` <a class="btn outline" href="sms:${esc(m.phone)}?body=${encodeURIComponent(msg)}">SMS</a>`:""}</span></div>`}).join("")||"<p>No overdue loans.</p>"}</div>
<div class="panel"><h3>Savings targets</h3>${a.data.map(m=>`<details data-id="${esc(m.id)}"><summary><b>${esc(m.name)}</b> · ${progress(m)}</summary><div class="form-grid"><label>Target (KES)<input data-amt type="number" min="1" value="${m.target||""}"></label><label>Reach by<input data-by type="date" value="${m.by||""}"></label><button class="btn solid" data-save>Save target</button></div></details>`).join("")}</div>`;
el.querySelectorAll("[data-remind]").forEach(x=>x.onclick=async()=>{x.disabled=true;const{error}=await sb.rpc("tr_remind",{p_member:x.dataset.remind,p_message:x.dataset.msg});toast(error?error.message:"Reminder sent to the member's portal")});
el.querySelectorAll("[data-save]").forEach(x=>x.onclick=async()=>{const r=x.closest("[data-id]"),amt=Number(r.querySelector("[data-amt]").value),by=r.querySelector("[data-by]").value;if(!amt||!by)return toast("Enter the amount and date");
x.disabled=true;const{error}=await sb.rpc("tr_set_target",{p_member:r.dataset.id,p_amount:amt,p_date:by});if(error){x.disabled=false;return toast(error.message)}toast("Target saved");targetsPage(sb,el,toast)})}

export async function goalsPanel(sb,el){const box=document.createElement("div");el.prepend(box);
const{data:d,error}=await sb.rpc("member_goals");if(error||!d)return;
box.innerHTML=(d.reminders.length?`<div class="panel"><h3>Reminders</h3>${d.reminders.slice(0,3).map(r=>`<p>${r.date}: ${esc(r.message)}</p>`).join("")}</div>`:"")+(d.target?`<div class="panel"><h3>Savings target</h3><p>${progress(d)}</p></div>`:"")}
