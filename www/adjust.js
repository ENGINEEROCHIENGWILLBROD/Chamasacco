/* Corrections and reversals that need the Chairman's approval. */
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const what=a=>a.type==="reversal"?"Reverse entry":`${{month:`Month ${a.mo}/${a.yr}`,depositDed:"Deposit deduction",interestDed:"Interest deduction",loan:"Loan balance"}[a.field]} to KES ${a.value}`;
const line=a=>`<span><b>${esc(a.title)}</b><small>${esc(what(a))} · ${esc(a.reason)} · ${a.status}</small></span>`;

export async function adjustPage(sb,el,toast,members){
const{data,error}=await sb.rpc("adjustment_list");
if(error){el.innerHTML="<p>Not available yet. Run treasurer-11.sql in Supabase.</p>";return}
el.innerHTML=`<h2>Corrections</h2><div class="panel"><h3>Correct a member figure</h3><form class="form-grid"><label>Member<select name="target" required><option value="">Select member</option>${members.map(m=>`<option value="${esc(m.id)}">${esc(m.name)}</option>`).join("")}</select></label><label>Figure<select name="field"><option value="month">Monthly contribution</option><option value="depositDed">Deposit deduction</option><option value="interestDed">Interest deduction</option><option value="loan">Loan balance</option></select></label><label>Year (monthly only)<input name="yr" type="number" value="${new Date().getFullYear()}"></label><label>Month 1-12 (monthly only)<input name="mo" type="number" min="1" max="12" value="${new Date().getMonth()+1}"></label><label>Correct amount<input name="value" type="number" min="0" step="0.01" required></label><label>Reason<input name="reason" required maxlength="200"></label><button class="btn solid">Send to Chairman</button></form></div><div class="panel"><h3>Requests</h3>${data.map(a=>`<div class="p-row">${line(a)}${a.status==="approved"?`<button class="btn solid" data-apply="${esc(a.id)}">Reverse now</button>`:""}</div>`).join("")||"<p>None.</p>"}</div>`;
const run=async(b,fn,args)=>{b.disabled=true;const{error}=await sb.rpc(fn,args);if(error){b.disabled=false;return toast(error.message)}toast("Saved");adjustPage(sb,el,toast,members)};
el.querySelector("form").onsubmit=e=>{e.preventDefault();run(e.target.querySelector("button"),"tr_adjust",{p:{...Object.fromEntries(new FormData(e.target)),type:"correction"}})};
el.querySelectorAll("[data-apply]").forEach(b=>b.onclick=()=>run(b,"tr_apply_reversal",{p_id:b.dataset.apply}))}

export async function adjustApprovals(sb,el,toast){const box=document.createElement("div");el.appendChild(box);
const{data,error}=await sb.rpc("adjustment_list");if(error)return;const list=data.filter(a=>a.status==="pending");if(!list.length)return;
box.innerHTML=`<div class="panel"><h3>Corrections to approve</h3>${list.map(a=>`<div class="p-row">${line(a)}<span><button class="btn solid" data-id="${esc(a.id)}" data-ok="1">Approve</button> <button class="btn outline" data-id="${esc(a.id)}">Reject</button></span></div>`).join("")}</div>`;
box.onclick=async e=>{const b=e.target.closest("[data-id]");if(!b)return;b.disabled=true;const{error}=await sb.rpc("chair_adjust",{p_id:b.dataset.id,p_ok:!!b.dataset.ok});
if(error){b.disabled=false;return toast(error.message)}toast("Saved");box.remove();adjustApprovals(sb,el,toast)}}

export async function profilePanel(sb,el,toast){const box=document.createElement("div");el.appendChild(box);
const[{data:{user}},log]=await Promise.all([sb.auth.getUser(),sb.rpc("my_logins",{p_device:""})]),u=user?.user_metadata||{};
box.innerHTML=`<div class="panel"><h3>My profile</h3><form class="form-grid"><label>Name<input name="display_name" value="${esc(u.display_name)}"></label><label>Phone<input name="contact_phone" value="${esc(u.contact_phone)}"></label><label>Other contact<input name="contact_other" value="${esc(u.contact_other)}"></label><label><input name="alerts" type="checkbox"${u.alerts===false?"":" checked"}> Show waiting-work alerts on the dashboard</label><button class="btn solid">Save</button></form></div><div class="panel"><h3>My responsibilities</h3><p>Contributions, loans and repayments, member payments, withdrawals, expenses, fines, dividends, cashbook and financial reports. Approvals are made by the Chairman.</p></div><div class="panel"><h3>Login history</h3>${(log.data||[]).map(x=>`<p><small>${new Date(x.at).toLocaleString("en-KE")} · ${esc(x.device)}</small></p>`).join("")||"<p>No records yet.</p>"}</div>`;
box.querySelector("form").onsubmit=async e=>{e.preventDefault();const v=Object.fromEntries(new FormData(e.target));
const{error}=await sb.auth.updateUser({data:{...v,alerts:!!v.alerts}});toast(error?error.message:"Profile saved")}}
