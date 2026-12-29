import{getBrand,statementPdf}from"./brand.js";
import{withdrawPanel}from"./submissions.js";
import{goalsPanel}from"./targets.js";
import{supabaseConfig}from"./supabase-config.js";
import{minutesPanel}from"./minutes.js";
import{electionsPanel}from"./elections.js";
import{eventsPanel}from"./events.js";
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const kes=v=>"KES "+Number(v||0).toLocaleString("en-KE");
const day=d=>new Date(d+"T00:00:00").toLocaleDateString("en-GB",{day:"numeric",month:"short",year:"numeric"});
export function hideMember(){document.getElementById("memberView")?.remove()}
const MON=["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const row=(a,b,c)=>`<div class="p-row"><span><b>${a}</b><small>${b}</small></span><b>${c}</b></div>`;
const panel=(title,rows,none)=>`<div class="panel"><h3>${title}</h3>${rows.length?rows.join(""):`<p>${none}</p>`}</div>`;
const note=a=>a.note?" · "+esc(a.note):"";
const missed=s=>s.months.slice(0,s.year<new Date().getFullYear()?12:new Date().getMonth()).map((v,i)=>({i,v:Number(v)})).filter(x=>s.expected?x.v<s.expected:x.v===0);
async function statement(sb,s){
const rows=[["Total savings",kes(s.total)],["Deductions",kes(s.deductions)],["Monthly contributions "+s.year],...s.months.map((v,i)=>[MON[i],kes(v)]),["Contributions and movements"],["Date","Type","Amount","Note"],...s.history.map(a=>[a.date,"Contribution",kes(a.amount),a.note]),...s.moves.map(a=>[a.date,a.kind,kes(a.amount),a.note])];
await statementPdf(await getBrand(sb,s.chama),"Savings statement",s.name,rows,"savings-statement.pdf")}
async function loanStatement(sb,l){
const rows=[["Outstanding balance",kes(l.balance)],["Applications"],["Applied","Amount","Months","Status"],...l.applications.map(a=>[a.created_at.slice(0,10),kes(a.amount),a.months,a.status]),["Repayments"],["Date","Amount","Note"],...l.repayments.map(r=>[r.date,kes(r.amount),r.note])];
await statementPdf(await getBrand(sb,l.chama),"Loan statement",l.name,rows,"loan-statement.pdf")}
const schedule=a=>{const n=a.months,total=Number(a.approved_amount),part=Math.floor(total/n),d0=new Date(a.decided_at);
return Array.from({length:n},(_,i)=>{const d=new Date(d0.getFullYear(),d0.getMonth()+i+2,0);d.setDate(Math.min(d0.getDate(),d.getDate()));return{date:d.toLocaleDateString("en-CA"),amount:i===n-1?total-part*(n-1):part}})};
function loansView(l){const ok=l.applications.find(a=>a.status==="approved"),pending=l.applications.some(a=>a.status==="pending");
return`<div class="stat"><small>Outstanding balance</small><strong>${kes(l.balance)}</strong><small>${ok?"Latest approved: "+kes(ok.approved_amount):""}</small></div>
<div class="panel"><h3>Apply for a loan</h3>${pending?"<p>Your application is awaiting a decision.</p>":`<form id="loanForm" class="form-grid"><label>Amount (KES)<input name="amount" type="number" min="1" required></label><label>Months to repay<input name="months" type="number" min="1" max="36" step="1" required></label><label>Purpose<input name="purpose" maxlength="300"></label><button class="btn solid">Submit application</button></form>`}<p id="loanMsg"></p></div>
${panel("Applications",l.applications.map(a=>row(kes(a.amount),day(a.created_at.slice(0,10))+" · "+a.months+" months",esc(a.status))),"None yet.")}
${ok?panel("Repayment schedule (excludes interest)",schedule(ok).map(x=>row(day(x.date),"",kes(x.amount))),""):""}
${panel("Repayment history",l.repayments.map(r=>row(day(r.date),note(r),kes(r.amount))),"None yet.")}
<p><button class="btn outline" id="loanStatement">Download loan statement</button></p>`}
export async function loanRequests(sb,el,toast){const box=document.createElement("div");el.appendChild(box);
const{data,error}=await sb.from("loan_applications").select("*,members(name)").eq("status","pending").order("created_at");
const{data:mine}=await sb.rpc("my_member_id");if(error||!box.isConnected)return;if(mine)data.splice(0,data.length,...data.filter(a=>a.member_id!==mine));
box.innerHTML=`<div class="panel"><h3>Loan applications</h3>${data.length?data.map(a=>`<div class="p-row"><span><b>${esc(a.members?.name)}</b><small>${kes(a.amount)} · ${a.months} months${a.purpose?" · "+esc(a.purpose):""}</small></span><span><input type="number" min="1" value="${a.amount}" data-amt="${a.id}" aria-label="Approved amount" style="width:110px"> <button class="btn solid" data-id="${a.id}" data-d="approved">Approve</button> <button class="btn outline" data-id="${a.id}" data-d="rejected">Reject</button></span></div>`).join(""):"<p>No pending applications.</p>"}</div>`;
box.querySelectorAll("[data-d]").forEach(b=>b.onclick=async()=>{const a=data.find(x=>x.id===b.dataset.id),change={status:b.dataset.d,decided_at:new Date().toISOString()};
if(change.status==="approved"){change.approved_amount=Number(box.querySelector(`[data-amt="${a.id}"]`).value);if(!(change.approved_amount>0))return toast("Enter a valid amount")}
const r=await sb.from("loan_applications").update(change).eq("id",a.id).eq("status","pending").select();
if(r.error||!r.data.length)return toast("Could not save the decision");box.remove();loanRequests(sb,el,toast)})}
const label={contribution:"Contribution",repayment:"Loan repayment",issue:"Problem report"};
function payView(p){const item=a=>row(label[a.purpose]+(a.purpose==="issue"?"":" · "+kes(a.amount)),day(a.paid_on)+(a.code?" · "+esc(a.code):"")+(a.issue?" · "+esc(a.issue):""),esc(a.status));
return`<div class="panel"><h3>How to pay</h3><p style="white-space:pre-wrap">${esc(p.instructions||"Ask your group officials for payment details.")}</p><p>Your reference: <b>${p.reference}</b></p></div>
<div class="panel"><h3>Confirm a payment</h3><form id="payForm" class="form-grid"><label>For<select name="purpose"><option value="contribution">Contribution</option><option value="repayment">Loan repayment</option></select></label><label>Amount (KES)<input name="amount" type="number" min="1" required></label><label>M-Pesa code<input name="code" required></label><label>Date paid<input name="date" type="date" required></label><button class="btn solid">Submit</button></form></div>
${panel("Pending",p.payments.filter(a=>a.status==="pending").map(item),"None.")}
${panel("Confirmed",p.payments.filter(a=>a.status==="confirmed").map(item),"None yet.")}
${panel("Rejected",p.payments.filter(a=>a.status==="rejected").map(item),"None.")}
<div class="panel"><h3>Report an incorrect payment</h3><form id="issueForm" class="form-grid"><label>What is wrong? Include the code, amount and date<input name="note" maxlength="300" required></label><button class="btn outline">Send report</button></form></div><p id="payMsg"></p>`}
export async function paymentRequests(sb,el,toast){const box=document.createElement("div");el.appendChild(box);
const[{data,error},info]=await Promise.all([sb.from("member_payments").select("*,members(name)").eq("status","pending").order("created_at"),sb.from("organizations").select("pay_instructions").limit(1)]);
const{data:mine}=await sb.rpc("my_member_id");if(error||!box.isConnected)return;if(mine)data.splice(0,data.length,...data.filter(a=>a.member_id!==mine));
box.innerHTML=`<div class="panel"><h3>Payments to confirm</h3>${data.length?data.map(a=>row(esc(a.members?.name)+" · "+label[a.purpose],kes(a.amount)+" · "+esc(a.code||"")+" · "+day(a.paid_on)+(a.issue?" · "+esc(a.issue):""),`<button class="btn solid" data-id="${a.id}" data-d="confirmed">${a.purpose==="issue"?"Resolved":"Confirm"}</button> <button class="btn outline" data-id="${a.id}" data-d="rejected">Reject</button>`)).join(""):"<p>Nothing waiting.</p>"}</div>
<div class="panel"><h3>Payment instructions for members</h3><textarea rows="3" style="width:100%" placeholder="Paybill or till number, account, steps">${esc(info.data?.[0]?.pay_instructions||"")}</textarea><button class="btn outline" data-save>Save instructions</button></div>`;
const call=async(n,a)=>{const{error}=await sb.rpc(n,a);toast(error?error.message:"Saved");return!error};
box.querySelectorAll("[data-d]").forEach(b=>b.onclick=async()=>{b.disabled=true;if(await call("decide_payment",{p_id:b.dataset.id,p_status:b.dataset.d}))location.reload();else b.disabled=false});
box.querySelector("[data-save]").onclick=()=>call("set_pay_instructions",{p_text:box.querySelector("textarea").value})}
const kinds={announcement:"Chairman's announcement",meeting:"Meeting",agm:"AGM",deadline:"Contribution deadline",update:"Group update",emergency:"Emergency"};
const notice=a=>`<div class="panel"${a.kind==="emergency"?' style="border:2px solid #c62828"':""}><small>${kinds[a.kind]} · ${a.event_date?day(a.event_date):"posted "+day(a.created_at.slice(0,10))}</small><h3>${esc(a.title)}</h3><p style="white-space:pre-wrap">${esc(a.body)}</p></div>`;
function newsView(list){const today=new Date().toLocaleDateString("en-CA"),up=list.filter(a=>a.event_date>=today).sort((a,b)=>a.event_date.localeCompare(b.event_date)),rest=list.filter(a=>!up.includes(a));
return`${up.length?"<h3>Upcoming</h3>"+up.map(notice).join(""):""}<h3>Announcements</h3>${rest.length?rest.map(notice).join(""):"<p>Nothing posted.</p>"}`}
export async function announcementAdmin(sb,el,toast){const box=document.createElement("div");el.appendChild(box);
const{data,error}=await sb.from("announcements").select("*").order("created_at",{ascending:false}).limit(20);
if(error||!box.isConnected)return;
box.innerHTML=`<div class="panel"><h3>Post to members</h3><form class="form-grid"><label>Type<select name="kind">${Object.entries(kinds).map(([k,v])=>`<option value="${k}">${v}</option>`).join("")}</select></label><label>Title<input name="title" maxlength="120" required></label><label>Event or deadline date (optional)<input name="event_date" type="date"></label><label>Message<textarea name="body" rows="3" maxlength="2000"></textarea></label><button class="btn solid">Post</button></form></div>
<div class="panel"><h3>Posted</h3>${data.length?data.map(a=>row(esc(a.title),kinds[a.kind],`<button class="btn outline" data-del="${a.id}">Delete</button>`)).join(""):"<p>Nothing yet.</p>"}</div>`;
const refresh=()=>{box.remove();announcementAdmin(sb,el,toast)};
box.querySelector("form").onsubmit=async e=>{e.preventDefault();const b=e.target.querySelector("button");b.disabled=true;const d=Object.fromEntries(new FormData(e.target));d.event_date=d.event_date||null;const r=await sb.from("announcements").insert(d);if(r.error){b.disabled=false;return toast(r.error.message)}toast("Posted");refresh()};
box.querySelectorAll("[data-del]").forEach(b=>b.onclick=async()=>{b.disabled=true;const r=await sb.from("announcements").delete().eq("id",b.dataset.del);if(r.error)return toast(r.error.message);refresh()})}
const when=t=>day(t.slice(0,10))+", "+t.slice(11,16);
const block=(h,t)=>t?`<p style="white-space:pre-wrap"><b>${h}</b><br>${esc(t)}</p>`:"";
const meetCard=m=>`<div class="panel"><h3>${esc(m.title)}</h3><small>${when(m.meet_at)}${m.venue?" · "+esc(m.venue):""}</small>${block("Agenda",m.agenda)}${block("Minutes",m.minutes)}${m.upcoming?`<p>Will you attend? <button class="btn ${m.attending===true?"solid":"outline"}" data-rsvp="${m.id}" data-yes="1">Yes</button> <button class="btn ${m.attending===false?"solid":"outline"}" data-rsvp="${m.id}" data-yes="">No</button></p>`:""}</div>`;
function meetView(list){const up=list.filter(m=>m.upcoming).reverse(),past=list.filter(m=>!m.upcoming);
return`<h3>Upcoming meetings</h3>${up.map(meetCard).join("")||"<p>None scheduled.</p>"}<h3>Past meetings and minutes</h3>${past.map(meetCard).join("")||"<p>None yet.</p>"}`}
export async function meetingAdmin(sb,el,toast,who){const box=document.createElement("div");el.appendChild(box);
const{data,error}=await sb.from("meetings").select("*,meeting_rsvps(attending,member_id,members(name))").order("meet_at",{ascending:false}).limit(12);
if(who)data?.forEach(m=>m.meeting_rsvps.forEach(r=>r.members??=who[r.member_id]));
if(error||!box.isConnected)return;
const names=(m,v)=>m.meeting_rsvps.filter(r=>r.attending===v).map(r=>esc(r.members?.name)).join(", ")||"none";
const form=m=>`<form class="form-grid" data-id="${m.id||""}"><label>Title<input name="title" maxlength="120" required value="${esc(m.title)}"></label><label>Date and time<input name="meet_at" type="datetime-local" required value="${esc((m.meet_at||"").slice(0,16))}"></label><label>Venue<input name="venue" value="${esc(m.venue)}"></label><label>Agenda<textarea name="agenda" rows="3">${esc(m.agenda)}</textarea></label><label>Minutes<textarea name="minutes" rows="3">${esc(m.minutes)}</textarea></label><label class="check"><input type="checkbox" name="published"${m.published?" checked":""}> Publish minutes to members</label><button class="btn solid">Save</button></form>`;
box.innerHTML=`<div class="panel"><h3>Schedule a meeting</h3>${form({})}</div><div class="panel"><h3>Meetings</h3>${data.map(m=>`<details><summary>${esc(m.title)} · ${when(m.meet_at)}</summary><p>Attending: ${names(m,true)}<br>Not attending: ${names(m,false)}</p>${form(m)}</details>`).join("")||"<p>None yet.</p>"}</div>`;
box.querySelectorAll("form").forEach(f=>f.onsubmit=async e=>{e.preventDefault();const b=f.querySelector("button");b.disabled=true;const d=Object.fromEntries(new FormData(f));d.published=!!d.published;const q=sb.from("meetings");const r=await(f.dataset.id?q.update(d).eq("id",f.dataset.id):q.insert(d));if(r.error){b.disabled=false;return toast(r.error.message)}toast("Saved");box.remove();meetingAdmin(sb,el,toast,who)})}
function profileView(u){const f=(k,v)=>`<div class="p-row"><span>${k}</span><b>${esc(v||"Not recorded")}</b></div>`;
return`<div class="panel"><h3>Personal details</h3>${f("Name",u.name)}${f("Member number",u.number)}${f("Registered",u.registered&&day(u.registered))}${f("ID number",u.id_number)}${f("Date of birth",u.dob&&day(u.dob))}${f("Phone",u.phone)}${f("Email",u.email)}</div>
<div class="panel"><h3>Next of kin</h3>${f("Name",u.kin)}${f("Phone",u.kin_phone)}<small>To correct any detail, contact your group officials.</small></div>
<div class="panel"><h3>Change password</h3><form id="pwForm" class="form-grid"><label>Current password<input name="old" type="password" autocomplete="current-password" required></label><label>New password (at least 8 characters)<input name="new" type="password" autocomplete="new-password" minlength="8" required></label><label>Repeat new password<input name="again" type="password" autocomplete="new-password" minlength="8" required></label><button class="btn solid">Change password</button></form></div>
<div class="panel"><h3>Security</h3><p>Lost a phone or used a shared computer?</p><button class="btn outline" id="others">Sign out other devices</button></div><p id="pwMsg" role="status"></p>`}
const topics={chairman:"Message to chairman",treasurer:"Message to treasurer",complaint:"Complaint",question:"Question",discrepancy:"Account discrepancy"};
function helpView(h){return`<div class="panel"><h3>Contacts</h3>${h.contacts.map(c=>row(esc(c.title),esc(c.name||c.email),c.phone?`<a href="tel:${esc(c.phone)}">${esc(c.phone)}</a>`:`<a href="mailto:${esc(c.email)}">Email</a>`)).join("")||"<p>No contacts recorded.</p>"}</div>
<div class="panel"><h3>Send a request</h3><form id="helpForm" class="form-grid"><label>Type<select name="kind">${Object.entries(topics).map(([k,v])=>`<option value="${k}">${v}</option>`).join("")}</select></label><label>Message<textarea name="message" rows="4" maxlength="1000" required></textarea></label><button class="btn solid">Send</button></form><small>Your group officials can read these.</small><p id="helpMsg" role="status"></p></div>
${panel("My requests",h.requests.map(r=>row(topics[r.kind],esc(r.message)+(r.reply?"<br><b>Reply:</b> "+esc(r.reply):""),esc(r.status))),"None yet.")}`}
export async function requestAdmin(sb,el,toast,who){const box=document.createElement("div");el.appendChild(box);
const{data,error}=await sb.from("member_requests").select("*,members(name,phone)").eq("status","open").order("created_at");
if(who)data?.forEach(r=>r.members??=who[r.member_id]);
if(error||!box.isConnected)return;
box.innerHTML=`<div class="panel"><h3>Member requests</h3>${data.map(r=>`<form class="form-grid" data-id="${r.id}"><p><b>${esc(r.members?.name)}</b> ${esc(r.members?.phone)} · ${topics[r.kind]}<br>${esc(r.message)}</p><label>Reply<textarea name="reply" maxlength="1000" required></textarea></label><button class="btn solid">Reply and close</button></form>`).join("")||"<p>No open requests.</p>"}</div>`;
box.querySelectorAll("form").forEach(f=>f.onsubmit=async e=>{e.preventDefault();const b=f.querySelector("button");b.disabled=true;const r=await sb.from("member_requests").update({reply:new FormData(f).get("reply"),status:"closed"}).eq("id",f.dataset.id);if(r.error){b.disabled=false;return toast(r.error.message)}toast("Reply sent");box.remove();requestAdmin(sb,el,toast,who)})}
export const loginId=v=>{const t=v.trim(),m=t.replace(/[\s+-]/g,"").match(/^(?:254|0)?([17]\d{8})$/);return m?"254"+m[1]+"@member.sunrise360developmentgroup.co.ke":t};
/* The temporary password stays on screen for 1 hour, even if the page is redrawn or reloaded. Signing out removes it. */
const TEMP="sunrise360_temp_login",HOUR=36e5;let tempTimer;
function showTemp(){clearTimeout(tempTimer);let t;try{t=JSON.parse(sessionStorage.getItem(TEMP))}catch{}
const out=document.querySelector("[data-temp]");
if(t&&Date.now()>=t.until){sessionStorage.removeItem(TEMP);t=null}
if(t)tempTimer=setTimeout(showTemp,t.until-Date.now());
if(!out)return;
if(!t||t.org!==out.dataset.temp){out.innerHTML="";return}
out.innerHTML=`${esc(t.title)}<br>Login: <b>${esc(t.login)}</b><br>Temporary password: <b>${esc(t.password)}</b><br><small>${esc(t.note)} Shown for 1 hour.</small><br><button type="button" class="btn outline">Close</button>`;
out.querySelector("button").onclick=()=>{sessionStorage.removeItem(TEMP);showTemp()}}
function keepTemp(t){sessionStorage.setItem(TEMP,JSON.stringify(t));showTemp()}
export async function memberRegister(sb,el,orgId,onSaved){const box=document.createElement("div");el.appendChild(box);
if(!box.isConnected)return;
box.innerHTML=`<div class="panel"><h3>Add member</h3><form class="form-grid"><input type="hidden" name="org_id" value="${esc(orgId)}"><label>Full name<input name="name" required></label><label>ID number<input name="id_number" inputmode="numeric" required></label><label>Mobile number<input name="phone" type="tel" required></label><label>Area<input name="area" required></label><label>Email (optional)<input name="email" type="email"></label><label class="check"><input type="checkbox" name="reset"> Reset password if this member already has a login</label><button class="btn solid">Save</button></form><p role="status" style="font-size:1.1em"></p><div data-temp="${esc(orgId)}" style="font-size:1.1em"></div></div>`;
const f=box.querySelector("form"),out=box.querySelector("[role=status]");
showTemp();
f.onsubmit=async e=>{e.preventDefault();const b=f.querySelector("button");b.disabled=true;const form=Object.fromEntries(new FormData(f));
/* The password is made here so it can be shown at once, even if the server's reply never shows */
form.password=Array.from(crypto.getRandomValues(new Uint8Array(10)),x=>"abcdefghjkmnpqrstuvwxyz23456789"[x%31]).join("")+"A7";
const temp={org:String(orgId),login:form.phone,password:form.password,until:Date.now()+HOUR,title:"Saving…",note:"Copy it. It works once the save has reached the server."};
out.textContent="";keepTemp(temp);
/* Send directly, without the Supabase library, which may be what never answers */
let r;try{const ref=new URL(supabaseConfig.url).hostname.split(".")[0],token=JSON.parse(localStorage.getItem("sb-"+ref+"-auth-token")||"null")?.access_token;
if(!token)throw new Error("Please sign out, sign in and try again.");
const stop=new AbortController(),timer=setTimeout(()=>stop.abort(),30000);
try{const h=await fetch(supabaseConfig.url+"/functions/v1/member-accounts",{method:"POST",signal:stop.signal,headers:{"Content-Type":"application/json",apikey:supabaseConfig.anonKey,Authorization:"Bearer "+token},body:JSON.stringify(form)});
r=await h.json();if(!h.ok)throw new Error(r.error||r.message||"Error "+h.status)}finally{clearTimeout(timer)}}
catch(x){console.error("member-accounts",x);b.disabled=false;
if(x.name==="AbortError")keepTemp({...temp,title:"No reply after 30 seconds.",note:"Try signing in with this password to check it."});
else{sessionStorage.removeItem(TEMP);showTemp();const live=document.querySelector("[data-temp]")?.previousElementSibling||out;live.textContent="Not saved, so no password was set: "+x.message}
return}
b.disabled=false;
keepTemp({...temp,login:r.login,password:r.password,until:Date.now()+HOUR,title:r.reset?"Password reset.":"Member saved.",note:"Copy it."});
/* f.reset is the "reset" tickbox, so call the form's own reset this way */
HTMLFormElement.prototype.reset.call(f);onSaved?.()}}
function firstPassword(sb){hideMember();document.getElementById("authView").classList.add("hidden");
const el=document.createElement("main");el.id="memberView";el.style.cssText="max-width:420px;margin:0 auto;padding:16px";
el.innerHTML=`<div class="panel"><h3>Create your permanent password</h3><form class="form-grid"><label>New password<input name="a" type="password" minlength="8" autocomplete="new-password" required></label><label>Repeat password<input name="b" type="password" minlength="8" autocomplete="new-password" required></label><button class="btn solid">Save password</button></form><p role="status"></p></div>`;
document.body.appendChild(el);
el.querySelector("form").onsubmit=async e=>{e.preventDefault();const v=new FormData(e.target),out=el.querySelector("[role=status]");if(v.get("a")!==v.get("b"))return out.textContent="The passwords do not match.";const{error}=await sb.auth.updateUser({password:v.get("a"),data:{temp:false}});if(error)return out.textContent=error.message;location.reload()}}
function savingsView(s){return`<div class="stat"><small>Total savings to date</small><strong>${kes(s.total)}</strong><small>Deductions: ${kes(s.deductions)}</small></div>
<p><button class="btn solid" id="statement">Download statement</button></p>
${panel("Missed or short contributions",missed(s).map(x=>row(MON[x.i]+" "+s.year,s.expected?"Expected "+kes(s.expected):"Nothing recorded",kes(x.v))),"None.")}
${panel("Monthly contributions "+s.year,s.months.map((v,i)=>row(MON[i],"",kes(v))),"")}
${panel("Deposits and withdrawals",s.moves.map(a=>row(a.kind==="deposit"?"Deposit":"Withdrawal",day(a.date)+note(a),kes(a.amount))),"None yet.")}
${panel("Contribution history",s.history.map(a=>row(day(a.date),"Contribution"+note(a),kes(a.amount))),"No dated entries yet.")}`}
export async function showMember(sb,opts={}){
const{data:d,error}=await sb.rpc("member_dashboard");
if(error||!d)return false;
const{data:{user:au}}=await sb.auth.getUser();
if(!opts.back&&au?.user_metadata?.temp){firstPassword(sb);return true}
const{data:s}=await sb.rpc("member_savings");
if(s)d.savings=s.total;
const{data:l}=await sb.rpc("member_loans");
const{data:p}=await sb.rpc("member_payment_info");
const{data:n}=await sb.rpc("member_announcements");
const{data:mt}=await sb.rpc("member_meetings");
const{data:u}=await sb.rpc("member_profile");
const{data:h}=await sb.rpc("member_support");
hideMember();
document.getElementById("authView").classList.add("hidden");
document.getElementById("appView").classList.add("hidden");
const card=(label,value,note="")=>`<div class="stat"><small>${label}</small><strong>${value}</strong><small>${note}</small></div>`;
const el=document.createElement("main");el.id="memberView";
el.style.cssText="max-width:720px;margin:0 auto;padding:16px";
const ic={save:"M3 7h15v4M3 7v12h18v-8H5a2 2 0 010-4l11-3v3M16 15h2",loan:"M3 17h4l5 2 8-4M7 17v-4h4l3 2M15 3v8M18 5h-5l4 4h-5",doc:"M6 3h9l4 4v14H6zM9 11h7M9 15h7",news:"M3 10v4h4l9 5V5l-9 5zM19 9v6",meet:"M4 5h16v16H4zM4 10h16M8 3v4M16 3v4",me:"M12 12a4 4 0 100-8 4 4 0 000 8zM4 21c1-8 15-8 16 0",help:"M4 14v-2a8 8 0 0116 0v2M4 14h4v5H4zM16 14h4v5h-4z",pay:"M3 6h18v12H3zM3 10h18",home:"M3 11l9-8 9 8M6 10v11h12V10"};
const svg=n=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${ic[n]}"/></svg>`;
const tile=(tab,icon,color,title,sub)=>`<button type="button" class="mt" ${tab?`data-tab="${tab}"`:"data-statement"}><i style="background:${color}">${svg(icon)}</i><span><b>${title}</b><small>${sub}</small></span><em>›</em></button>`;
const brand=await getBrand(sb,d.chama),own=brand.founder,contact=own?document.querySelector(".lh-contact")?.outerHTML||"":"";
const head=own?`<img src="assets/sunrise360-logo.png" alt=""><div class="mb"><b>SUNRISE 360</b><span>DEVELOPMENT GROUP</span><small>TOGETHER WE GROW</small></div>${contact}`:brand.letterhead?`<img src="${brand.letterhead}" alt="${esc(d.chama)}" style="width:100%;height:auto;max-height:200px">`:`${brand.logo?`<img src="${brand.logo}" alt="">`:""}<div class="mb"><b>${esc(d.chama)}</b><small>${esc(brand.tagline)}</small><small>${esc(brand.contact[0])}</small></div>`;
const seen=au?.last_sign_in_at?new Date(au.last_sign_in_at).toLocaleString("en-KE",{dateStyle:"medium",timeStyle:"short"}):"";
el.innerHTML=`<style>
body{background:#f4f7fc}#memberView{color:#08245c;padding-bottom:100px!important}
.mh{display:flex;flex-wrap:wrap;align-items:center;gap:12px;background:#fff;padding:12px;border-bottom:6px solid #f7b90b;box-shadow:0 4px 0 #08245c;margin-bottom:18px}.mh img{width:72px;height:72px;object-fit:contain}
.mb{display:flex;flex-direction:column}.mb b{font-size:24px}.mb span{color:#c4142d;font-weight:700}.mb small{font-weight:700}.mh .lh-contact{margin-left:auto}
.mw{display:flex;justify-content:space-between;align-items:center;gap:10px}.mw h2{margin:0;font-size:30px;color:#08245c}
.mc{display:flex;flex-wrap:wrap;justify-content:space-between;gap:14px;background:#08245c;color:#fff;border-radius:16px;padding:18px;margin:14px 0}.mc strong{display:block;font-size:30px}.mc button{background:none;border:1px solid #fff;color:#fff;border-radius:10px;padding:8px 14px;margin-top:8px}
.mg{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:10px;margin-bottom:14px}.mt{display:flex;align-items:center;gap:12px;text-align:left;background:#fff;border:0;border-radius:16px;padding:14px;color:#08245c;box-shadow:0 2px 8px #08245c1f}.mt i{width:48px;height:48px;flex:none;border-radius:50%;display:grid;place-items:center;color:#fff}.mt svg{width:24px;height:24px}.mt span{flex:1}.mt b,.mt small{display:block}.mt em{font-style:normal;font-size:28px}
.mr{background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 2px 8px #08245c1f}.mr header{display:flex;justify-content:space-between;background:#08245c;color:#fff;padding:12px 14px}.mr header button{background:none;border:0;color:#f7b90b;font-weight:700}.mr .p-row{padding:10px 14px}
.wave{margin:18px -16px 0}.wave svg{display:block;width:100%;height:44px}.wave p{margin:0;padding:0 0 14px;background:#08245c;color:#fff;text-align:center;font:italic 700 20px Georgia,serif}
.mn{position:fixed;left:0;right:0;bottom:0;z-index:20;display:flex;background:#08245c;padding:6px 6px calc(6px + env(safe-area-inset-bottom,0px))}.mn button{flex:1;background:none;border:0;color:#fff;border-radius:18px;padding:6px 0;font-size:12px}.mn svg{display:block;width:22px;height:22px;margin:0 auto 2px}.mn .on{background:#f7b90b;color:#08245c;font-weight:700}
${own?"":`body{background:#f1f6f3}#memberView{color:#0b3d24}
.mh{background:#08522f;color:#fff;border:0;border-bottom:4px solid #e3b62f;box-shadow:none;border-radius:14px;padding:20px}.mw h2{color:#08522f}
.gs{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px;margin:14px 0}.gs div{border-radius:14px;padding:16px;color:#fff;background:#08522f}.gs strong{display:block;font-size:24px;margin:8px 0}.gs .y{background:#e3b62f;color:#2b2200}.gs .r{background:#b33626}
.mt{color:#0b3d24}.mt i{background:#08522f!important}.mr header,.mn{background:#08522f}.mr header button{color:#f5cf55}.mn .on{background:#fff;color:#08522f}
@media(min-width:900px){#memberView{margin-left:220px!important;padding-bottom:24px!important}.mn{right:auto;top:0;width:200px;flex-direction:column;justify-content:flex-start;gap:6px;padding:24px 10px}.mn button{flex:none;display:flex;gap:10px;align-items:center;padding:12px;font-size:14px}.mn svg{margin:0}}`}
${!own&&brand.logo?`body::before{content:"";position:fixed;inset:0;z-index:-1;background:url(${brand.logo}) center/70% auto no-repeat;opacity:.09}`:""}
${own?`#memberView{padding-bottom:calc(175px + env(safe-area-inset-bottom,0px))!important}
body::before{content:"";position:fixed;inset:0;z-index:-1;background:url(assets/sunrise360-logo.png) center/70% auto no-repeat;opacity:.07}
.mn.sun{flex-wrap:wrap;background:#101233;padding-top:0;padding-left:0;padding-right:0}.mn.sun .on{color:#101233;background:#e0ac10}
.brand{flex-basis:100%;margin-top:-30px;pointer-events:none}.mn .brand svg{display:block;width:100%;height:44px;margin:0}
.brand p{display:flex;align-items:center;justify-content:center;gap:12px;margin:-1px 0 0;padding:0 16px 6px;background:#171a45;font:italic 700 19px Georgia,serif}
.brand p::before,.brand p::after{content:"";width:60px;height:2px;background:#9c2f62}`:""}
</style><div class="mh">${head}</div>
<div class="mw"><div><b>Welcome back,</b><h2>${esc(d.name)}</h2><i>Your group account overview</i></div><div>${opts.back?`<button type="button" class="btn solid" id="memberBack">← ${esc(opts.backLabel)}</button> `:""}${opts.back?"":'<button class="btn outline" id="memberOut">Sign out</button>'}</div></div>
${seen?`<small>Signed in: ${seen}</small>`:""}
${(n||[]).filter(a=>a.kind==="emergency").slice(0,1).map(notice).join("")}<div id="tabHome">
${own?`<div class="mc"><div>Total savings<strong>${kes(d.savings)}</strong><small>Contributions: ${kes(d.contributions)} · Loan: ${kes(d.loan)}</small></div><div><small>Next contribution due</small><br><b>${d.due_date?day(d.due_date):"Not set"}</b><br><button type="button" data-statement>View statement</button></div></div>`:`<div class="gs"><div>Total savings<strong>${kes(d.savings)}</strong>After deductions</div><div class="y">Next contribution<strong>${d.due_date?day(d.due_date):"Not set"}</strong>${d.due_amount?kes(d.due_amount):""}</div><div>Contributions<strong>${kes(d.contributions)}</strong>To date</div><div class="r">Outstanding loan<strong>${kes(d.loan)}</strong>Balance</div></div>`}
<div class="mg">${tile("save","save","#14913a","My Savings","View your savings details")}${tile("loan","loan","#0a7cf0","My Loans","Check loan status and apply")}${tile("","doc","#6b1fb1","Statement","Download your savings statement")}${tile("news","news","#f59e0b","Announcements","Latest group updates")}${tile("meet","meet","#0e9594","Meetings & Events","Upcoming meetings")}${tile("me","me","#14913a","My Profile","View your details")}${tile("help","help","#08245c","Help & Support","Get assistance")}${tile("pay","pay","#6b1fb1","Payments","Submit and follow payments")}</div>
<div class="mr"><header><b>Recent transactions</b><button type="button" data-tab="save">See all →</button></header>${d.activity.length?d.activity.map(a=>`<div class="p-row"><span><b>${esc(a.type)}</b><small>${day(a.date)}${a.note?" · "+esc(a.note):""}</small></span><b style="color:${a.type==="Contribution"?"#0a6b2b":"#08245c"}">${a.type==="Contribution"?"+":""}${kes(a.amount)}</b></div>`).join(""):'<p style="padding:0 14px">No activity yet.</p>'}</div>
</div><div id="tabSave" hidden>${s?savingsView(s):"<p>Savings are not available yet.</p>"}</div><div id="tabLoan" hidden>${l?loansView(l):"<p>Loans are not available yet.</p>"}</div><div id="tabPay" hidden>${p?payView(p):"<p>Payments are not available yet.</p>"}</div><div id="tabNews" hidden>${n?newsView(n):"<p>Announcements are not available yet.</p>"}</div><div id="tabMeet" hidden>${mt?meetView(mt):"<p>Meetings are not available yet.</p>"}</div><div id="tabMe" hidden>${u?profileView(u):"<p>Your profile is not available yet.</p>"}</div><div id="tabHelp" hidden>${h?helpView(h):"<p>Help is not available yet.</p>"}</div><nav class="mn${own?" sun":""}">${own?'<div class="brand"><svg viewBox="0 0 400 44" preserveAspectRatio="none"><path fill="#171a45" d="M0 2C80 22 170 32 250 30C310 28 360 16 400 0V44H0z"/><path fill="none" stroke="#e0ac10" stroke-width="3" d="M0 3C80 24 170 34 260 33C310 32 360 24 400 18"/></svg><p>Together We Grow</p></div>':""}${[["home","home","Home"],["save","save","Savings"],["loan","loan","Loans"],["meet","meet","Meetings"],["me","me","Profile"]].map(([t,i,l])=>`<button type="button" data-tab="${t}"${t==="home"?' class="on"':""}>${svg(i)}${l}</button>`).join("")}</nav>`;
document.body.appendChild(el);
withdrawPanel(sb,el.querySelector("#tabSave"));
goalsPanel(sb,el.querySelector("#tabSave"));
minutesPanel(sb,el.querySelector("#tabMeet"),()=>{},"member");eventsPanel(sb,el.querySelector("#tabMeet"),()=>{},"member");electionsPanel(sb,el.querySelector("#tabMeet"),()=>{},"member");
el.querySelectorAll("[data-statement]").forEach(b=>b.onclick=()=>el.querySelector("#statement")?.click());
el.querySelectorAll("[data-tab]").forEach(b=>b.addEventListener("click",()=>{el.querySelectorAll(".mn button").forEach(x=>x.classList.toggle("on",x.dataset.tab===b.dataset.tab));scrollTo(0,0)}));
if(opts.back)el.querySelector("#memberBack").onclick=opts.back;
if(!opts.back)el.querySelector("#memberOut").onclick=async()=>{sessionStorage.removeItem("sunrise360_my_membership");await sb.auth.signOut();location.reload()};
el.querySelectorAll("[data-tab]").forEach(b=>b.onclick=()=>{el.querySelector("#tabHome").hidden=b.dataset.tab!=="home";el.querySelector("#tabSave").hidden=b.dataset.tab!=="save";el.querySelector("#tabLoan").hidden=b.dataset.tab!=="loan";el.querySelector("#tabPay").hidden=b.dataset.tab!=="pay";el.querySelector("#tabNews").hidden=b.dataset.tab!=="news";el.querySelector("#tabMeet").hidden=b.dataset.tab!=="meet";el.querySelector("#tabMe").hidden=b.dataset.tab!=="me";el.querySelector("#tabHelp").hidden=b.dataset.tab!=="help"});
if(h){const f=el.querySelector("#helpForm");f.onsubmit=async e=>{e.preventDefault();const b=f.querySelector("button");b.disabled=true;const v=new FormData(f);const{error}=await sb.rpc("member_request",{p_kind:v.get("kind"),p_message:v.get("message")});b.disabled=false;if(!error)f.reset();el.querySelector("#helpMsg").textContent=error?error.message:"Sent. Replies appear here after you reopen the app."}}
if(u){const msg=t=>el.querySelector("#pwMsg").textContent=t,f=el.querySelector("#pwForm");
f.onsubmit=async e=>{e.preventDefault();const v=new FormData(f);if(v.get("new")!==v.get("again"))return msg("The new passwords do not match.");const b=f.querySelector("button");b.disabled=true;let r=await sb.auth.signInWithPassword({email:u.email,password:v.get("old")});if(r.error){b.disabled=false;return msg("Current password is wrong, or there is no connection.")}r=await sb.auth.updateUser({password:v.get("new")});b.disabled=false;if(r.error)return msg(r.error.message);f.reset();msg("Password changed.")};
el.querySelector("#others").onclick=async()=>{const{error}=await sb.auth.signOut({scope:"others"});msg(error?error.message:"Other devices have been signed out. It can take up to an hour to apply.")}}
el.querySelectorAll("[data-rsvp]").forEach(b=>b.onclick=async()=>{const id=b.dataset.rsvp,yes=!!b.dataset.yes;const{error}=await sb.rpc("member_rsvp",{p_meeting:id,p_attending:yes});if(error)return alert(error.message);el.querySelectorAll(`[data-rsvp="${id}"]`).forEach(x=>x.className="btn "+(!!x.dataset.yes===yes?"solid":"outline"))});
if(p){const send=f=>f.onsubmit=async e=>{e.preventDefault();const b=f.querySelector("button");b.disabled=true;const v=new FormData(f);const{error}=await sb.rpc("member_submit_payment",{p_purpose:v.get("purpose")||"issue",p_amount:Number(v.get("amount")),p_code:v.get("code")||"",p_date:v.get("date"),p_note:v.get("note")||""});if(!error)return location.reload();el.querySelector("#payMsg").textContent=error.message;b.disabled=false};send(el.querySelector("#payForm"));send(el.querySelector("#issueForm"))}
if(l){el.querySelector("#loanStatement").onclick=()=>loanStatement(sb,l).catch(e=>alert("Statement failed: "+e.message));const f=el.querySelector("#loanForm");if(f)f.onsubmit=async e=>{e.preventDefault();const b=f.querySelector("button");b.disabled=true;const v=new FormData(f);const{error}=await sb.rpc("member_apply_loan",{p_amount:Number(v.get("amount")),p_months:Number(v.get("months")),p_purpose:v.get("purpose")});if(!error)return location.reload();el.querySelector("#loanMsg").textContent=error.message;b.disabled=false}}
if(s)el.querySelector("#statement").onclick=()=>statement(sb,s).catch(e=>alert("Statement failed: "+e.message));
return true}
