import{announcementAdmin,meetingAdmin,requestAdmin}from"./member.js";
/* Secretary portal, stage 1. Only personal details are read here, never money columns. */
const PAGES=[["dashboard","Dashboard"],["members","Members"],["meetings","Meetings"],["news","Announcements"],["requests","Member Requests"],["reports","Reports"]];
const FIELDS=[["name","Full name"],["phone","Phone"],["id_number","ID number"],["area","Area"],["kin","Next of kin"],["kinPhone","Next of kin phone"]];
const COLS="id,created_at,"+FIELDS.map(f=>f[0]).join(",");
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const day=d=>d?new Date(d).toLocaleDateString("en-KE",{dateStyle:"medium"}):"-";
let page="dashboard";

export function secretaryOff(){document.querySelectorAll("[data-sec]").forEach(x=>x.remove());document.getElementById("appView").classList.remove("secretary")}

export function secretaryOn(ctx){secretaryOff();page="dashboard";
const nav=document.getElementById("mainNav");document.getElementById("appView").classList.add("secretary");
const style=document.createElement("style");style.dataset.sec=1;
style.textContent=`.secretary .sidebar{background:#101233}.secretary #mainNav [data-page]{display:none!important}.secretary [data-sec].nav-item{color:#fff}.secretary [data-sec].nav-item.active{background:#e0ac10;color:#101233}.secretary .stat{background:#fff;color:#101233;border-top:4px solid #e0ac10}.secretary .panel h3{color:#101233;border-bottom:2px solid #c4142d;padding-bottom:6px}`;
document.head.append(style);
for(const[key,label]of PAGES){const b=document.createElement("button");b.type="button";b.className="nav-item"+(key===page?" active":"");b.dataset.sec=key;b.textContent=label;
b.onclick=()=>{page=key;document.querySelectorAll("[data-sec].nav-item").forEach(x=>x.classList.toggle("active",x===b));document.getElementById("sidebar").classList.remove("open");ctx.render()};nav.append(b)}}

async function members(sb){const all=[];for(let from=0;;from+=1000){const{data,error}=await sb.from("members").select(COLS).order("name").range(from,from+999);if(error)throw error;all.push(...data);if(data.length<1000)return all}}

function csv(name,list){const q=v=>{let t=String(v??"");if(/^[=+\-@]/.test(t))t="'"+t;return'"'+t.replace(/"/g,'""')+'"'};
const a=document.createElement("a");a.href=URL.createObjectURL(new Blob(["\ufeff"+[[...FIELDS.map(f=>f[1]),"Registered"],...list.map(m=>[...FIELDS.map(f=>m[f[0]]),day(m.created_at)])].map(r=>r.map(q).join(",")).join("\n")],{type:"text/csv"}));a.download=name;a.click();URL.revokeObjectURL(a.href)}

export async function secretaryRender(ctx){const{sb,toast,name}=ctx,el=document.createElement("div");
const host=document.getElementById(ctx.hostId);host.replaceChildren(el);
try{
if(page==="meetings"){el.innerHTML="<h2>Meetings</h2>";return meetingAdmin(sb,el,toast)}
if(page==="news"){el.innerHTML="<h2>Announcements</h2>";return announcementAdmin(sb,el,toast)}
if(page==="requests"){el.innerHTML="<h2>Member Requests</h2>";return requestAdmin(sb,el,toast)}
el.innerHTML="<p>Loading…</p>";
const list=await members(sb);
if(page==="reports"){el.innerHTML=`<h2>Reports</h2><div class="panel"><h3>Membership register</h3><p>${list.length} members, personal details only.</p><button class="btn solid">Download for Excel (CSV)</button></div>`;el.querySelector("button").onclick=()=>csv("membership-register.csv",list);return}
if(page==="members"){el.innerHTML=`<h2>Members</h2><div class="panel"><input type="search" placeholder="Search name, phone or ID"> <button class="btn solid" data-new>Add member</button></div><div data-form></div><div class="panel" data-list></div>`;
const box=el.querySelector("[data-list]"),slot=el.querySelector("[data-form]");
const draw=(t="")=>{box.innerHTML=list.filter(m=>[m.name,m.phone,m.id_number].join(" ").toLowerCase().includes(t.toLowerCase())).map(m=>`<div class="p-row"><span><b>${esc(m.name)}</b><small>${esc(m.phone)} · Registered ${day(m.created_at)}</small></span><button class="btn outline" data-id="${esc(m.id)}">Edit</button></div>`).join("")||"<p>No members found.</p>"};
const edit=m=>{slot.innerHTML=`<div class="panel"><h3>${m.id?"Edit member":"New member"}</h3><form class="form-grid">${FIELDS.map(([k,l])=>`<label>${l}<input name="${k}" value="${esc(m[k])}"${k==="name"?" required":""}></label>`).join("")}<button class="btn solid">Save</button></form></div>`;slot.scrollIntoView();
slot.querySelector("form").onsubmit=async e=>{e.preventDefault();const data=Object.fromEntries(new FormData(e.target));const{error}=await(m.id?sb.from("members").update(data).eq("id",m.id):sb.from("members").insert(data)).select("id").single();if(error)return toast("Save failed: "+error.message);toast("Member saved");ctx.render()}};
el.querySelector("[type=search]").oninput=e=>draw(e.target.value);el.querySelector("[data-new]").onclick=()=>edit({});box.onclick=e=>{const b=e.target.closest("[data-id]");if(b)edit(list.find(m=>m.id===b.dataset.id))};draw();return}
const[mt,an,rq]=await Promise.all([sb.from("meetings").select("title,meet_at").gte("meet_at",new Date().toISOString()).order("meet_at").limit(5),sb.from("announcements").select("title,created_at").order("created_at",{ascending:false}).limit(5),sb.from("member_requests").select("id").eq("status","open")]);
const stat=(l,v)=>`<div class="stat"><small>${l}</small><strong>${v}</strong></div>`,rows=(r,d)=>r.error?"<p>Could not load.</p>":r.data.map(x=>`<div class="p-row"><span><b>${esc(x.title)}</b><small>${day(x[d])}</small></span></div>`).join("")||"<p>Nothing yet.</p>";
el.innerHTML=`<h2>Welcome, ${esc(name)}</h2><div class="stats">${stat("Registered members",list.length)}${stat("Upcoming meetings (next 5)",mt.error?"-":mt.data.length)}${stat("Open member requests",rq.error?"-":rq.data.length)}</div><div class="panel"><h3>Upcoming meetings</h3>${rows(mt,"meet_at")}</div><div class="panel"><h3>Latest announcements</h3>${rows(an,"created_at")}</div>`;
}catch(x){el.innerHTML=`<p>Could not load: ${esc(x.message)}</p>`}}
