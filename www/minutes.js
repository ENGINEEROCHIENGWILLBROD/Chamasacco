/* Meeting minutes. mode: "secretary" writes, "chairman" approves, "member" reads approved ones. */
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const AREAS=[["discussions","Discussions"],["resolutions","Resolutions and decisions"],["actions","Action points and who is responsible"]];
const STATUS={draft:"Draft",submitted:"Waiting for Chairman",returned:"Returned for correction",approved:"Approved"};

export async function minutesPanel(sb,el,toast,mode){
const box=document.createElement("div");el.appendChild(box);
const{data,error}=mode==="member"?await sb.rpc("member_minutes"):await sb.from("minutes").select("*").order("meet_date",{ascending:false}).limit(50);
if(error){box.innerHTML=`<div class="panel"><p>Minutes are not available yet.</p></div>`;return}
const reload=()=>{box.remove();minutesPanel(sb,el,toast,mode)};
const list=data||[],sec=mode==="secretary",chair=mode==="chairman";
const body=m=>AREAS.map(([k,l])=>`<p><b>${l}</b><br><span style="white-space:pre-wrap">${esc(m[k])||"-"}</span></p>`).join("");
box.innerHTML=`<div class="panel"><h3>${mode==="member"?"Approved minutes":"Meeting minutes"}</h3>${sec?'<button class="btn solid" data-new>New minutes</button>':""}<div data-form></div>${list.map(m=>`<details><summary><b>${esc(m.title)}</b> · ${esc(m.meet_date)}${mode==="member"?"":" · "+STATUS[m.status]}</summary>${body(m)}${m.comment&&m.status==="returned"?`<p><b>Chairman’s comment:</b> ${esc(m.comment)}</p>`:""}${sec&&["draft","returned"].includes(m.status)?`<button class="btn outline" data-edit="${esc(m.id)}">Edit</button>`:""}${chair&&m.status==="submitted"?`<label>Comment<textarea data-comment="${esc(m.id)}" maxlength="1000"></textarea></label><button class="btn solid" data-ok="${esc(m.id)}">Approve</button> <button class="btn outline" data-back="${esc(m.id)}">Return for correction</button>`:""}</details>`).join("")||"<p>No minutes yet.</p>"}</div>`;
const form=m=>{const slot=box.querySelector("[data-form]");slot.innerHTML=`<form class="form-grid"><label>Title<input name="title" required maxlength="150" value="${esc(m.title)}"></label><label>Meeting date<input name="meet_date" type="date" required value="${esc(m.meet_date)}"></label>${AREAS.map(([k,l])=>`<label>${l}<textarea name="${k}" rows="5">${esc(m[k])}</textarea></label>`).join("")}<button class="btn outline" value="draft">Save draft</button><button class="btn solid" value="submitted">Submit to Chairman</button></form>`;
slot.querySelector("form").onsubmit=async e=>{e.preventDefault();const row={...Object.fromEntries(new FormData(e.target)),status:e.submitter?.value||"draft"};
const{error}=await(m.id?sb.from("minutes").update(row).eq("id",m.id):sb.from("minutes").insert(row)).select("id").single();
if(error)return toast("Save failed: "+error.message);toast(row.status==="draft"?"Draft saved":"Sent to the Chairman");reload()}};
box.onclick=async e=>{const b=e.target.closest("button");if(!b)return;const d=b.dataset;
if("new"in d)return form({});if(d.edit)return form(list.find(m=>m.id===d.edit));
const id=d.ok||d.back;if(!id)return;b.disabled=true;
const{error}=await sb.rpc("review_minutes",{p_id:id,p_approve:!!d.ok,p_comment:box.querySelector(`[data-comment="${id}"]`).value});
if(error){b.disabled=false;return toast(error.message)}toast(d.ok?"Minutes approved":"Returned to the Secretary");reload()}}
