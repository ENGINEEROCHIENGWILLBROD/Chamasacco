const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const kes=v=>"KES "+Number(v||0).toLocaleString("en-KE");
const day=d=>new Date(d+"T00:00:00").toLocaleDateString("en-GB",{day:"numeric",month:"short",year:"numeric"});
export function hideMember(){document.getElementById("memberView")?.remove()}
export async function showMember(sb){
const{data:d,error}=await sb.rpc("member_dashboard");
if(error||!d)return false;
hideMember();
document.getElementById("authView").classList.add("hidden");
document.getElementById("appView").classList.add("hidden");
const card=(label,value,note="")=>`<div class="stat"><small>${label}</small><strong>${value}</strong><small>${note}</small></div>`;
const el=document.createElement("main");el.id="memberView";
el.style.cssText="max-width:720px;margin:0 auto;padding:16px";
el.innerHTML=`<div class="page-head"><div><h2>Welcome, ${esc(d.name)}</h2><p>${esc(d.chama)}</p></div><button class="btn outline" id="memberOut">Sign out</button></div>
<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin-bottom:16px">
${card("Total savings",kes(d.savings),"After deductions")}${card("Total contributions",kes(d.contributions))}${card("Outstanding loan",kes(d.loan))}
${card("Next contribution due",d.due_date?day(d.due_date):"Not set",d.due_amount?kes(d.due_amount):"")}</div>
<div class="panel"><h3>Recent account activity</h3>${d.activity.length?d.activity.map(a=>`<div class="p-row"><span><b>${esc(a.type)}</b><small>${day(a.date)}${a.note?" · "+esc(a.note):""}</small></span><b>${kes(a.amount)}</b></div>`).join(""):"<p>No activity yet.</p>"}</div>`;
document.body.appendChild(el);
el.querySelector("#memberOut").onclick=async()=>{await sb.auth.signOut();location.reload()};
return true}
