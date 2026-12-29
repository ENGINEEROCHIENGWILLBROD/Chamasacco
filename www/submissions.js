/* Member payment submissions (Treasurer) and withdrawal requests (member). */
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const kes=n=>"KES "+Number(n||0).toLocaleString("en-KE",{maximumFractionDigits:2});

async function messagesPanel(sb,el,toast){const box=document.createElement("div");el.appendChild(box);
const{data,error}=await sb.rpc("tr_messages");if(error||!box.isConnected)return;
box.innerHTML=`<div class="panel"><h3>Messages from members</h3>${data.map(r=>`<form class="form-grid" data-msg="${esc(r.id)}"><p><b>${esc(r.member)}</b><br>${esc(r.message)}</p><label>Reply<textarea name="reply" maxlength="1000" required></textarea></label><button class="btn solid">Reply and close</button></form>`).join("")||"<p>No open messages.</p>"}</div>`;
box.querySelectorAll("form").forEach(f=>f.onsubmit=async e=>{e.preventDefault();const b=f.querySelector("button");b.disabled=true;
const{error}=await sb.rpc("tr_reply",{p_id:f.dataset.msg,p_reply:new FormData(f).get("reply")});
if(error){b.disabled=false;return toast(error.message)}toast("Reply sent");box.remove();messagesPanel(sb,el,toast)})}

export async function submissionsPage(sb,el,toast){
el.innerHTML="<p>Loading…</p>";
const[a,b]=await Promise.all([sb.rpc("tr_payments"),sb.rpc("tr_loans")]);
if(a.error||b.error){el.innerHTML=`<p>Could not load: ${esc((a.error||b.error).message)}</p>`;return}
const{data:mine}=await sb.rpc("my_member_id");if(mine)a.data=a.data.filter(p=>p.member_id!==mine);
const running=b.data.loans.filter(l=>l.status==="disbursed");
el.innerHTML=`<h2>Member Payments</h2><div class="panel">${a.data.map(p=>`<div data-id="${esc(p.id)}"><p><b>${esc(p.member)}</b> · ${p.purpose==="issue"?"Problem reported":kes(p.amount)+" · "+p.purpose+" · "+esc(p.code)+" · "+p.paid_on}${p.issue?"<br>"+esc(p.issue):""}</p><div class="form-grid">${p.purpose==="contribution"?`<label>Category<select data-c><option>Monthly</option><option>Special</option><option>Development</option><option>Welfare</option><option>Registration fee</option></select></label>`:""}${p.purpose==="repayment"?`<label>Loan<select data-l><option value="">Select loan</option>${running.filter(l=>l.member_id===p.member_id).map(l=>`<option value="${esc(l.id)}">${kes(l.principal)} · balance ${kes(l.total-l.paid)}</option>`).join("")}</select></label>`:""}<label>Reason (to reject)<input data-why maxlength="300"></label><button class="btn solid" data-ok="1">${p.purpose==="issue"?"Resolved":"Confirm"}</button><button class="btn outline" data-ok="">Reject</button></div></div>`).join("")||"<p>Nothing waiting.</p>"}</div>`;
messagesPanel(sb,el,toast);
el.querySelectorAll("[data-ok]").forEach(btn=>btn.onclick=async()=>{const r=btn.closest("[data-id]"),v=s=>r.querySelector(s)?.value;btn.disabled=true;
const{error}=await sb.rpc("tr_decide_payment",{p_id:r.dataset.id,p_ok:!!btn.dataset.ok,p_reason:v("[data-why]")||"",p_category:v("[data-c]")||null,p_loan:v("[data-l]")||null});
if(error){btn.disabled=false;return toast(error.message)}toast("Saved");submissionsPage(sb,el,toast)})}

const STATE={requested:"With the Treasurer",pending:"With the Chairman",approved:"Approved, not yet paid",rejected:"Rejected",paid:"Paid"};
export async function withdrawPanel(sb,el){const box=document.createElement("div");el.appendChild(box);
const{data,error}=await sb.rpc("member_withdrawals");if(error)return;
box.innerHTML=`<div class="panel"><h3>Request a withdrawal</h3><form class="form-grid"><label>Amount (KES)<input name="amount" type="number" min="1" step="0.01" required></label><label>Reason<input name="note" maxlength="300"></label><button class="btn solid">Send request</button></form><p role="status"></p>${data.map(r=>`<div class="p-row"><span><b>${kes(r.amount)}</b><small>${r.created_at.slice(0,10)}${r.remark?" · "+esc(r.remark):""}</small></span><b>${STATE[r.status]}</b></div>`).join("")}</div>`;
box.querySelector("form").onsubmit=async e=>{e.preventDefault();const b=e.target.querySelector("button"),v=new FormData(e.target);b.disabled=true;
const{error}=await sb.rpc("member_withdraw",{p_amount:Number(v.get("amount")),p_note:v.get("note")});
if(error){b.disabled=false;box.querySelector("[role=status]").textContent=error.message;return}box.remove();withdrawPanel(sb,el)}}
