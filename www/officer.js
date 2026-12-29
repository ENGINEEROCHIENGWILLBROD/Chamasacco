/* Leaders: the My Membership menu entry, and approvals that another leader must make. */
import{showMember,hideMember}from"./member.js";
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const KEY="sunrise360_my_membership";
const LEADERS={chairman:"Chairman",secretary:"Secretary",treasurer:"Treasurer"};

export function membershipOff(){document.querySelectorAll("[data-mine]").forEach(x=>x.remove())}
export function forgetMembership(){sessionStorage.removeItem(KEY)}

export function membershipNav(sb,role,toast){membershipOff();
const name=LEADERS[String(role||"").toLowerCase()];if(!name)return;
const open=async()=>{document.getElementById("sidebar").classList.remove("open");
const back=()=>{forgetMembership();hideMember();document.getElementById("appView").classList.remove("hidden");scrollTo(0,0)};
let ok=false;try{ok=await showMember(sb,{back,backLabel:name+" Dashboard"})}catch(e){console.error(e)}
if(ok)sessionStorage.setItem(KEY,"1");else{forgetMembership();toast("Your membership record is not linked yet, or could not be loaded. Contact the system administrator.")}};
const label=t=>{const s=document.createElement("small");s.dataset.mine=1;s.textContent=t;s.style.cssText="display:block;padding:10px 12px 4px;opacity:.7;font-weight:700";return s};
const b=document.createElement("button");b.type="button";b.className="nav-item";b.dataset.mine=1;b.textContent="♙ My Membership";b.onclick=open;
document.getElementById("mainNav").prepend(label("Personal Membership"),b,label("Administrative Responsibilities"));
/* Payments and applications reload the app, so come back to the same place */
if(sessionStorage.getItem(KEY))open()}

export async function officerApprovals(sb,el,toast){const box=document.createElement("div");el.appendChild(box);
const{data,error}=await sb.rpc("officer_queue");if(error||!data?.length||!box.isConnected)return;
box.innerHTML=`<div class="panel"><h3>Leaders' own requests awaiting you</h3>${data.map(r=>`<div class="p-row" data-row><span><b>${esc(r.member)}${r.amount==null?"":" · KES "+Number(r.amount).toLocaleString("en-KE")}</b><small>${esc(r.kind)} · ${esc(r.detail)}</small></span><span><input placeholder="Reason if rejecting" maxlength="300" aria-label="Remark"> <button class="btn solid" data-id="${esc(r.id)}" data-kind="${esc(r.kind)}" data-ok="1">Approve</button> <button class="btn outline" data-id="${esc(r.id)}" data-kind="${esc(r.kind)}" data-ok="">Reject</button></span></div>`).join("")}</div>`;
box.onclick=async e=>{const b=e.target.closest("[data-id]");if(!b)return;b.disabled=true;
const{error}=await sb.rpc("officer_decide",{p_kind:b.dataset.kind,p_id:b.dataset.id,p_ok:!!b.dataset.ok,p_remark:b.closest("[data-row]").querySelector("input").value});
if(error){b.disabled=false;return toast(error.message)}toast("Saved");box.remove();officerApprovals(sb,el,toast)}}

/* Chairman, Users page: switch between adding a member and unlocking a leader's membership. */
export function leaderUnlock(sb,el,addBox,toast,onSaved){
const tabs=document.createElement("div");tabs.className="panel";
tabs.innerHTML=`<button type="button" class="btn solid" data-t="add">Add member</button> <button type="button" class="btn outline" data-t="unlock">Unlock leader membership</button>`;
const box=document.createElement("div");box.hidden=true;addBox.before(tabs);addBox.after(box);
const draw=async(done="")=>{box.innerHTML=`<div class="panel"><p>Loading…</p></div>`;
const{data,error}=await sb.rpc("chair_leaders");
if(error){box.innerHTML=`<div class="panel"><p>${esc(error.message)}</p></div>`;return}
const open=data.filter(l=>!l.member);
box.innerHTML=`<div class="panel"><h3>Unlock leader membership</h3>${done?`<p role="status"><b>${esc(done)}</b></p>`:""}${data.map(l=>`<div class="p-row"><span><b>${esc(LEADERS[l.role])}: ${esc(l.name||l.email)}</b><small>${esc(l.email)}</small></span><b>${l.member?"✓ Member "+esc(l.number):"Locked"}</b></div>`).join("")}
${open.length?`<form class="form-grid"><label>Leader<select name="email" required><option value="">Select leader</option>${open.map(l=>`<option value="${esc(l.email)}">${esc(LEADERS[l.role])}: ${esc(l.name||l.email)}</option>`).join("")}</select></label><label>Full name<input name="name" required></label><label>ID number<input name="id_number" inputmode="numeric" required></label><label>Mobile number<input name="phone" type="tel" required></label><label>Area (optional)<input name="area"></label><button class="btn solid">Unlock membership</button></form><small>If this person is already a member, use the ID and phone on their record. Their separate member login, if any, stops opening it.</small><p data-msg role="status"></p>`:"<p>Every leader's membership is unlocked.</p>"}</div>`;
const f=box.querySelector("form");if(!f)return;
const b=f.querySelector("button");
f.email.onchange=()=>{f.elements.name.value=open.find(l=>l.email===f.email.value)?.name||""};
f.oninput=()=>{delete b.dataset.sure;b.textContent="Unlock membership"};
f.onsubmit=async e=>{e.preventDefault();const v=Object.fromEntries(new FormData(f));
/* Linking cannot be undone from the app, so ask twice */
if(!b.dataset.sure){b.dataset.sure=1;b.textContent="Tap again to unlock for "+f.email.selectedOptions[0].textContent;return}
b.disabled=true;
const{error}=await sb.rpc("chair_unlock_leader",{p_email:v.email,p_name:v.name,p_id_number:v.id_number,p_phone:v.phone,p_area:v.area});
if(error){b.disabled=false;delete b.dataset.sure;b.textContent="Unlock membership";box.querySelector("[data-msg]").textContent=error.message;return}
toast("Membership unlocked");onSaved?.();draw("Unlocked. They can now open My Membership with their usual login.")}};
tabs.onclick=e=>{const t=e.target.closest("[data-t]")?.dataset.t;if(!t)return;
addBox.hidden=t!=="add";box.hidden=t!=="unlock";
tabs.querySelectorAll("[data-t]").forEach(x=>x.className="btn "+(x.dataset.t===t?"solid":"outline"));
if(t==="unlock")draw()}}
