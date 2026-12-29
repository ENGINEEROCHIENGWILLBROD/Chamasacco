/* Super admin: erase one group's data. The server checks the password again before deleting anything. */
export async function renderClear(el,{sb,rpc,toast,esc}){
el.innerHTML=`<div class="page-head"><div><h2>Clear Group Data</h2><p>Erase one group or sacco and start it afresh</p></div></div><div class="panel org-panel" id="clearBox">Loading…</div>`;
const box=el.querySelector("#clearBox");let orgs;
try{orgs=await rpc("org_list")}catch(x){box.textContent=x.message;return}
if(!box.isConnected)return;
box.innerHTML=`<form id="clearForm"><p><b>Erased permanently:</b> members, money records, loans, fines, meetings, minutes, documents, settings, and the Secretary, Treasurer and member logins.</p><p><b>Kept:</b> the group itself, its subscription and SMS credits, and the Chairman's login.</p><label>Group or sacco<select name="org" required><option value="">Choose…</option>${orgs.map(o=>`<option value="${esc(o.id)}">${esc(o.name)}</option>`).join("")}</select></label><label>Your password<input name="password" type="password" required autocomplete="current-password"></label><div class="modal-actions"><button class="btn danger">Clear group data</button></div></form>`;
const form=box.querySelector("form"),btn=form.querySelector("button");let sure=false;
const reset=()=>{sure=false;btn.textContent="Clear group data"};
form.oninput=reset;
form.onsubmit=async e=>{e.preventDefault();const org=form.elements.org,name=org.options[org.selectedIndex].text;
if(!sure){sure=true;btn.textContent=`Tap again to erase ${name}`;return}
btn.disabled=true;btn.textContent="Erasing…";
try{const r=await rpc("super_clear_org",{p_org:org.value,p_password:form.elements.password.value});
let left=0;for(const b of ["records","receipts"]){const names=r.files.filter(f=>f.bucket===b).map(f=>f.name);if(!names.length)continue;const{error}=await sb.storage.from(b).remove(names);if(error)left+=names.length}
form.reset();toast(left?`${name} cleared, but ${left} uploaded files could not be removed`:`${name} cleared: ${r.members} members and ${r.logins} logins erased`)}
catch(x){toast(x.message)}
btn.disabled=false;reset()}}
