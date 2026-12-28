/* Withdrawals and expenses (Treasurer), and their approval (Chairman). */
import{excel,pdf}from"./reports.js";
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const kes=n=>"KES "+Number(n||0).toLocaleString("en-KE",{maximumFractionDigits:2});
const CATS=["Office","Transport","Meeting","Administration","Development project","Welfare","Other"];
const LABEL={requested:"Member request",pending:"Waiting for Chairman",approved:"Approved, not yet paid",rejected:"Rejected",paid:"Paid"};
const line=r=>`<b>${esc(r.member||r.category)} · ${kes(r.amount)}</b><small>${r.created_at.slice(0,10)} · ${esc(r.ref)} · ${LABEL[r.status]}${r.note?" · "+esc(r.note):""}${r.remark?" · Chairman: "+esc(r.remark):""}${r.pay_ref?" · "+esc(r.method+" "+r.pay_ref):""}</small>${r.file?`<button class="btn outline" type="button" data-view="${esc(r.file)}">View receipt</button>`:""}`;
async function openFile(sb,toast,path){const{data,error}=await sb.storage.from("receipts").createSignedUrl(path,60,{download:true});if(error)return toast(error.message);const a=document.createElement("a");a.href=data.signedUrl;a.click()}

export async function moneyPage(sb,el,toast,kind,members,reload){
el.innerHTML="<p>Loading…</p>";
const{data:d,error}=await sb.rpc("tr_money");
if(error){el.innerHTML="<p>Not available yet. Run treasurer-3.sql in Supabase.</p>";return}
const w=kind==="withdrawal",div=kind==="dividend",who=kind==="expense"?"Category":"Member",title=div?"Dividends":w?"Withdrawals":"Expenses",list=d.requests.filter(r=>r.kind===kind);
el.innerHTML=`<h2>${title}</h2><div class="panel"><h3>${div?"Declare dividends":"New request"}</h3><form class="form-grid">${div?`<p>Shared by current savings. Members marked Left are not included.</p><label>Year<input name="year" type="number" value="${new Date().getFullYear()}" required></label>`:w?`<label>Member<select name="member_id" required><option value="">Select member</option>${members.map(m=>`<option value="${esc(m.id)}">${esc(m.name)} · ${kes(d.savings[m.id])}</option>`).join("")}</select></label>`:`<label>Category<select name="category">${CATS.map(c=>`<option>${c}</option>`).join("")}</select></label>`}<label>${div?"Total to share":"Amount"} (KES)<input name="amount" type="number" min="1" step="0.01" required></label>${div?"":`<label>${w?"Note":"Description"}<input name="note" maxlength="300"${w?"":" required"}></label>`}<button class="btn solid">Submit for approval</button></form></div>
<div class="panel"><h3>History</h3><button class="btn outline" data-f="pdf">PDF</button> <button class="btn outline" data-f="xlsx">Excel</button>${list.map(r=>`<div class="p-row"><span>${line(r)}${kind==="expense"&&!r.file?`<label>Attach receipt<input type="file" accept="image/*,.pdf" data-file="${esc(r.id)}"></label>`:""}</span>${r.status==="approved"?`<span><select><option>Cash</option><option>M-Pesa</option><option>Bank</option></select><input placeholder="Payment reference" maxlength="40"><button class="btn solid" data-pay="${esc(r.id)}">Mark as paid</button></span>`:r.status==="requested"?`<span><input placeholder="Reason to decline" maxlength="300"><button class="btn solid" data-fwd="${esc(r.id)}" data-ok="1">Send to Chairman</button> <button class="btn outline" data-fwd="${esc(r.id)}">Decline</button></span>`:""}</div>`).join("")||"<p>None yet.</p>"}</div>`;
el.querySelectorAll("[data-view]").forEach(b=>b.onclick=()=>openFile(sb,toast,b.dataset.view));
el.querySelectorAll("[data-file]").forEach(x=>x.onchange=async()=>{const file=x.files[0];if(!file)return;x.disabled=true;
const r=list.find(v=>v.id===x.dataset.file),path=`${r.org_id}/${r.id}-${Date.now()}-${file.name.replace(/[^\w.-]/g,"_")}`;
let{error}=await sb.storage.from("receipts").upload(path,file);if(!error)({error}=await sb.rpc("tr_attach",{p_id:r.id,p_path:path}));
if(error){x.disabled=false;return toast("Upload failed: "+error.message)}toast("Receipt attached");reload()});
el.querySelector("form").onsubmit=async e=>{e.preventDefault();const b=e.target.querySelector("button");b.disabled=true;
const v=Object.fromEntries(new FormData(e.target));
const{error}=await(div?sb.rpc("tr_dividend",{p_total:Number(v.amount),p_year:Number(v.year)}):sb.rpc("tr_request",{p:{...v,kind}}));
if(error){b.disabled=false;return toast(error.message)}toast("Sent to the Chairman");reload()};
el.querySelectorAll("[data-fwd]").forEach(b=>b.onclick=async()=>{b.disabled=true;
const{error}=await sb.rpc("tr_forward",{p_id:b.dataset.fwd,p_ok:!!b.dataset.ok,p_reason:b.parentElement.querySelector("input").value});
if(error){b.disabled=false;return toast(error.message)}toast("Saved");reload()});
el.querySelectorAll("[data-pay]").forEach(b=>b.onclick=async()=>{b.disabled=true;const box=b.parentElement;
const{error}=await sb.rpc("tr_pay_request",{p_id:b.dataset.pay,p_method:box.querySelector("select").value,p_ref:box.querySelector("input").value});
if(error){b.disabled=false;return toast(error.message)}toast("Payment recorded");reload()});
el.querySelectorAll("[data-f]").forEach(b=>b.onclick=()=>(b.dataset.f==="pdf"?pdf:excel)(title,[["Date","Reference",who,"Amount","Status","Approved by","Paid on"],...list.map(r=>[r.created_at.slice(0,10),r.ref,r.member||r.category,Number(r.amount),LABEL[r.status],r.decided_by,r.paid_on||""])]))}

