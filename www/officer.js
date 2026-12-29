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
