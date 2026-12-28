/* Events and audit log. mode: "secretary" edits, "chairman" and "member" read. */
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const AREA={members:"Member",minutes:"Minutes",records:"Document or letter",events:"Event",contributions:"Contribution",other_receipts:"Other receipt",group_settings:"Loan rules",loan_accounts:"Loan",loan_repayments:"Repayment",elections:"Election"};

export async function eventsPanel(sb,el,toast,mode){
const box=document.createElement("div");el.appendChild(box);
const{data,error}=mode==="member"?await sb.rpc("member_events"):await sb.from("events").select("*").order("event_date",{ascending:false}).limit(100);
if(error){box.innerHTML=`<div class="panel"><p>Events are not available yet.</p></div>`;return}
const list=data||[],sec=mode==="secretary",reload=()=>{box.remove();eventsPanel(sb,el,toast,mode)};
box.innerHTML=`<div class="panel"><h3>${mode==="member"?"Upcoming events":"Events"}</h3>${sec?'<button class="btn solid" data-new>New event</button>':""}<div data-form></div>${list.map(v=>`<details><summary><b>${esc(v.title)}</b> · ${esc(v.event_date)}${v.event_time?" "+esc(v.event_time.slice(0,5)):""}</summary>${v.venue?`<p>Venue: ${esc(v.venue)}</p>`:""}<p style="white-space:pre-wrap">${esc(v.details)}</p>${sec?`<button class="btn outline" data-edit="${esc(v.id)}">Edit</button> <button class="btn outline" data-del="${esc(v.id)}">Delete</button>`:""}</details>`).join("")||"<p>No events yet.</p>"}</div>`;
const form=v=>{const slot=box.querySelector("[data-form]");slot.innerHTML=`<form class="form-grid"><label>Title<input name="title" required maxlength="150" value="${esc(v.title)}"></label><label>Date<input name="event_date" type="date" required value="${esc(v.event_date)}"></label><label>Time<input name="event_time" type="time" value="${esc(v.event_time?.slice(0,5))}"></label><label>Venue<input name="venue" maxlength="150" value="${esc(v.venue)}"></label><label>Details<textarea name="details" rows="3">${esc(v.details)}</textarea></label><button class="btn solid">Save</button></form>`;
slot.querySelector("form").onsubmit=async e=>{e.preventDefault();const row=Object.fromEntries(new FormData(e.target));row.event_time=row.event_time||null;
const{error}=await(v.id?sb.from("events").update(row).eq("id",v.id):sb.from("events").insert(row)).select("id").single();
if(error)return toast("Save failed: "+error.message);toast("Event saved");reload()}};
box.onclick=async e=>{const b=e.target.closest("button");if(!b)return;const d=b.dataset;
if("new"in d)return form({});
const v=list.find(x=>x.id===(d.edit||d.del));if(!v)return;
if(d.edit)return form(v);
if(!confirm(`Delete "${v.title}"?`))return;
const{error}=await sb.from("events").delete().eq("id",v.id).select("id").single();
if(error)return toast(error.message);toast("Deleted");reload()}}

export async function auditPanel(sb,el){
const box=document.createElement("div");el.appendChild(box);
const{data,error}=await sb.from("audit_log").select("*").order("at",{ascending:false}).limit(100);
box.innerHTML=`<div class="panel"><h3>Audit log (latest 100)</h3>${error?"<p>Not available yet.</p>":data.map(a=>`<div class="p-row"><span><b>${esc(a.action)}: ${esc(AREA[a.area]||a.area)} ${esc(a.item)}</b><small>${esc(a.actor)} · ${new Date(a.at).toLocaleString("en-KE")}</small></span></div>`).join("")||"<p>Nothing recorded yet.</p>"}</div>`}
