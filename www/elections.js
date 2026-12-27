/* Election results. mode: "secretary" edits, "chairman" and "member" read. */
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

export async function electionsPanel(sb,el,toast,mode){
const box=document.createElement("div");el.appendChild(box);
const{data,error}=mode==="member"?await sb.rpc("member_elections"):await sb.from("elections").select("*").order("elect_date",{ascending:false}).limit(100);
if(error){box.innerHTML=`<div class="panel"><p>Election results are not available yet.</p></div>`;return}
const list=data||[],sec=mode==="secretary",reload=()=>{box.remove();electionsPanel(sb,el,toast,mode)};
box.innerHTML=`<div class="panel"><h3>Election results</h3>${sec?'<button class="btn solid" data-new>Record result</button>':""}<div data-form></div>${list.map(v=>`<details><summary><b>${esc(v.title)}</b> · ${esc(v.winner)} · ${esc(v.elect_date)}</summary><p style="white-space:pre-wrap">${esc(v.results)}</p>${sec?`<button class="btn outline" data-edit="${esc(v.id)}">Edit</button> <button class="btn outline" data-del="${esc(v.id)}">Delete</button>`:""}</details>`).join("")||"<p>No results recorded yet.</p>"}</div>`;
const form=v=>{const slot=box.querySelector("[data-form]");slot.innerHTML=`<form class="form-grid"><label>Position<input name="title" required maxlength="100" value="${esc(v.title)}"></label><label>Election date<input name="elect_date" type="date" required value="${esc(v.elect_date)}"></label><label>Elected person<input name="winner" required maxlength="150" value="${esc(v.winner)}"></label><label>Candidates, votes and notes<textarea name="results" rows="4">${esc(v.results)}</textarea></label><button class="btn solid">Save</button></form>`;
slot.querySelector("form").onsubmit=async e=>{e.preventDefault();const row=Object.fromEntries(new FormData(e.target));
const{error}=await(v.id?sb.from("elections").update(row).eq("id",v.id):sb.from("elections").insert(row)).select("id").single();
if(error)return toast("Save failed: "+error.message);toast("Result saved");reload()}};
box.onclick=async e=>{const b=e.target.closest("button");if(!b)return;const d=b.dataset;
if("new"in d)return form({});
const v=list.find(x=>x.id===(d.edit||d.del));if(!v)return;
if(d.edit)return form(v);
if(!confirm(`Delete the result for "${v.title}"?`))return;
const{error}=await sb.from("elections").delete().eq("id",v.id).select("id").single();
if(error)return toast(error.message);toast("Deleted");reload()}}
