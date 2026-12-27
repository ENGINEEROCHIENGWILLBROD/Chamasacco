/* Documents and correspondence. canEdit: Secretary. Otherwise read only (Chairman). */
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const STATUS={pending:"Needs reply",replied:"Replied",filed:"Filed"};
const KIND={document:"Document",in:"Received",out:"Sent"};

export async function recordsPanel(sb,el,toast,type,canEdit){
const box=document.createElement("div");el.appendChild(box);
const letters=type==="letters",kinds=letters?["in","out"]:["document"];
const{data,error}=await sb.from("records").select("*").in("kind",kinds).order("rec_date",{ascending:false}).limit(200);
if(error){box.innerHTML=`<div class="panel"><p>${letters?"Correspondence is":"Documents are"} not available yet.</p></div>`;return}
const reload=()=>{box.remove();recordsPanel(sb,el,toast,type,canEdit)};
const title=letters?"Correspondence":"Documents";
box.innerHTML=`<div class="panel"><h3>${title}</h3><input type="search" placeholder="Search"> ${canEdit?`<button class="btn solid" data-new>${letters?"Record letter":"Add document"}</button>`:""}<div data-form></div><div data-list></div></div>`;
const slot=box.querySelector("[data-form]"),out=box.querySelector("[data-list]");
const draw=(t="")=>{out.innerHTML=data.filter(r=>[r.title,r.party,r.ref,r.notes].join(" ").toLowerCase().includes(t.toLowerCase())).map(r=>`<details><summary><b>${esc(r.title)}</b> · ${esc(r.rec_date)}${letters?` · ${KIND[r.kind]}${r.status?" · "+STATUS[r.status]:""}`:""}</summary>${r.party?`<p>${r.kind==="out"?"To":"From"}: ${esc(r.party)}</p>`:""}${r.ref?`<p>Reference: ${esc(r.ref)}</p>`:""}${r.notes?`<p style="white-space:pre-wrap">${esc(r.notes)}</p>`:""}${r.path?`<button class="btn outline" data-open="${esc(r.id)}">Download file</button> `:""}${canEdit?`<button class="btn outline" data-edit="${esc(r.id)}">Edit</button> <button class="btn outline" data-del="${esc(r.id)}">Delete</button>`:""}</details>`).join("")||"<p>Nothing recorded yet.</p>"};
const options=(o,v)=>Object.entries(o).map(([k,l])=>`<option value="${k}"${k===v?" selected":""}>${l}</option>`).join("");
const form=r=>{slot.innerHTML=`<form class="form-grid">${letters?`<label>Type<select name="kind">${options({in:"Received",out:"Sent"},r.kind)}</select></label>`:""}<label>${letters?"Subject":"Title"}<input name="title" required maxlength="150" value="${esc(r.title)}"></label><label>Date<input name="rec_date" type="date" required value="${esc(r.rec_date)}"></label>${letters?`<label>From / To<input name="party" maxlength="150" value="${esc(r.party)}"></label><label>Reference<input name="ref" maxlength="60" value="${esc(r.ref)}"></label><label>Status<select name="status">${options(STATUS,r.status||"filed")}</select></label>`:""}<label>Notes<textarea name="notes" rows="3">${esc(r.notes)}</textarea></label><label>${r.path?"Replace file":"Attach file"} (up to 10 MB)<input name="file" type="file"></label><button class="btn solid">Save</button></form>`;
slot.querySelector("form").onsubmit=async e=>{e.preventDefault();const btn=e.target.querySelector("button");btn.disabled=true;
const fd=new FormData(e.target),file=fd.get("file");fd.delete("file");
const row={kind:"document",...Object.fromEntries(fd)};
try{
if(file&&file.size){if(file.size>10485760)throw new Error("File is larger than 10 MB");
const{data:org,error:x}=await sb.rpc("secretary_org");if(x||!org)throw x||new Error("Not allowed");
row.path=`${org}/${crypto.randomUUID()}-${file.name.replace(/[^\w.\-]+/g,"_").slice(-80)}`;
const up=await sb.storage.from("records").upload(row.path,file);if(up.error)throw up.error}
const res=await(r.id?sb.from("records").update(row).eq("id",r.id):sb.from("records").insert(row)).select("id").single();
if(res.error){if(row.path)await sb.storage.from("records").remove([row.path]);throw res.error}
if(row.path&&r.path)await sb.storage.from("records").remove([r.path]);
toast("Saved");reload()}catch(x){btn.disabled=false;toast("Save failed: "+x.message)}}};
box.querySelector("[type=search]").oninput=e=>draw(e.target.value);
box.onclick=async e=>{const b=e.target.closest("button");if(!b)return;const d=b.dataset;
if("new"in d)return form({});
const r=data.find(x=>x.id===(d.open||d.edit||d.del));if(!r)return;
if(d.edit)return form(r);
if(d.open){const{data:link,error}=await sb.storage.from("records").createSignedUrl(r.path,60,{download:true});
if(error)return toast(error.message);const a=document.createElement("a");a.href=link.signedUrl;a.click();return}
if(!confirm(`Delete "${r.title}"? This cannot be undone.`))return;
const res=await sb.from("records").delete().eq("id",r.id).select("id").single();
if(res.error)return toast(res.error.message);
if(r.path)await sb.storage.from("records").remove([r.path]);toast("Deleted");reload()};
draw()}