export async function moneyApprovals(sb,el,toast){const box=document.createElement("div");el.appendChild(box);
const{data,error}=await sb.rpc("chair_pending_money");if(error||!data.length)return;
box.innerHTML=`<div class="panel"><h3>Withdrawals and expenses to approve</h3>${data.map(r=>`<div class="p-row"><span>${line(r)}</span><span><input placeholder="Remark" maxlength="300"><button class="btn solid" data-id="${esc(r.id)}" data-ok="1">Approve</button> <button class="btn outline" data-id="${esc(r.id)}">Reject</button></span></div>`).join("")}</div>`;
const divs=data.filter(r=>r.kind==="dividend");
if(divs.length){const all=document.createElement("button");all.className="btn solid";all.textContent=`Approve all ${divs.length} dividends`;box.querySelector(".panel").append(all);
all.onclick=async()=>{if(!all.dataset.sure){all.dataset.sure=1;all.textContent="Tap again to approve all";return}all.disabled=true;
for(const r of divs){const{error}=await sb.rpc("chair_money",{p_id:r.id,p_approve:true,p_remark:""});if(error){toast(error.message);break}}box.remove();moneyApprovals(sb,el,toast)}}
box.onclick=async e=>{const v=e.target.closest("[data-view]");if(v)return openFile(sb,toast,v.dataset.view);const b=e.target.closest("[data-id]");if(!b)return;b.disabled=true;
const{error}=await sb.rpc("chair_money",{p_id:b.dataset.id,p_approve:!!b.dataset.ok,p_remark:b.parentElement.querySelector("input").value});
if(error){b.disabled=false;return toast(error.message)}toast("Saved");box.remove();moneyApprovals(sb,el,toast)}}
