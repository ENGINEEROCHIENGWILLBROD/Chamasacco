import{applyBrand,clearBrand,brandForm}from"./brand.js";
import{renderClear}from"./clear.js";
import{membershipNav,membershipOff,forgetMembership,officerApprovals,leaderUnlock}from"./officer.js";
import{showMember,hideMember,loanRequests,paymentRequests,announcementAdmin,meetingAdmin,requestAdmin,memberRegister,loginId}from"./member.js";
import{supabaseConfig}from"./supabase-config.js";
import{minutesPanel}from"./minutes.js";
import{loanApprovals}from"./loans.js";
import{treasurerOn,treasurerRender}from"./treasurer.js";
import{reportsPanel}from"./reports.js";
import{attendancePanel}from"./attendance.js";
import{electionsPanel}from"./elections.js";
import{eventsPanel,auditPanel}from"./events.js";
import{recordsPanel}from"./records.js";
import{secretaryOn,secretaryOff,secretaryRender}from"./secretary.js";
const $=id=>document.getElementById(id);
const MONTHS=["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const pages={dashboard:"Dashboard",members:"Members",contributions:"Contributions",loans:"Loans",transactions:"Transactions",reports:"Reports",users:"Users",orgs:"Groups & Saccos",chairmen:"Client accounts",subs:"Subscriptions & Plans",sms:"SMS Credits",security:"Security & Access",logs:"Activity Logs",notices:"Notifications",support:"Support",profile:"My Profile",register:"Client Registration",usage:"Usage & Monitoring",settings:"Settings"};
let sb=null,user=null,demo=false,active="dashboard",memberFilter="all",memberQuery="";
let records={members:[],contributions:[],loans:[],transactions:[]};
const money=n=>"KES "+Number(n||0).toLocaleString("en-KE",{maximumFractionDigits:2});
const fmt=n=>n?Number(n).toLocaleString("en-KE",{maximumFractionDigits:2}):"-";
const toNum=v=>{if(typeof v==="number")return isFinite(v)?v:0;const n=parseFloat(String(v??"").replace(/[^0-9.\-]/g,""));return isFinite(n)?n:0};
function toast(s){$("toast").textContent=s;$("toast").classList.add("show");setTimeout(()=>$("toast").classList.remove("show"),2800)}
function esc(s){return String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
function sum(a){return a.reduce((n,x)=>n+Number(x.amount||0),0)}
function saveLocal(){localStorage.setItem("sunrise360_demo",JSON.stringify(records))}

/* ---------- Members: data helpers ---------- */
function blankMember(){return{name:"",phone:"",kin:"",kinPhone:"",months:Array(12).fill(0),depositDed:0,interestDed:0,loan:0,settled:""}}
function norm(m){const b=blankMember();const o={...b,...m};o.months=Array.from({length:12},(_,i)=>toNum((m.months||[])[i]));o.depositDed=toNum(o.depositDed);o.interestDed=toNum(o.interestDed);o.loan=toNum(o.loan);o.settled=String(o.settled||"");return o}
/* `months` always holds 2026. Later years are kept in `years`, e.g. {"2027":[12 amounts]} */
const BASE_YEAR=2026,thisYear=()=>Math.max(BASE_YEAR,new Date().getFullYear());
let memberYear=thisYear();
const yearMonths=(m,y)=>Array.from({length:12},(_,i)=>toNum(((y===BASE_YEAR?m.months:(m.years||{})[y])||[])[i]));
const withYear=(data,old,y)=>{if(y===BASE_YEAR)return data;const{months,...rest}=data;return{...rest,years:{...(old?.years||{}),[y]:months}}};
const addUp=a=>a.reduce((n,v)=>n+toNum(v),0);
const monthsSum=m=>addUp(m.months)+Object.values(m.years||{}).reduce((n,a)=>n+addUp(a),0);
const memberTotal=m=>Math.max(0,monthsSum(m)-m.depositDed-m.interestDed);
const members=()=>records.members.map(norm);
const totalContrib=()=>members().reduce((n,m)=>n+memberTotal(m),0)+sum(records.contributions);

/* Counts this app's requests to Supabase for the usage screen */
const usageKey="sunrise360_usage";
function addUsage(req,fail){try{const u=JSON.parse(localStorage.getItem(usageKey)||"[0,0]");localStorage.setItem(usageKey,JSON.stringify([u[0]+req,u[1]+fail]))}catch{}}
async function trackedFetch(input,init){
if(String(input?.url||input).includes("/rpc/log_usage"))return fetch(input,init);
try{const r=await fetch(input,init);addUsage(1,r.ok?0:1);return r}catch(e){addUsage(1,1);throw e}}
async function flushUsage(){if(!sb||!user||demo)return;try{const[r,f]=JSON.parse(localStorage.getItem(usageKey)||"[0,0]");if(!r)return;const{error}=await sb.rpc("log_usage",{p_requests:r,p_failed:f});if(!error)addUsage(-r,-f)}catch{}}
async function initSupabase(){const{url,anonKey}=supabaseConfig;if(!url||url.startsWith("PASTE_")||anonKey.startsWith("PASTE_"))return;try{const{createClient}=await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm");/* The browser lock can stick and leave requests waiting for ever, so run without it */
sb=createClient(url,anonKey,{global:{fetch:trackedFetch},auth:{lock:(name,wait,fn)=>fn()}});setInterval(flushUsage,60000);sb.auth.onAuthStateChange((_event,session)=>setTimeout(()=>{if(demo)return;const u=session?.user||null;if(u){if(user?.id!==u.id){user=u;enter().catch(err=>{console.error(err);user=null;toast("Could not open the app: "+err.message)})}}else showLogin()},0))}catch(e){console.error(e);toast("Could not connect. Check your internet, or use the demo preview.")}}initSupabase();

/* A mobile number first tries the phone login; if the account was made with an email, look that email up (needs supabase/phone-login.sql) */
async function signIn(typed,password){const email=loginId(typed),first=await sb.auth.signInWithPassword({email,password});
if(!first.error||typed.includes("@")||email===typed.trim()||!/invalid login/i.test(first.error.message))return first;
const{data}=await sb.rpc("phone_login_email",{p_phone:typed,p_password:password});
return data?sb.auth.signInWithPassword({email:data,password}):first}
$("loginForm").onsubmit=async e=>{e.preventDefault();if(!sb)return toast("The service is not connected. Contact the administrator.");demo=false;const btn=e.target.querySelector("button");btn.disabled=true;btn.textContent="Signing in…";try{const{error}=await Promise.race([signIn($("email").value,$("password").value),new Promise((_,no)=>setTimeout(()=>no(new Error("No reply after 30 seconds. Check your internet, close the app and try again.")),30000))]);if(error){if(/invalid login/i.test(error.message))sb.rpc("log_failed_login",{p_email:$("email").value}).then(()=>{},()=>{});throw error}sb.rpc("record_login",{p_device:/Electron/.test(navigator.userAgent)?"Windows app":/Android/.test(navigator.userAgent)?"Android":"Web browser"}).then(()=>{},()=>{})}catch(x){toast(x.message)}finally{btn.disabled=false;btn.textContent="Sign in"}};
$("demoBtn").onclick=()=>{localStorage.setItem("sunrise360_wasDemo","1");demo=true;user={email:"Demo administrator"};showApp()};
$("logoutBtn").onclick=async()=>{forgetMembership();localStorage.removeItem("sunrise360_wasDemo");if(sb&&!demo)await sb.auth.signOut();demo=false;showLogin()};
$("menuBtn").onclick=()=>$("sidebar").classList.toggle("open");
$("mainNav").onclick=e=>{let b=e.target.closest("[data-page]");if(!b)return;active=b.dataset.page;document.querySelectorAll(".nav-item").forEach(x=>x.classList.toggle("active",x===b));$("sidebar").classList.remove("open");render()};
$("closeModal").onclick=closeModal;
function closeModal(){$("modal").classList.add("hidden")}
function showModal(title,html,wide){$("modalTitle").textContent=title;$("recordForm").innerHTML=html;$("recordForm").onsubmit=null;$("modal").querySelector(".modal-card").classList.toggle("wide",!!wide);$("modal").classList.remove("hidden")}

/* ---------- Roles and first sign-in ---------- */
const SUPERAPP=new URLSearchParams(location.search).get("app")==="superadmin";
if(SUPERAPP){document.title="Groups & Saccos Super Admin";$("authView").classList.add("superapp");const i=$("authView").querySelector(".brand-logo");i.src="assets/superadmin-logo.png";i.alt="Groups & Saccos Super Admin"}
let config={};
/* Super admin menu: order, labels and icons */
const icons={clear:'<path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6"/>',dashboard:'<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>',
orgs:'<path d="M4 21V4h9v17M13 10h7v11M2 21h20M7 8h3M7 12h3M7 16h3"/>',register:'<circle cx="10" cy="7" r="4"/><path d="M3 21a7 7 0 0 1 11-5.7M19 14v6M16 17h6"/>',
sms:'<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',chairmen:'<circle cx="9" cy="8" r="4"/><path d="M2 21a7 7 0 0 1 14 0M16 4a4 4 0 0 1 0 8M18 15a7 7 0 0 1 4 6"/>',subs:'<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20M16 15h2"/>',
usage:'<path d="M3 21h18M5 17v-3M10 17v-6M15 17v-4M19 17v-8M4 11l6-5 5 3 6-6"/>',security:'<path d="M12 3l8 3v6c0 5-3.500 8-8 9-4.500-1-8-4-8-9V6z"/><path d="M8.500 12l2.500 2.500 4.500-5"/>',
logs:'<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 2h6v4H9zM9 11h6M9 15h6"/>',notices:'<path d="M6 16V10a6 6 0 0 1 12 0v6l2 2H4zM10 21h4"/>',
support:'<path d="M4 14v-2a8 8 0 0 1 16 0v2M4 14h3v5H5a1 1 0 0 1-1-1zM20 14h-3v5h2a1 1 0 0 0 1-1zM17 19c0 2-2 2-4 2"/>',
settings:'<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/><circle cx="12" cy="12" r="7"/>',
profile:'<circle cx="12" cy="12" r="10"/><circle cx="12" cy="10" r="3.500"/><path d="M6 19a7 7 0 0 1 12 0"/>',out:'<path d="M14 4H5v16h9M10 12h11M17 8l4 4-4 4"/>'};
const svg=k=>`<svg class="nav-ico" viewBox="0 0 24 24">${icons[k]}</svg>`;
const superMenu=[["dashboard","Dashboard"],["orgs","Groups & Saccos"],["register","Client Registration"],["chairmen","Client Accounts"],["subs","Subscriptions & Plans"],["sms","SMS Credits"],["usage","Platform Monitoring"],["security","Security & Access Control"],["logs","Activity & Audit Logs"],["clear","Clear Group Data"],["notices","Notifications"],["support","Support Center"],["settings","System Configuration"],["profile","Super Admin Profile"]];
let plainMenu;
function arrangeMenu(boss){const nav=$("mainNav"),out=$("logoutBtn");
if(!plainMenu)plainMenu={items:[...nav.children].map(b=>[b,b.innerHTML]),out:out.innerHTML,titles:{...pages}};
if(boss){for(const[key,label]of superMenu){const b=nav.querySelector(`[data-page="${key}"]`);b.innerHTML=`${svg(key)}<span>${esc(label)}</span>`;pages[key]=label;nav.append(b)}out.innerHTML=`${svg("out")}<span>Sign Out</span>`}
else{for(const[b,html]of plainMenu.items){b.innerHTML=html;nav.append(b)}out.innerHTML=plainMenu.out;Object.assign(pages,plainMenu.titles)}}
async function loadConfig(){if(!sb)return;const{data,error}=await sb.rpc("platform_config");if(!error&&data)config=data;
if(typeof SUPERAPP!=="undefined"&&SUPERAPP&&config.logo)$("authView").querySelector(".brand-logo").src=config.logo}
function setBrand(boss){
const logo=boss?(config.logo||"assets/superadmin-logo.png"):"assets/sunrise360-logo.png";
document.querySelectorAll(".side-brand img,.lh-brand img").forEach(i=>{i.src=logo;i.alt=boss?"Groups & Saccos Super Admin":"Sunrise 360 Development Group"});
document.querySelector(".side-brand b").textContent=boss?(config.name||"Groups & Saccos"):"Sunrise 360";
document.querySelector(".side-brand small").textContent=boss?"Super Admin Control Panel":"Group Management";
document.querySelector(".owner-badge")?.remove();if(boss)document.querySelector(".side-brand").insertAdjacentHTML("beforeend",'<span class="owner-badge">Owner</span>');
$("appView").classList.toggle("superadmin",boss);if(boss&&config.logo)$("appView").style.setProperty("--mark",`url("${config.logo}")`);else $("appView").style.removeProperty("--mark");
for(const p of ["members","contributions","loans","transactions","reports"])document.querySelector(`[data-page="${p}"]`).classList.toggle("hidden",boss);
document.querySelector(".topbar small").textContent=boss?"Platform Control":"Sunrise 360 Development Group"}

/* ---------- Super admin: platform dashboard ---------- */
async function renderPlatform(el){
el.innerHTML=`<div class="page-head"><div><h2>Platform Overview</h2><p>All Groups &amp; Saccos on the platform</p></div><button class="btn outline" id="refreshStats">↻ Refresh</button></div><div id="platform"><div class="panel">Loading…</div></div>`;
$("refreshStats").onclick=()=>render();
const box=$("platform"),t0=Date.now();
const[stats,accounts]=await Promise.all([sb.rpc("platform_stats"),adminCall({action:"list"}).then(()=>true,()=>false)]);
if(!box.isConnected)return;
const d=stats.data,ms=Date.now()-t0;
const card=(icon,tone,label,value,note)=>`<div class="stat"><i class="ico ${tone}">${icon}</i><strong>${value}</strong><small>${label}</small><em>${note||""}</em></div>`;
const list=(title,rows)=>`<div class="panel"><h3>${title}</h3>${rows.length?rows.map(r=>`<div class="p-row"><span><b>${esc(r.name)}</b><small>${r.kind==="sacco"?"Sacco":"Group"}</small></span><small>${r.at?new Date(r.at).toLocaleDateString("en-GB",{day:"numeric",month:"short",year:"numeric"}):"—"}</small></div>`).join(""):'<p class="p-none">None yet</p>'}</div>`;
const health=(label,ok,note)=>`<div class="p-row"><span><i class="dot ${ok?"ok":"bad"}"></i>${label}</span><small>${note}</small></div>`;
const healthPanel=`<div class="panel"><h3>System health</h3>${health("Internet",navigator.onLine,navigator.onLine?"Connected":"Offline")}${health("Database",!!d,d?"Connected · "+ms+" ms":"Not responding")}${health("Account service",accounts,accounts?"Connected":"Not responding")}<div class="p-row"><span>App version</span><small>${esc(window.SUNRISE_VERSION||"—")}</small></div></div>`;
if(!d){box.innerHTML=`<div class="panel"><b>Could not load platform figures.</b><p class="p-none">${stats.error?.code==="PGRST202"?"This section is not set up yet.":esc(stats.error?.message||"")}</p></div>${healthPanel}`;return}
const max=Math.max(1,...d.monthly.map(m=>m.n));
box.innerHTML=`<div class="stats">${card("▦","c1","Total Groups & Saccos",d.total)}${card("✓","c2","Active",d.active)}${card("⏸","c4","Suspended accounts",d.suspended)}${card("…","c3","Pending registrations",d.pending)}${card("★","c3","Client administrators",d.admins)}${card("♙","c1","Registered users",d.admins+d.members,d.admins+" admins · "+d.members+" members")}${card("＋","c2","New registrations",d.new30,"Last 30 days")}</div>
<div class="p-grid"><div class="panel"><h3>Platform activity</h3><p class="p-none">Group &amp; Sacco registrations, last 6 months</p><div class="bars">${d.monthly.map(m=>`<div><b>${m.n}</b><i style="height:${Math.round(m.n/max*120)+3}px"></i><small>${esc(m.month)}</small></div>`).join("")}</div></div>${healthPanel}</div>
<div class="p-grid three">${list("Newest registrations",d.newest)}${list("Recently activated",d.activated)}${list("Recently suspended",d.stopped)}</div>`}
function setRole(r){window.SUNRISE_ROLE=r;$("navUsers").classList.toggle("hidden",r!=="chairman");setBrand(r==="super_admin");$("navChairmen").classList.toggle("hidden",r!=="super_admin");$("navOrgs").classList.toggle("hidden",r!=="super_admin");$("navSubs").classList.toggle("hidden",r!=="super_admin");$("navSms").classList.toggle("hidden",r!=="super_admin");$("navUsage").classList.toggle("hidden",r!=="super_admin");$("navSecurity").classList.toggle("hidden",r!=="super_admin");$("navLogs").classList.toggle("hidden",r!=="super_admin");$("navNotices").classList.toggle("hidden",r!=="super_admin");$("navProfile").classList.toggle("hidden",r!=="super_admin");$("navRegister").classList.toggle("hidden",r!=="super_admin");$("navClear").classList.toggle("hidden",r!=="super_admin");arrangeMenu(r==="super_admin")}
function setOrg(me){window.ORG_NAME=me.org_name||"";const other=me.role==="chairman"&&!!me.org_name&&!me.is_founder;$("appView").classList.toggle("otherorg",other);if(other){document.querySelector(".side-brand b").textContent=me.org_name}}
function showLogin(){sessionStorage.removeItem("sunrise360_temp_login");clearBrand();secretaryOff();membershipOff();hideMember();stopSync();document.getElementById("noticeArea")?.remove();document.getElementById("mfaForm").classList.add("hidden");document.getElementById("appView").classList.remove("otherorg");$("sidebar").classList.remove("open");user=null;setRole(null);active="dashboard";records={members:[],contributions:[],loans:[],transactions:[]};closeModal();document.querySelectorAll(".nav-item").forEach(x=>x.classList.toggle("active",x.dataset.page===active));$("loginForm").reset();$("newPassForm").reset();$("newPassForm").classList.add("hidden");$("profileForm").classList.add("hidden");$("loginForm").classList.remove("hidden");$("appView").classList.add("hidden");$("authView").classList.remove("hidden")}
const MAINTENANCE_TEXT="The system is under maintenance. Please try again later.";
/* true or false; null when it could not be checked */
async function maintenanceOn(){const[mine,cfg]=await Promise.all([sb.rpc("my_maintenance"),sb.rpc("platform_config")]);
if(mine.data===true)return true;
if(cfg.data?.maintenance){const{data}=await sb.rpc("my_access"),me=Array.isArray(data)?data[0]:data;if(me?.role!=="super_admin")return true}
return mine.error||cfg.error?null:false}
async function underMaintenance(){if(!sb||demo||!user||document.getElementById("blockScreen"))return false;const id=user.id;
if(await maintenanceOn()!==true||user?.id!==id)return false;
const{data}=await sb.rpc("platform_config");await blockClient(data?.maintenance_message||MAINTENANCE_TEXT);return true}
/* Keep the person signed in, and let them back in by itself when maintenance ends */
function holdForMaintenance(reason){if(document.getElementById("blockScreen"))return;stopSync();
const s=document.createElement("div");s.id="blockScreen";s.setAttribute("role","alertdialog");
s.innerHTML=`<div class="block-sign">⛔</div><h1>MAINTENANCE</h1><p>${esc(reason)}</p><p class="block-ask">Please wait. You will be let back in automatically.</p><button type="button">Sign out</button>`;
const timer=setInterval(async()=>{try{if(await maintenanceOn()===false){clearInterval(timer);location.reload()}}catch(e){console.warn(e)}},10000);
s.querySelector("button").onclick=async()=>{clearInterval(timer);await sb.auth.signOut();location.reload()};
document.body.append(s)}
setInterval(()=>{if(!document.hidden)underMaintenance().catch(console.warn)},20000);
async function enter(){
const aal=(await sb.auth.mfa?.getAuthenticatorAssuranceLevel())?.data;
if(aal&&aal.nextLevel==="aal2"&&aal.currentLevel!=="aal2"){$("appView").classList.add("hidden");$("authView").classList.remove("hidden");$("loginForm").classList.add("hidden");$("mfaForm").classList.remove("hidden");return}
$("mfaForm").classList.add("hidden");$("loginForm").classList.remove("hidden");
if(await underMaintenance())return;
const id=user.id,key="sunrise360_role_"+id;
const{data,error}=await sb.rpc("my_access");
if(user?.id!==id)return;
let me=data?.[0];
if(error){const c=localStorage.getItem(key);me={role:c,must_change_password:false};if(error.code==="PGRST202")toast("Super admin setup is not finished.")}
else if(!me){if(!SUPERAPP&&await showMember(sb))return;toast("This account has no access. Contact the super admin.");await sb.auth.signOut();return}
else localStorage.setItem(key,me.role);
if(SUPERAPP&&me.role!=="super_admin"){toast("This app is for the super admin only.");await sb.auth.signOut();showLogin();return}
if(me.role==="chairman"&&me.org_status!==undefined&&me.org_status!=="active"){toast(me.org_status?"Your organization is "+me.org_status+". Contact the super admin.":"No organization is assigned to you. Contact the super admin.");await sb.auth.signOut();showLogin();return}
if(me.role==="chairman"){const{data:state}=await sb.rpc("chama_sync");if(user?.id!==id)return;if(state?.blocked){await blockClient(state.blocked);return}}
document.getElementById("blockScreen")?.remove();
if(me.role==="chairman"){const{data:locked}=await sb.rpc("is_locked");if(locked===true){toast("The platform is temporarily locked. Please try again later.");await sb.auth.signOut();showLogin();return}}
await loadConfig();
if(me.role==="chairman"&&config.maintenance){toast(config.maintenance_message||"The system is under maintenance. Please try again later.");await sb.auth.signOut();showLogin();return}
if(me.suspended){toast("Your account is suspended. Contact the super admin.");await sb.auth.signOut();showLogin();return}
if(me.temp_expired){toast("Your temporary password has expired. Ask the super admin for a new one.");await sb.auth.signOut();showLogin();return}
if(me.must_change_password){$("appView").classList.add("hidden");$("authView").classList.remove("hidden");$("loginForm").classList.add("hidden");$("newPassForm").classList.remove("hidden");return}
if(me.role==="chairman"&&me.profile_done===false){$("appView").classList.add("hidden");$("authView").classList.remove("hidden");$("loginForm").classList.add("hidden");$("profileForm").classList.remove("hidden");$("profName").value=me.full_name||"";$("profPhone").value=me.phone||"";return}
$("profileForm").classList.add("hidden");$("loginForm").classList.remove("hidden");setRole(me.role);setOrg(me);if(me.role!=="super_admin")applyBrand(sb,me.org_name).catch(console.warn);else clearBrand();window.SUNRISE_NAME=me.full_name;if(/^secretary$/i.test(me.role||""))secretaryOn({render});else if(/^treasurer$/i.test(me.role||""))treasurerOn({render});else secretaryOff();await showApp();membershipNav(sb,me.role,toast);if(me.role==="chairman")startSync();else showNotices(me.role)}
$("profileForm").onsubmit=async e=>{e.preventDefault();const b=e.target.querySelector("button");b.disabled=true;try{await rpc("complete_profile",{p_name:$("profName").value,p_phone:$("profPhone").value});toast("Account setup complete");await enter()}catch(x){toast(x.message)}b.disabled=false};
async function adminCall(body){
const{data,error}=await sb.functions.invoke("admin-users",{body});
if(error){let msg=error.message;try{msg=(await error.context.json()).error||msg}catch{}throw new Error(msg)}
return data}
$("cancelPass").onclick=async()=>{await sb.auth.signOut();showLogin()};
$("newPassForm").onsubmit=async e=>{e.preventDefault();const p=$("newPass").value,b=e.target.querySelector("button");
if(p!==$("confirmPass").value)return toast("The two passwords do not match.");
const weak=passwordProblem(p);if(weak)return toast(weak);
b.disabled=true;try{const email=user.email;await adminCall({action:"set_password",password:p});const{error}=await sb.auth.signInWithPassword({email,password:p});if(error)throw error;$("newPassForm").reset();$("newPassForm").classList.add("hidden");$("loginForm").classList.remove("hidden");toast("Password saved");await enter()}catch(x){toast(x.message)}b.disabled=false};

/* ---------- Super admin: Groups & Saccos ---------- */
let orgFilter="all",orgQuery="";
async function rpc(name,args){const{data,error}=await sb.rpc(name,args);if(error)throw new Error(error.code==="PGRST202"?"This needs a system update.":error.message);return data}
const day=d=>d?new Date(d).toLocaleDateString("en-GB",{day:"numeric",month:"short",year:"numeric"}):"—";
const kindName=k=>k==="sacco"?"Sacco":"Group";
const adminNames=o=>o.admins.map(a=>a.name||a.email).join(", ")||"Not assigned";
async function renderOrgs(el){
el.innerHTML=`<div class="page-head"><div><h2>Groups &amp; Saccos</h2><p>All organizations on the platform</p></div><div class="head-actions"><button class="btn solid" data-new="chama">＋ Register Group</button><button class="btn solid" data-new="sacco">＋ Register Sacco</button></div></div><div class="stats" id="orgStats"></div><div class="panel org-panel"><div class="toolbar"><input id="orgSearch" type="search" placeholder="Search by name or administrator…" autocomplete="off"><div class="chips" id="orgChips"></div></div><div id="orgTable">Loading…</div></div>`;
el.querySelectorAll("[data-new]").forEach(b=>b.onclick=()=>openOrg(null,b.dataset.new));
const box=$("orgTable");let all;
try{all=await rpc("org_list")}catch(x){box.textContent=x.message;return}
if(!box.isConnected)return;
const count=s=>all.filter(o=>o.status===s).length;
$("orgStats").innerHTML=[["Total",all.length],["Active",count("active")],["Pending",count("pending")],["Suspended",count("suspended")],["Deactivated",count("deactivated")]].map(([l,n])=>`<div class="stat"><small>${l}</small><strong>${n}</strong></div>`).join("");
function draw(){
$("orgChips").innerHTML=["all","active","pending","suspended","deactivated"].map(f=>`<button type="button" class="chip${orgFilter===f?" on":""}" data-f="${f}">${f}</button>`).join("");
const q=orgQuery.trim().toLowerCase(),list=all.filter(o=>(orgFilter==="all"||o.status===orgFilter)&&(!q||(o.name+" "+adminNames(o)).toLowerCase().includes(q)));
box.innerHTML=list.length?`<div class="table-wrap"><table class="org-table"><thead><tr><th>Name</th><th>Type</th><th>Administrator</th><th>Plan</th><th>Status</th><th>Registered</th><th>Actions</th></tr></thead><tbody>${list.map(o=>`<tr><td><b>${esc(o.name)}</b></td><td>${kindName(o.kind)}</td><td>${esc(adminNames(o))}</td><td>${esc(o.plan)}</td><td><span class="badge s-${o.status}">${o.status}</span></td><td>${day(o.created_at)}</td><td><div class="acts" data-id="${esc(o.id)}"><button class="btn outline" data-act="view">View</button>${o.status==="active"?'<button class="btn outline" data-act="suspended">Suspend</button>':'<button class="btn outline" data-act="active">Activate</button>'}${o.status!=="deactivated"?'<button class="btn outline" data-act="deactivated">Deactivate</button>':""}${o.is_founder?"":'<button class="btn danger" data-act="delete">Delete</button>'}</div></td></tr>`).join("")}</tbody></table></div>`:'<p class="p-none">No organization matches.</p>'}
$("orgSearch").value=orgQuery;$("orgSearch").oninput=e=>{orgQuery=e.target.value;draw()};
$("orgChips").onclick=e=>{const b=e.target.closest("[data-f]");if(b){orgFilter=b.dataset.f;draw()}};
box.onclick=async e=>{const b=e.target.closest("[data-act]");if(!b)return;const o=all.find(x=>x.id===b.parentElement.dataset.id),act=b.dataset.act;
if(act==="view")return viewOrg(o);if(act==="delete")return deleteOrg(o);
if(act!=="active"&&b.dataset.sure!=="1"){b.dataset.sure="1";b.textContent="Tap to confirm";return}
b.disabled=true;try{await rpc("org_set_status",{p_id:o.id,p_status:act});toast(o.name+" is now "+act);render()}catch(x){toast(x.message);b.disabled=false}};
draw()}
function viewOrg(o){
const rows=[["Type",kindName(o.kind)],["Status",o.status],["Registered",day(o.created_at)],["Activated",day(o.activated_at)],["Suspended",o.status==="suspended"?day(o.suspended_at):"—"],["Plan",o.plan],["Phone",o.phone||"—"],["Email",o.email||"—"],["Location",o.location||"—"],["Members",o.members]];
showModal(o.name,`${rows.map(([k,v])=>`<p class="d-row"><span>${k}</span><b>${esc(v)}</b></p>`).join("")}<p class="d-row"><span>Administrator</span><b>${o.admins.map(a=>esc(a.name?a.name+" · "+a.email:a.email)).join("<br>")||"Not assigned"}</b></p><div class="modal-actions"><button type="button" class="btn outline" id="addAdmin">Create administrator</button><button type="button" class="btn solid" id="editOrg">Edit details</button></div>`);
$("addAdmin").onclick=()=>openChair(o.id);$("editOrg").onclick=()=>openOrg(o)}
function openOrg(o,kind){
const v=o||{name:"",kind,plan:config.default_plan||"Free",phone:"",email:"",location:""};
const opt=(list,cur)=>list.map(([k,l])=>`<option value="${esc(k)}"${k===cur?" selected":""}>${esc(l)}</option>`).join("");
showModal(o?"Edit organization":"Register "+kindName(kind),`<div class="form-grid"><label>Name<input name="name" required value="${esc(v.name)}"></label><label>Type<select name="kind">${opt([["chama","Group"],["sacco","Sacco"]],v.kind)}</select></label><label>Service plan<select name="plan">${opt([...new Set(["Free","Basic","Premium","Enterprise",v.plan])].map(p=>[p,p]),v.plan)}</select></label><label>Phone<input name="phone" type="tel" value="${esc(v.phone)}"></label><label>Email<input name="email" type="email" value="${esc(v.email)}"></label><label>Location<input name="location" value="${esc(v.location)}"></label></div><div class="modal-actions"><button type="button" class="btn outline" id="cancelForm">Cancel</button><button class="btn solid">${o?"Save changes":"Register"}</button></div>`);
$("cancelForm").onclick=closeModal;
$("recordForm").onsubmit=async e=>{e.preventDefault();const d=Object.fromEntries(new FormData(e.target)),b=e.target.querySelector(".solid");b.disabled=true;
try{await rpc("org_save",{p_id:o?o.id:null,p_name:d.name,p_kind:d.kind,p_plan:d.plan,p_phone:d.phone,p_email:d.email,p_location:d.location});closeModal();render();toast(o?"Changes saved":"Registered. It is pending until you activate it.")}catch(x){toast(x.message);b.disabled=false}}}
function deleteOrg(o){
showModal("Delete "+o.name,`<p>This permanently removes the organization, its members, money records and administrator accounts. It cannot be undone.</p><label>Type <b>${esc(o.name)}</b> to confirm<input name="confirm" required autocomplete="off"></label><div class="modal-actions"><button type="button" class="btn outline" id="cancelForm">Cancel</button><button class="btn danger">Delete permanently</button></div>`);
$("cancelForm").onclick=closeModal;
$("recordForm").onsubmit=async e=>{e.preventDefault();try{await rpc("org_delete",{p_id:o.id,p_confirm:e.target.elements.confirm.value});closeModal();render();toast("Organization deleted")}catch(x){toast(x.message)}}}

/* ---------- Super admin: subscriptions & plans ---------- */
const kes=n=>"KES "+Number(n||0).toLocaleString("en-KE");
const isExpired=o=>!!o.sub_expiry&&o.sub_expiry<new Date().toLocaleDateString("en-CA");
const opts=(list,cur)=>list.map(v=>`<option${v===cur?" selected":""}>${esc(v)}</option>`).join("");
async function renderSms(el){
el.innerHTML=`<div class="page-head"><div><h2>SMS Credits</h2><p>Top up each group. One text uses 2 credits.</p></div><button class="btn outline" id="smsRefresh">Refresh</button></div><div id="smsBox"><div class="panel">Loading…</div></div>`;
const box=$("smsBox");let d;
try{d=await rpc("sms_overview")}catch(x){box.innerHTML=`<div class="panel">${esc(x.message)}</div>`;return}
if(!box.isConnected)return;
box.innerHTML=`<div class="panel org-panel"><h3>Groups</h3><div class="table-wrap"><table class="org-table"><thead><tr><th>Organization</th><th>Status</th><th>Credits</th><th>Texts sent</th><th>Waiting</th><th>Actions</th></tr></thead><tbody>${d.orgs.map(o=>`<tr><td><b>${esc(o.name)}</b></td><td><span class="badge s-${o.status}">${o.status}</span></td><td><b>${o.credits}</b>${o.credits<10?' <span class="badge s-deactivated">Low</span>':""}</td><td>${o.sent}</td><td>${o.queued}</td><td><button class="btn solid" data-topup="${esc(o.id)}">Add credits</button></td></tr>`).join("")}</tbody></table></div></div>
<div class="panel org-panel"><h3>Recent top ups</h3>${d.ledger.length?`<div class="table-wrap"><table class="org-table"><thead><tr><th>Date</th><th>Organization</th><th>Credits</th><th>Note</th></tr></thead><tbody>${d.ledger.map(r=>`<tr><td>${esc(new Date(r.at).toLocaleString())}</td><td>${esc(r.name)}</td><td>${r.change>0?"+":""}${r.change}</td><td>${esc(r.note||r.reason)}</td></tr>`).join("")}</tbody></table></div>`:'<p class="p-none">No top ups yet.</p>'}</div>`;
$("smsRefresh").onclick=()=>renderSms(el);
box.onclick=e=>{const b=e.target.closest("[data-topup]");if(!b)return;const o=d.orgs.find(x=>x.id===b.dataset.topup);if(!o)return;
showModal("Add SMS credits: "+o.name,`<div class="form-grid"><label>Credits to add<input name="credits" type="number" min="1" step="1" required></label><label>Note, for example: paid 100 KES by M-Pesa<input name="note"></label></div><p class="p-none">Current balance: ${o.credits}. One text uses 2 credits.</p><div class="modal-actions"><button type="button" class="btn outline" id="cancelForm">Cancel</button><button class="btn solid">Add credits</button></div>`);
$("cancelForm").onclick=closeModal;
$("recordForm").onsubmit=async ev=>{ev.preventDefault();const f=Object.fromEntries(new FormData(ev.target)),btn=ev.target.querySelector(".solid");btn.disabled=true;try{await rpc("sms_topup",{p_org:o.id,p_credits:parseInt(f.credits,10),p_note:f.note||""});closeModal();toast("Credits added");renderSms(el)}catch(x){toast(x.message);btn.disabled=false}}}}
async function renderSubs(el){
el.innerHTML=`<div class="page-head"><div><h2>Subscriptions &amp; Plans</h2><p>Plans, renewals and payments</p></div><div class="head-actions"><button class="btn solid" id="newPlan">＋ Create plan</button><button class="btn outline" id="stopExpired">Suspend expired</button></div></div><div id="subs"><div class="panel">Loading…</div></div>`;
const box=$("subs");let d;
try{d=await rpc("sub_overview")}catch(x){box.innerHTML=`<div class="panel">${esc(x.message)}</div>`;return}
if(!box.isConnected)return;
const expired=d.orgs.filter(isExpired).length;
box.innerHTML=`<div class="stats">${d.plans.map(p=>`<div class="stat"><small>${esc(p.name)}</small><strong>${kes(p.price)}</strong><small>${p.days?p.days+" days":"No expiry"} · ${d.orgs.filter(o=>o.plan===p.name).length} organization(s)</small><button class="btn outline" data-plan="${esc(p.id)}">Edit</button></div>`).join("")}</div>
<div class="panel org-panel"><h3>Subscriptions</h3><p class="p-none">${expired} expired</p><div class="table-wrap"><table class="org-table"><thead><tr><th>Organization</th><th>Plan</th><th>Start</th><th>Expiry</th><th>Billing</th><th>Status</th><th>Actions</th></tr></thead><tbody>${d.orgs.map(o=>`<tr><td><b>${esc(o.name)}</b></td><td>${esc(o.plan)}</td><td>${day(o.sub_start)}</td><td>${day(o.sub_expiry)}${isExpired(o)?' <span class="badge s-deactivated">Expired</span>':""}</td><td>${esc(o.billing)}</td><td><span class="badge s-${o.status}">${o.status}</span></td><td><div class="acts" data-id="${esc(o.id)}"><button class="btn outline" data-act="manage">Manage</button><button class="btn outline" data-act="renew">Renew</button></div></td></tr>`).join("")}</tbody></table></div></div>
<div class="panel org-panel"><h3>Payment records</h3>${d.payments.length?`<div class="table-wrap"><table class="org-table"><thead><tr><th>Date</th><th>Organization</th><th>Plan</th><th>Amount</th><th>Method</th><th>Reference</th></tr></thead><tbody>${d.payments.map(p=>`<tr><td>${day(p.paid_at)}</td><td>${esc(p.name)}</td><td>${esc(p.plan)}</td><td>${kes(p.amount)}</td><td>${esc(p.method)}</td><td>${esc(p.reference||"—")}</td></tr>`).join("")}</tbody></table></div>`:'<p class="p-none">No payments recorded yet.</p>'}</div>`;
$("newPlan").onclick=()=>openPlan();
$("stopExpired").onclick=async e=>{const b=e.target;if(b.dataset.sure!=="1"){b.dataset.sure="1";b.textContent="Tap to confirm";return}try{const n=await rpc("sub_suspend_expired");toast(n+" organization(s) suspended");render()}catch(x){toast(x.message)}};
box.onclick=e=>{const p=e.target.closest("[data-plan]");if(p)return openPlan(d.plans.find(x=>x.id===p.dataset.plan));
const b=e.target.closest("[data-act]");if(!b)return;const o=d.orgs.find(x=>x.id===b.parentElement.dataset.id);b.dataset.act==="manage"?openSub(o,d.plans):openRenew(o,d.plans)}}
function subForm(title,fields,label,save){
showModal(title,`<div class="form-grid">${fields}</div><div class="modal-actions"><button type="button" class="btn outline" id="cancelForm">Cancel</button><button class="btn solid">${label}</button></div>`);
$("cancelForm").onclick=closeModal;
$("recordForm").onsubmit=async e=>{e.preventDefault();const b=e.target.querySelector(".solid");b.disabled=true;try{await save(Object.fromEntries(new FormData(e.target)));closeModal();render();toast("Saved")}catch(x){toast(x.message);b.disabled=false}}}
function openPlan(p){const v=p||{name:"",price:0,days:30};
subForm(p?"Edit plan":"Create plan",`<label>Plan name<input name="name" required value="${esc(v.name)}"></label><label>Price (KES)<input name="price" type="number" min="0" step="any" required value="${esc(v.price)}"></label><label>Duration in days (0 = no expiry)<input name="days" type="number" min="0" step="1" required value="${esc(v.days)}"></label>`,"Save plan",f=>rpc("plan_save",{p_id:p?p.id:null,p_name:f.name,p_price:Number(f.price),p_days:Number(f.days)}))}
function openSub(o,plans){
subForm("Subscription · "+o.name,`<label>Plan<select name="plan">${opts(plans.map(p=>p.name),o.plan)}</select></label><label>Start date<input name="start" type="date" value="${esc(o.sub_start||"")}"></label><label>Expiry date (blank = from plan duration)<input name="expiry" type="date" value="${esc(o.sub_expiry||"")}"></label><label>Billing status<select name="billing">${opts(["paid","unpaid","overdue","waived"],o.billing)}</select></label>`,"Save",f=>rpc("sub_assign",{p_org:o.id,p_plan:f.plan,p_start:f.start||null,p_expiry:f.expiry||null,p_billing:f.billing}));
const form=$("recordForm");form.elements.plan.onchange=()=>{form.elements.expiry.value=""}}
function openRenew(o,plans){const p=plans.find(x=>x.name===o.plan);
if(!p||!p.days)return toast("This plan does not expire. Use Manage to assign another plan.");
subForm("Renew · "+o.name,`<label>Amount received (KES, 0 = free renewal)<input name="amount" type="number" min="0" step="any" required value="${esc(p.price)}"></label><label>Payment method<select name="method">${opts(["M-Pesa","Bank","Cash","Other"])}</select></label><label>Reference / transaction code<input name="reference"></label>`,"Renew for "+p.days+" days",f=>rpc("sub_renew",{p_org:o.id,p_amount:Number(f.amount),p_method:f.method,p_reference:f.reference}))}

/* ---------- Super admin: usage & monitoring ---------- */
const size=n=>n==null?"—":n<1048576?(n/1024).toFixed(0)+" KB":n<1073741824?(n/1048576).toFixed(1)+" MB":(n/1073741824).toFixed(2)+" GB";
const num=n=>Number(n||0).toLocaleString("en-KE");
const DB_LIMIT=500*1048576,FILE_LIMIT=1073741824;  // Supabase Free plan
async function renderUsage(el){
el.innerHTML=`<div class="page-head"><div><h2>Usage &amp; Monitoring</h2><p>Your database and services</p></div><button class="btn outline" id="refreshUsage">↻ Refresh</button></div><div id="usage"><div class="panel">Loading…</div></div>`;
$("refreshUsage").onclick=()=>render();
const box=$("usage");await flushUsage();const t0=Date.now();
const[res,storage]=await Promise.all([sb.rpc("platform_usage"),sb.storage.listBuckets().then(r=>!r.error,()=>false)]);
if(!box.isConnected)return;
const d=res.data,ms=Date.now()-t0;
const health=(label,ok,note)=>`<div class="p-row"><span><i class="dot ${ok?"ok":"bad"}"></i>${label}</span><small>${note}</small></div>`;
const status=extra=>`<div class="panel"><h3>Connections</h3>${health("Database",!!d,d?"Connected · "+ms+" ms":"Not responding")}${health("Storage provider",storage,storage?"Connected":"Not responding")}${extra||""}</div>`;
if(!d){box.innerHTML=`<div class="panel">${res.error?.code==="PGRST202"?"This needs a system update.":esc(res.error?.message||"Could not load usage.")}</div>${status()}`;return}
const now=d.months[d.months.length-1],meter=(label,used,limit)=>{const pc=used==null?0:Math.min(100,used/limit*100);return`<div class="stat"><small>${label}</small><strong>${size(used)}</strong><div class="meter"><i style="width:${pc}%;background:${pc>=90?"#ef4444":pc>=70?"#f97316":"#10b981"}"></i></div><small>${pc.toFixed(1)}% of ${size(limit)}</small></div>`};
const card=(label,value,note)=>`<div class="stat"><small>${label}</small><strong>${value}</strong><small>${note}</small></div>`;
const warn=[];
for(const[label,used,limit]of[["Database",d.db_bytes,DB_LIMIT],["File storage",d.file_bytes,FILE_LIMIT]])if(used>=limit*.7)warn.push(`${label} is at ${Math.round(used/limit*100)}% of the Free plan limit.`);
if(now.requests>50&&now.failed/now.requests>.1)warn.push(`${Math.round(now.failed/now.requests*100)}% of app requests failed this month.`);
if(ms>3000)warn.push("The database is responding slowly.");
const up=Math.floor((Date.now()-new Date(d.started))/36e5);
const table=(title,head,rows)=>`<div class="panel org-panel"><h3>${title}</h3>${rows.length?`<div class="table-wrap"><table class="org-table"><thead><tr>${head.map(h=>`<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map(c=>`<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`:'<p class="p-none">Nothing yet.</p>'}</div>`;
box.innerHTML=`<div class="panel"><h3>Usage warnings</h3>${warn.length?warn.map(w=>`<div class="p-row"><span><i class="dot bad"></i>${w}</span></div>`).join(""):'<div class="p-row"><span><i class="dot ok"></i>No warnings</span></div>'}</div>
<div class="stats">${meter("Database size",d.db_bytes,DB_LIMIT)}${meter("File storage",d.file_bytes,FILE_LIMIT)}${card("Database reads",num(d.reads),"Rows, since counters reset")}${card("Database writes",num(d.writes),"Rows, since counters reset")}${card("API requests",num(now.requests),"This month, from your apps")}${card("Failed requests",num(now.failed),"This month, from your apps")}${card("Sign-ins today",num(d.today_logins),num(now.logins)+" this month")}${card("Database uptime",up>=48?Math.floor(up/24)+" days":up+" hours","Since last restart")}</div>
${status(health("Internet",navigator.onLine,navigator.onLine?"Connected":"Offline"))}
${table("Monthly usage",["Month","API requests","Failed","Sign-ins"],d.months.map(m=>[esc(m.month),num(m.requests),num(m.failed),num(m.logins)]))}
${table("Usage by organization",["Organization","Records","Data size","Requests this month"],d.orgs.map(o=>[esc(o.name),num(o.records),size(o.bytes),num(o.requests)]))}
${table("Database tables",["Table","Records (approx.)","Size"],d.tables.map(t=>[esc(t.name),num(t.records),size(t.bytes)]))}`}

/* ---------- Two-factor sign-in ---------- */
async function totpFactor(){const{data,error}=await sb.auth.mfa.listFactors();if(error)throw error;return data.totp.find(f=>f.status==="verified")}
$("cancelMfa").onclick=async()=>{await sb.auth.signOut();showLogin()};
$("mfaForm").onsubmit=async e=>{e.preventDefault();try{const f=await totpFactor();const{error}=await sb.auth.mfa.challengeAndVerify({factorId:f.id,code:$("mfaCode").value.trim()});if(error)throw error;$("mfaCode").value="";await enter()}catch(x){toast(x.message)}};

/* ---------- Super admin: security & access ---------- */
const device=a=>{a=a||"";const os=/Android/.test(a)?"Android":/iPhone|iPad/.test(a)?"iOS":/Windows/.test(a)?"Windows":/Mac/.test(a)?"Mac":/Linux/.test(a)?"Linux":"Unknown device";return os+" · "+(/Electron/.test(a)?"Desktop app":/; wv\)/.test(a)?"Android app":/Edg/.test(a)?"Edge":/Chrome/.test(a)?"Chrome":/Firefox/.test(a)?"Firefox":/Safari/.test(a)?"Safari":"App")};
async function renderSecurity(el){
el.innerHTML=`<div class="page-head"><div><h2>Security &amp; Access</h2><p>Platform protection</p></div></div><div id="secData"><div class="panel org-panel">Loading…</div></div>`;
drawSecurity()}

/* ---------- Super admin: my profile ---------- */
function wirePassword(form){
form.onsubmit=async e=>{e.preventDefault();const form=e.target,f=form.elements;if(f.pass.value!==f.again.value)return toast("The two passwords do not match.");const weak=passwordProblem(f.pass.value);if(weak)return toast(weak);
try{const{createClient}=await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm");const check=createClient(supabaseConfig.url,supabaseConfig.anonKey,{auth:{persistSession:false,autoRefreshToken:false,storageKey:"password-check"}});
const old=await check.auth.signInWithPassword({email:user.email,password:f.old.value});if(old.error)throw new Error("Current password is wrong");await check.auth.signOut({scope:"local"});
const{error}=await sb.auth.updateUser({password:f.pass.value});if(error)throw error;form.reset();toast("Password changed")}catch(x){toast(x.message)}};}
async function renderProfile(el){
el.innerHTML=`<div class="page-head"><div><h2>My Profile</h2><p>Your personal control area</p></div><button class="btn danger" id="profileOut">Sign out</button></div>
<div class="p-grid three"><div class="panel"><h3>Super Admin profile</h3><p class="p-none">${esc(user.email)}</p><form id="profileEdit"><label>Full name<input name="name" required></label><label>Phone<input name="phone" type="tel" required></label><button class="btn solid">Save profile</button></form></div>
<div class="panel"><h3>Change password</h3><form id="passEdit"><label>Current password<input name="old" type="password" autocomplete="current-password" required></label><label>New password<input name="pass" type="password" minlength="8" autocomplete="new-password" required></label><label>Confirm new password<input name="again" type="password" minlength="8" autocomplete="new-password" required></label><button class="btn solid">Change password</button></form></div>
<div class="panel"><h3>Two-factor authentication</h3><div id="mfaBox">Loading…</div></div></div><div id="mine"><div class="panel org-panel">Loading…</div></div>`;
$("profileOut").onclick=()=>$("logoutBtn").click();
sb.rpc("my_access").then(({data})=>{const f=$("profileEdit");if(f&&data?.[0]){f.elements.name.value=data[0].full_name||"";f.elements.phone.value=data[0].phone||""}});
$("profileEdit").onsubmit=async e=>{e.preventDefault();const f=e.target.elements;try{await rpc("complete_profile",{p_name:f.name.value,p_phone:f.phone.value});toast("Profile saved")}catch(x){toast(x.message)}};
wirePassword($("passEdit"));
drawMfa();drawMine()}
async function drawMine(){const box=$("mine");if(!box)return;let sec,logins,acts;
try{[sec,logins,acts]=await Promise.all([rpc("security_overview"),rpc("client_logins",{p_email:user.email}),rpc("activity_log",{p_org:"",p_user:user.email.toLowerCase(),p_action:"",p_from:null,p_to:null})])}catch(x){box.innerHTML=`<div class="panel org-panel">${esc(x.message)}</div>`;return}
const table=(title,head,rows)=>`<div class="panel org-panel"><h3>${title}</h3>${rows.length?`<div class="table-wrap"><table class="org-table"><thead><tr>${head.map(h=>`<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map(c=>`<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`:'<p class="p-none">Nothing yet.</p>'}</div>`;
const own=sec.sessions.filter(s=>s.email?.toLowerCase()===user.email.toLowerCase());
box.innerHTML=table("My login sessions",["Device","IP address","Last active",""],own.map(s=>[esc(device(s.agent)),esc(s.ip||"—"),when(s.seen),s.id===sec.current?"This device":`<button class="btn danger" data-end="${esc(s.id)}">End session</button>`]))+table("My sign-ins",["Device","Time"],logins.map(x=>[esc(x.device),when(x.at)]))+table("My activity history",["Time","Action","Target"],acts.rows.map(r=>[when(r.at),esc(r.action),esc(r.target)]));
box.onclick=async e=>{const b=e.target.closest("[data-end]");if(!b)return;try{await rpc("end_session",{p_id:b.dataset.end});toast("Session ended");drawMine()}catch(x){toast(x.message)}}}
async function drawMfa(){const box=$("mfaBox");if(!box)return;
try{const f=await totpFactor();
if(f){box.innerHTML='<p><span class="badge s-active">On</span></p><p class="p-none">A code is required at each sign-in.</p><button class="btn danger" id="mfaOff">Turn off</button>';
$("mfaOff").onclick=async e=>{const b=e.target;if(b.dataset.sure!=="1"){b.dataset.sure="1";b.textContent="Tap to confirm";return}const{error}=await sb.auth.mfa.unenroll({factorId:f.id});if(error)return toast(error.message);await sb.auth.refreshSession();drawMfa()}}
else{box.innerHTML='<p><span class="badge s-deactivated">Off</span></p><p class="p-none">Use Google Authenticator or a similar app.</p><button class="btn solid" id="mfaOn">Turn on</button>';
$("mfaOn").onclick=async()=>{try{const all=await sb.auth.mfa.listFactors();for(const x of all.data?.all||[])if(x.status!=="verified")await sb.auth.mfa.unenroll({factorId:x.id});
const{data,error}=await sb.auth.mfa.enroll({factorType:"totp",friendlyName:"Super admin"});if(error)throw error;
box.innerHTML=`<p class="p-none">Scan this in your authenticator app, or type the key.</p><img class="qr" alt="QR code" src="${esc(data.totp.qr_code)}"><p class="temp-pass">${esc(data.totp.secret)}</p><form id="mfaSetup"><label>6-digit code<input name="code" inputmode="numeric" maxlength="6" required></label><button class="btn solid">Confirm</button></form>`;
$("mfaSetup").onsubmit=async e=>{e.preventDefault();const r=await sb.auth.mfa.challengeAndVerify({factorId:data.id,code:e.target.elements.code.value.trim()});if(r.error)return toast(r.error.message);toast("Two-factor is on");drawMfa()}}catch(x){toast(x.message)}}}}
catch(x){box.textContent=x.message}}
async function drawSecurity(){const box=$("secData");if(!box)return;let d;
try{d=await rpc("security_overview")}catch(x){box.innerHTML=`<div class="panel org-panel">${esc(x.message)}</div>`;return}
const table=(title,head,rows,extra)=>`<div class="panel org-panel"><h3>${title}</h3>${extra||""}${rows.length?`<div class="table-wrap"><table class="org-table"><thead><tr>${head.map(h=>`<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map(c=>`<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`:'<p class="p-none">Nothing to show.</p>'}</div>`;
const alerts=[...d.failed.filter(f=>f.n>=5).map(f=>`${f.n} failed sign-ins for ${f.email} in 24 hours`),...Object.entries(d.sessions.reduce((m,s)=>(m[s.email]=(m[s.email]||0)+1,m),{})).filter(([,n])=>n>3).map(([e,n])=>`${e} has ${n} active sessions`)];
const sections=["members","contributions","loans","transactions"];
box.innerHTML=`<div class="panel org-panel"><h3>Emergency lockdown</h3><p class="p-none">${d.lockdown?"<b>Lockdown is ON.</b> No client can see or change data.":"Signs out all clients and blocks their data until you lift it."}</p><button class="btn ${d.lockdown?"solid":"danger"}" id="lockBtn">${d.lockdown?"Lift lockdown":"Lock the platform"}</button></div>
<div class="panel org-panel"><h3>Suspicious activity</h3>${alerts.length?alerts.map(a=>`<div class="p-row"><span><i class="dot bad"></i>${esc(a)}</span></div>`).join(""):'<div class="p-row"><span><i class="dot ok"></i>No alerts</span></div>'}<p class="p-none">To block an account, use Suspend or Revoke in Client accounts.</p><button class="btn outline" id="goClients">Open account access control</button></div>
${table("Active sessions & devices",["Account","Device","IP address","Last active",""],d.sessions.map(s=>[esc(s.email),esc(device(s.agent)),esc(s.ip||"—"),when(s.seen),s.id===d.current?"This device":`<button class="btn danger" data-end="${esc(s.id)}">End session</button>`]))}
${table("Failed sign-in attempts (24 hours)",["Account","Attempts","Last"],d.failed.map(f=>[esc(f.email),f.n,when(f.last)]))}
${table("Role permissions (may edit)",["Role",...sections],["Secretary","Treasurer"].map(r=>[r,...sections.map(s=>`<input type="checkbox" data-role="${r}" data-section="${s}"${d.permissions.find(p=>p.role===r&&p.section===s)?.can_edit!==false?" checked":""}>`)]),'<p class="p-none">The Chairman always has full access.</p>')}
${table("Security audit log",["Time","By","Action","Target"],d.audit.map(a=>[when(a.at),esc(a.actor),esc(a.action),esc(a.target)]))}`;
$("goClients").onclick=()=>document.querySelector('[data-page="chairmen"]').click();
$("lockBtn").onclick=async e=>{const b=e.target;if(b.dataset.sure!=="1"){b.dataset.sure="1";b.textContent="Tap to confirm";return}try{await rpc("set_lockdown",{p_on:!d.lockdown});drawSecurity()}catch(x){toast(x.message)}};
box.onclick=async e=>{const b=e.target.closest("[data-end]");if(!b)return;try{await rpc("end_session",{p_id:b.dataset.end});toast("Session ended");drawSecurity()}catch(x){toast(x.message)}};
box.onchange=async e=>{const c=e.target;if(!c.dataset.role)return;try{await rpc("set_permission",{p_role:c.dataset.role,p_section:c.dataset.section,p_edit:c.checked});toast("Saved")}catch(x){toast(x.message);c.checked=!c.checked}}}

/* ---------- Super admin: activity logs ---------- */
const logFilter={org:"",user:"",action:"",from:"",to:""};
async function renderLogs(el){
el.innerHTML=`<div class="page-head"><div><h2>System Activity &amp; Audit Logs</h2><p>Who did what, and when</p></div><button class="btn outline" id="clearLogs">Clear filters</button></div><div class="panel org-panel"><div class="form-grid" id="logFilters"></div></div><div class="panel org-panel" id="logRows">Loading…</div>`;
let turn=0;
async function load(){const mine=++turn,box=$("logRows"),f=logFilter;
let d;try{d=await rpc("activity_log",{p_org:f.org,p_user:f.user,p_action:f.action,p_from:f.from?new Date(f.from+"T00:00").toISOString():null,p_to:f.to?new Date(new Date(f.to+"T00:00").getTime()+864e5).toISOString():null})}catch(x){box.textContent=x.message;return}
if(!box.isConnected||mine!==turn)return;
const select=(key,label,list)=>`<label>${label}<select data-key="${key}"><option value="">All</option>${[...list].sort().map(v=>`<option${v===f[key]?" selected":""}>${esc(v)}</option>`).join("")}</select></label>`;
const date=(key,label)=>`<label>${label}<input type="date" data-key="${key}" value="${esc(f[key])}"></label>`;
$("logFilters").innerHTML=select("org","Organization",d.orgs)+select("user","User",d.users)+select("action","Action",d.actions)+date("from","From date")+date("to","To date");
box.innerHTML=d.rows.length?`<p class="p-none">${d.rows.length} record(s)${d.rows.length===500?" (newest 500; narrow the filters)":""}</p><div class="table-wrap"><table class="org-table"><thead><tr><th>Date &amp; time</th><th>By</th><th>Action</th><th>Target</th><th>Organization</th></tr></thead><tbody>${d.rows.map(r=>`<tr><td>${when(r.at)}</td><td>${esc(r.actor)}</td><td>${esc(r.action)}</td><td>${esc(r.target)}</td><td>${esc(r.org||"—")}</td></tr>`).join("")}</tbody></table></div>`:'<p class="p-none">No activity matches.</p>'}
$("logFilters").onchange=e=>{const k=e.target.dataset.key;if(k){logFilter[k]=e.target.value;load()}};
$("clearLogs").onclick=()=>{Object.keys(logFilter).forEach(k=>logFilter[k]="");load()};
load()}

/* ---------- Keep the chama app in step with the super admin ---------- */
let syncTimer,syncSeen="",contactHtml,supportInfo={};
function stopSync(){clearInterval(syncTimer);syncTimer=null;syncSeen="";supportInfo={};document.getElementById("syncNote")?.remove();if(contactHtml!==undefined)document.querySelector(".lh-contact").innerHTML=contactHtml}
function startSync(){clearInterval(syncTimer);syncTimer=setInterval(chamaSync,20000);chamaSync()}
document.addEventListener("visibilitychange",()=>{if(!document.hidden&&syncTimer)chamaSync()});
async function chamaSync(){
if(!user||demo||!syncTimer)return;const id=user.id;
const{data:d,error}=await sb.rpc("chama_sync");
if(error||!d||user?.id!==id||!syncTimer)return;
if(d.blocked){await blockClient(d.blocked);return}
const now=JSON.stringify(d);if(now===syncSeen)return;syncSeen=now;
const o=d.org;supportInfo=d.support||{};
document.querySelector(".side-brand b").textContent=o.founder?"Sunrise 360":o.name;
document.querySelector(".lh-name b").textContent=o.founder?"SUNRISE 360":o.name;
document.querySelector(".lh-name span").textContent=o.founder?"DEVELOPMENT GROUP":"";
document.querySelector(".lh-name em").classList.toggle("hidden",!o.founder);
const list=document.querySelector(".lh-contact");contactHtml??=list.innerHTML;
const own=[o.location,o.phone,o.email].filter(Boolean);
list.innerHTML=own.length?own.map(x=>`<li><span>${esc(x)}</span></li>`).join(""):o.founder?contactHtml:"";
document.getElementById("syncNote")?.remove();
const lines=[],left=o.expiry?Math.ceil((new Date(o.expiry+"T23:59")-Date.now())/864e5):null;
if(!o.founder&&left!==null&&left<=14)lines.push(`Your ${o.plan} subscription ends on ${day(o.expiry)}.`);
if(d.readonly.length)lines.push(`As ${d.role} you can view but not change: ${d.readonly.join(", ")}.`);
if(lines.length){const n=document.createElement("div");n.id="syncNote";n.className="sync-note";n.textContent=lines.join(" ");$("pageContent").before(n)}
showNotices("chairman",d.notices)}

/* ---------- Blocked screen ---------- */
const blockKinds=[[/^Your (account|organization) is suspended/,"SUSPENDED"],[/^Your organization is deactivated/,"DEACTIVATED"],[/^Your organization is pending/,"PENDING ACTIVATION"],[/^Your subscription has expired/,"SUBSCRIPTION EXPIRED"],[/^The platform is temporarily locked/,"LOCKDOWN"],[/^(Your account no longer|No organization)/,"ACCESS REMOVED"]];
async function blockClient(reason){
const title=blockKinds.find(([r])=>r.test(reason))?.[1]||"MAINTENANCE";
if(title==="MAINTENANCE"&&await maintenanceOn()===true)return holdForMaintenance(reason);
document.getElementById("blockScreen")?.remove();
const s=document.createElement("div");s.id="blockScreen";s.setAttribute("role","alertdialog");
s.innerHTML=`<div class="block-sign">⛔</div><h1>${title}</h1>${title==="MAINTENANCE"?`<p>${esc(reason)}</p>`:""}<p class="block-ask">Kindly contact your Super Admin</p><a href="tel:+254762517107">📞 Call: +254762517107</a><a href="whatsapp://send?phone=254718169936">💬 WhatsApp: +254718169936</a><button type="button">Try again</button>`;
s.querySelector("button").onclick=()=>s.remove();
document.body.append(s);stopSync();await sb.auth.signOut();showLogin()}

/* ---------- Messages shown to client administrators ---------- */
async function showNotices(role,given){
if(role!=="chairman"||!user)return;
const{data,error}=given?{data:given}:await sb.rpc("my_notices");if(error||!user)return;document.getElementById("noticeArea")?.remove();if(!data?.length)return;
const key="sunrise360_read_"+user.id;let read=[];try{read=JSON.parse(localStorage.getItem(key)||"[]")}catch{}
const list=data.filter(n=>!read.includes(n.id));if(!list.length)return;
const area=document.createElement("div");area.id="noticeArea";
area.innerHTML=list.map(n=>`<div class="notice"><div><small>${esc(n.kind)} · ${day(n.created_at)}</small><b>${esc(n.title)}</b><p>${esc(n.body)}</p></div><button class="btn outline" data-read="${esc(n.id)}">Mark as read</button></div>`).join("");
area.onclick=e=>{const b=e.target.closest("[data-read]");if(!b)return;read.push(b.dataset.read);try{localStorage.setItem(key,JSON.stringify(read.slice(-100)))}catch{}b.parentElement.remove()};
$("pageContent").before(area)}

/* ---------- Super admin: notifications ---------- */
const noticeKinds={"Announcement":["",""],"System update":["System update","A new version of the app is available. Open the app and tap Update now."],"Maintenance":["Scheduled maintenance","The system will be under maintenance on [date] from [time] to [time]. Please save your work before then."],"Subscription reminder":["Your subscription is expiring","Your subscription is about to expire. Please renew it to keep using the system."],"Account activation":["Your account is active","Your account has been activated. Open the Groups & Saccos app and sign in."],"Password reset":["Your password was reset","Your password has been reset. You will receive a temporary password separately."]};
async function renderNotices(el){
el.innerHTML=`<div class="page-head"><div><h2>Notifications &amp; Communication</h2><p>Messages to Group and Sacco administrators</p></div></div><div id="noticeBox"><div class="panel">Loading…</div></div>`;
const box=$("noticeBox");let d;
try{d=await rpc("notice_overview")}catch(x){box.innerHTML=`<div class="panel">${esc(x.message)}</div>`;return}
if(!box.isConnected)return;
const soon=new Date(Date.now()+14*864e5).toLocaleDateString("en-CA"),expiring=d.orgs.filter(o=>o.sub_expiry&&o.sub_expiry<=soon);
const names=ids=>ids?ids.map(i=>d.orgs.find(o=>o.id===i)?.name||"Deleted").join(", "):"All organizations";
box.innerHTML=`<div class="p-grid"><div class="panel"><h3>New message</h3><form id="noticeForm"><label>Type<select name="kind">${Object.keys(noticeKinds).map(k=>`<option>${k}</option>`).join("")}</select></label><label>Title<input name="title" required maxlength="100"></label><label>Message<textarea name="body" rows="5" required maxlength="1000"></textarea></label><label>Show in app until (optional)<input name="until" type="date"></label><label class="check"><input type="checkbox" name="all" checked> All organizations</label><div id="pickOrgs" class="hidden">${d.orgs.map(o=>`<label class="check"><input type="checkbox" name="org" value="${esc(o.id)}"> ${esc(o.name)}</label>`).join("")}</div><button class="btn solid">Send notification</button></form></div>
<div class="panel"><h3>Subscriptions expiring</h3><p class="p-none">Expired or ending within 14 days</p>${expiring.length?expiring.map(o=>`<div class="p-row"><span><b>${esc(o.name)}</b><small>${day(o.sub_expiry)}</small></span><button class="btn outline" data-remind="${esc(o.id)}">Remind</button></div>`).join(""):'<p class="p-none">None</p>'}</div></div>
<div class="panel org-panel"><h3>Sent messages</h3>${d.notices.length?d.notices.map(n=>`<div class="p-row"><span><b>${esc(n.title)}</b><small>${esc(n.kind)} · ${day(n.created_at)} · ${esc(names(n.org_ids))}</small></span><button class="btn danger" data-del="${esc(n.id)}">Delete</button></div>`).join(""):'<p class="p-none">Nothing sent yet.</p>'}</div>`;
const form=$("noticeForm"),f=form.elements;
f.kind.onchange=()=>{const[t,b]=noticeKinds[f.kind.value];f.title.value=t;f.body.value=b};
f.all.onchange=()=>$("pickOrgs").classList.toggle("hidden",f.all.checked);
form.onsubmit=async e=>{e.preventDefault();const ids=[...form.querySelectorAll("[name=org]:checked")].map(x=>x.value);
if(!f.all.checked&&!ids.length)return toast("Choose at least one organization.");
const msg={title:f.title.value,body:f.body.value},btn=form.querySelector(".solid");btn.disabled=true;
try{await rpc("notice_send",{p_kind:f.kind.value,p_title:msg.title,p_body:msg.body,p_orgs:f.all.checked?null:ids,p_until:f.until.value||null});render();deliver(msg,d.orgs.filter(o=>f.all.checked||ids.includes(o.id)))}catch(x){toast(x.message);btn.disabled=false}};
box.onclick=async e=>{const r=e.target.closest("[data-remind]"),x=e.target.closest("[data-del]");
if(r){const o=d.orgs.find(o=>o.id===r.dataset.remind),msg={title:"Your subscription is expiring",body:`The subscription for ${o.name} ${isExpired(o)?"expired":"expires"} on ${day(o.sub_expiry)}. Please renew it to keep using the system.`};
try{await rpc("notice_send",{p_kind:"Subscription reminder",p_title:msg.title,p_body:msg.body,p_orgs:[o.id],p_until:null});render();deliver(msg,[o])}catch(err){toast(err.message)}}
if(x){if(x.dataset.sure!=="1"){x.dataset.sure="1";x.textContent="Tap to confirm";return}try{await rpc("notice_delete",{p_id:x.dataset.del});render()}catch(err){toast(err.message)}}}}
function deliver({title,body},orgs){
const people=orgs.flatMap(o=>o.admins);if(!people.length)return toast("Saved in the app. No administrator to email.");
const text=title+"\n\n"+body,intl=p=>{const d=String(p||"").replace(/\D/g,"");return d.startsWith("0")?"254"+d.slice(1):d};
showModal("Sent in the app",`<p>You can also send it by email or WhatsApp.</p><button type="button" class="btn outline full" id="mailAll">Email ${people.length} administrator(s)</button>${people.filter(p=>p.phone).map(p=>`<button type="button" class="btn outline full" data-wa="${esc(intl(p.phone))}">WhatsApp ${esc(p.name||p.email)}</button>`).join("")}<div class="modal-actions"><button type="button" class="btn solid" id="doneSend">Done</button></div>`);
$("mailAll").onclick=()=>{location.href=`mailto:?bcc=${people.map(p=>encodeURIComponent(p.email)).join(",")}&subject=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`};
document.querySelectorAll("[data-wa]").forEach(b=>b.onclick=()=>{location.href=`whatsapp://send?phone=${b.dataset.wa}&text=${encodeURIComponent(text)}`});
$("doneSend").onclick=closeModal}

/* ---------- Support requests (super admin and client administrators) ---------- */
const ticketFilter={status:"",org:""};
const tone=s=>s==="resolved"?"active":s==="open"?"suspended":"pending";
async function renderSupport(el){
const boss=window.SUNRISE_ROLE==="super_admin";
el.innerHTML=`<div class="page-head"><div><h2>Support &amp; Assistance</h2><p>${boss?"Requests and complaints from client administrators":"Ask for help or report a problem"}</p></div>${boss?"":'<button class="btn solid" id="newTicket">＋ New request</button>'}</div><div id="tickets"><div class="panel">Loading…</div></div>`;
if(!boss){$("newTicket").onclick=openTicket;const h=[supportInfo.phone,supportInfo.email].filter(Boolean);if(h.length)el.querySelector(".page-head p").textContent="Ask for help, report a problem, or reach "+(supportInfo.platform||"support")+": "+h.join(" · ")}
const box=$("tickets");let all;
try{all=await rpc("ticket_list")}catch(x){box.innerHTML=`<div class="panel">${esc(x.message)}</div>`;return}
if(!box.isConnected)return;
function draw(){
const list=all.filter(t=>(!ticketFilter.status||t.status===ticketFilter.status)&&(!ticketFilter.org||t.org===ticketFilter.org));
const count=s=>all.filter(t=>t.status===s).length;
const select=(k,label,values)=>`<label>${label}<select data-key="${k}"><option value="">All</option>${values.map(v=>`<option${v===ticketFilter[k]?" selected":""}>${esc(v)}</option>`).join("")}</select></label>`;
box.innerHTML=`<div class="stats">${[["Unresolved",count("open")+count("in progress")],["Open",count("open")],["In progress",count("in progress")],["Resolved",count("resolved")]].map(([l,n])=>`<div class="stat"><small>${l}</small><strong>${n}</strong></div>`).join("")}</div>
<div class="panel org-panel"><div class="form-grid">${select("status","Status",["open","in progress","resolved"])}${boss?select("org","Organization",[...new Set(all.map(t=>t.org))].sort()):""}</div></div>
<div class="panel org-panel"><h3>${boss?"Support history":"My organization's requests"}</h3>${list.length?list.map(t=>`<div class="p-row"><span><b>${esc(t.subject)}</b><small>${esc(t.category)} · ${boss?esc(t.org)+" · ":""}${esc(t.email)} · ${when(t.updated_at)}</small></span><span class="acts"><span class="badge s-${tone(t.status)}">${t.status}</span><button class="btn outline" data-open="${esc(t.id)}">Open</button></span></div>`).join(""):'<p class="p-none">No requests.</p>'}</div>`}
box.onchange=e=>{const k=e.target.dataset.key;if(k){ticketFilter[k]=e.target.value;draw()}};
box.onclick=e=>{const b=e.target.closest("[data-open]");if(b)viewTicket(all.find(t=>t.id===b.dataset.open),boss)};
draw()}
function openTicket(){
showModal("New request",`<label>Type<select name="category"><option>Support request</option><option>Complaint</option><option>Problem</option></select></label><label>Subject<input name="subject" required maxlength="120"></label><label>Message<textarea name="body" rows="5" required maxlength="4000"></textarea></label><div class="modal-actions"><button type="button" class="btn outline" id="cancelForm">Cancel</button><button class="btn solid">Send</button></div>`);
$("cancelForm").onclick=closeModal;
$("recordForm").onsubmit=async e=>{e.preventDefault();const f=Object.fromEntries(new FormData(e.target)),b=e.target.querySelector(".solid");b.disabled=true;try{await rpc("ticket_create",{p_category:f.category,p_subject:f.subject,p_body:f.body});closeModal();render();toast("Request sent")}catch(x){toast(x.message);b.disabled=false}}}
function viewTicket(t,boss){
showModal(t.subject,`<p class="p-none">${esc(t.category)} · ${esc(t.org)} · <span class="badge s-${tone(t.status)}">${t.status}</span></p>${t.messages.map(m=>`<div class="msg${m.from_super?" mine":""}"><small>${m.from_super?"Super Admin":esc(m.sender)} · ${when(m.at)}</small><p>${esc(m.body)}</p></div>`).join("")}<label>Reply<textarea name="body" rows="3" required maxlength="4000"></textarea></label><div class="modal-actions"><button type="button" class="btn outline" id="cancelForm">Close</button>${boss?`<button type="button" class="btn outline" id="setStatus">${t.status==="resolved"?"Reopen":"Mark resolved"}</button>`:""}<button class="btn solid">Send reply</button></div>`);
$("cancelForm").onclick=closeModal;
if(boss)$("setStatus").onclick=async()=>{try{await rpc("ticket_status",{p_id:t.id,p_status:t.status==="resolved"?"open":"resolved"});closeModal();render()}catch(x){toast(x.message)}};
$("recordForm").onsubmit=async e=>{e.preventDefault();const b=e.target.querySelector(".solid");b.disabled=true;try{await rpc("ticket_reply",{p_id:t.id,p_body:e.target.elements.body.value});closeModal();render();toast("Reply sent")}catch(x){toast(x.message);b.disabled=false}}}

/* ---------- Super admin: system configuration ---------- */
function passwordProblem(p){const min=Math.max(8,config.min_length||8);if(p.length<min)return`Use at least ${min} characters.`;if(config.need_upper&&!/[A-Z]/.test(p))return"Include a capital letter.";if(config.need_number&&!/\d/.test(p))return"Include a number.";return""}
const shrinkImage=file=>new Promise((ok,no)=>{const i=new Image();i.onload=()=>{const k=Math.min(1,256/Math.max(i.width,i.height)),c=document.createElement("canvas");c.width=Math.round(i.width*k);c.height=Math.round(i.height*k);c.getContext("2d").drawImage(i,0,0,c.width,c.height);URL.revokeObjectURL(i.src);ok(c.toDataURL("image/png"))};i.onerror=()=>no(new Error("That file is not a picture"));i.src=URL.createObjectURL(file)});
async function renderConfig(el){
el.innerHTML=`<div class="page-head"><div><h2>System Configuration</h2><p>Settings for the whole platform</p></div></div><div id="config"><div class="panel">Loading…</div></div>`;
const box=$("config");let saved;
try{saved=await rpc("platform_config")}catch(x){box.innerHTML=`<div class="panel">${esc(x.message)}</div>`;return}
config=saved||{};let logo=config.logo||"";
let groups=[],down=[];try{[groups,down]=await Promise.all([rpc("org_list"),rpc("maintenance_orgs")])}catch(x){toast(x.message)}
const t0=Date.now();
const[db,storage,auth]=await Promise.all([sb.rpc("is_locked").then(r=>!r.error,()=>false),sb.storage.listBuckets().then(r=>!r.error,()=>false),fetch(supabaseConfig.url+"/auth/v1/settings",{headers:{apikey:supabaseConfig.anonKey}}).then(r=>r.json()).catch(()=>null)]);
if(!box.isConnected)return;
const text=(n,l,v,extra="")=>`<label>${l}<input name="${n}" value="${esc(v??"")}" ${extra}></label>`;
const check=(n,l,v)=>`<label class="check"><input type="checkbox" name="${n}"${v?" checked":""}> ${l}</label>`;
const row=(l,ok,note)=>`<div class="p-row"><span><i class="dot ${ok?"ok":"bad"}"></i>${l}</span><small>${note}</small></div>`;
box.innerHTML=`<form id="configForm"><div class="p-grid three">
<div class="panel"><h3>Name &amp; logo</h3>${text("name","Platform name",config.name||"Groups & Saccos")}<label>Platform logo<input type="file" name="logo" accept="image/*"></label><img class="logo-preview" id="logoPreview" alt="Platform logo" src="${esc(logo||"assets/superadmin-logo.png")}">${text("support_email","Support email",config.support_email,'type="email"')}${text("support_phone","Support phone",config.support_phone,'type="tel"')}</div>
<div class="panel"><h3>Password policy</h3>${text("min_length","Minimum length",config.min_length||8,'type="number" min="8" max="64"')}${check("need_upper","Require a capital letter",config.need_upper)}${check("need_number","Require a number",config.need_number)}<h3>Default account settings</h3>${text("temp_days","Temporary password lasts (days)",config.temp_days||7,'type="number" min="1" max="30"')}<label>Default role<select name="default_role">${opts(["Chairman","Secretary","Treasurer"],config.default_role||"Chairman")}</select></label><label>Default plan<select name="default_plan">${opts(["Free","Basic","Premium","Enterprise"],config.default_plan||"Free")}</select></label></div>
<div class="panel"><h3>Maintenance mode</h3>${check("maintenance","All groups and saccos",config.maintenance)}<p class="p-none">Or tick only the groups to put under maintenance:</p>${groups.map(o=>`<label class="check"><input type="checkbox" name="downOrg" value="${esc(o.id)}"${down.includes(o.id)?" checked":""}> ${esc(o.name)}</label>`).join("")}<p class="p-none">Chairman, Secretary, Treasurer and members are signed out and blocked. You keep access.</p><label>Message to clients<textarea name="maintenance_message" rows="3">${esc(config.maintenance_message||"")}</textarea></label></div></div>
<button class="btn solid">Save settings</button></form>
<div class="p-grid three"><div class="panel"><h3>Configuration status</h3>${row("Database",db,db?"Connected · "+(Date.now()-t0)+" ms":"Not responding")}${row("File storage",storage,storage?"Connected":"Not responding")}</div>
<div class="panel"><h3>Authentication &amp; email</h3>${auth?row("Public sign-up",auth.disable_signup,auth.disable_signup?"Off (recommended)":"On: turn it off")+row("Email sign-in",auth.external?.email,auth.external?.email?"Enabled":"Disabled"):row("Sign-in service",false,"Not responding")}<p class="p-none">Email sending is set up on the server. Keys are never stored in the app.</p></div>
<div class="panel"><h3>Backup</h3><p class="p-none">Download a copy of all platform records and keep it somewhere safe. It contains personal and money data.</p><button class="btn outline" id="backupBtn">Download backup</button></div></div>`;
const form=$("configForm"),f=form.elements;
f.logo.onchange=async()=>{if(!f.logo.files[0])return;try{logo=await shrinkImage(f.logo.files[0]);$("logoPreview").src=logo}catch(x){toast(x.message)}};
form.onsubmit=async e=>{e.preventDefault();const next={name:f.name.value.trim(),logo,support_email:f.support_email.value,support_phone:f.support_phone.value,min_length:Number(f.min_length.value),need_upper:f.need_upper.checked,need_number:f.need_number.checked,temp_days:Number(f.temp_days.value),default_role:f.default_role.value,default_plan:f.default_plan.value,maintenance_message:f.maintenance_message.value};
try{await rpc("config_save",{p_config:next,p_maintenance:f.maintenance.checked});await rpc("maintenance_set",{p_orgs:[...form.querySelectorAll("[name=downOrg]:checked")].map(x=>x.value)});config={...next,maintenance:f.maintenance.checked};setBrand(true);toast("Settings saved")}catch(x){toast(x.message)}};
$("backupBtn").onclick=async e=>{e.target.disabled=true;try{const data=await rpc("platform_backup"),link=document.createElement("a");link.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:"application/json"}));link.download="platform-backup-"+new Date().toLocaleDateString("en-CA")+".json";link.click();setTimeout(()=>URL.revokeObjectURL(link.href),5000);toast("Backup downloaded")}catch(x){toast(x.message)}e.target.disabled=false}}

/* ---------- Super admin: chairman accounts ---------- */
let clientQuery="";
const when=d=>d?new Date(d).toLocaleString("en-GB",{day:"numeric",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit"}):"Never";
const clientStatus=c=>c.revoked_at?["Revoked","deactivated"]:c.suspended?["Suspended","suspended"]:c.must_change_password?(c.expired?["Temporary password expired","deactivated"]:[c.last_sign_in_at?"Password not changed":"Invited","pending"]):c.profile_done?["Active","active"]:["Profile not completed","pending"];
async function renderUsers(el){
el.innerHTML=`<div class="page-head"><div><h2>Users</h2><p>Register members so they can sign in to their portal.</p></div></div>`;
if(!sb||demo||window.SUNRISE_ROLE!=="chairman")return;
const{data:org,error}=await sb.rpc("my_org");
if(active!=="users"||!el.isConnected)return;
if(error||!org)return toast(error?error.message:"No group is assigned to your account.");
const list=document.createElement("div");list.className="panel";list.innerHTML="<h3>Registered members</h3><div>Loading…</div>";
const body=list.lastElementChild;
const load=async()=>{const[users]=await Promise.all([sb.rpc("chairman_users"),loadMembers()]);if(!body.isConnected)return;
const all=members().sort((a,b)=>a.name.localeCompare(b.name));
body.innerHTML=all.length?all.map(m=>{const u=(users.data||[]).find(x=>x.name===m.name&&x.phone===m.phone);return`<button type="button" class="d-row" data-edit="${esc(m.id)}" style="width:100%;background:none;border:0;text-align:left;cursor:pointer;font:inherit"><span>${esc(m.name)}<br><small>${esc(m.phone)}</small></span><b style="color:${u&&!u.signed_in?"#b45309":"#047857"}">${u?u.signed_in?"✓ Successful":"Awaiting first login":"Edit ›"}</b></button>`}).join(""):'<p class="p-none">No members registered yet.</p>'};
body.onclick=e=>{const b=e.target.closest("[data-edit]");if(b)openMember(b.dataset.edit)};
await memberRegister(sb,el,org,load);
if(el.isConnected&&active==="users")leaderUnlock(sb,el,el.lastElementChild,toast,load);
if(active!=="users"||!el.isConnected)return;
el.append(list);load();
const timer=setInterval(()=>{if(active!=="users"||!list.isConnected||window.SUNRISE_ROLE!=="chairman")return clearInterval(timer);load()},20000)}
async function renderChairmen(el){
el.innerHTML=`<div class="page-head"><div><h2>Client accounts</h2><p>Register client administrators and issue their logins.</p></div><button class="btn solid" id="addChair">＋ Register client administrator</button></div><div class="panel org-panel"><div class="toolbar"><input id="clientSearch" type="search" placeholder="Search by name, email or organization…" autocomplete="off"></div><div id="chairList">Loading…</div></div>`;
$("addChair").onclick=()=>openChair();
const box=$("chairList");let all;
let groups=[];
try{[all,groups]=await Promise.all([rpc("client_list"),rpc("org_list")])}catch(x){box.textContent=x.message;return}
if(!box.isConnected)return;
function draw(){const q=clientQuery.trim().toLowerCase(),list=all.filter(c=>!q||[c.full_name,c.email,c.org_name].join(" ").toLowerCase().includes(q));
const row=c=>{const[label,tone]=clientStatus(c);return`<tr><td><b>${esc(c.full_name||c.email)}</b><br><small>${esc(c.email)}${c.phone?" · "+esc(c.phone):""}</small></td><td>${esc(c.client_role)}</td><td><span class="badge s-${tone}">${label}</span></td><td>${c.last_sign_in_at?new Date(c.last_sign_in_at).toLocaleString("en-GB",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"}):"Never"}</td><td><div class="acts" data-email="${esc(c.email)}"><button class="btn outline" data-act="view">View</button>${c.revoked_at?'<button class="btn danger" data-act="remove">Delete record</button>':`${c.must_change_password?'<button class="btn outline" data-act="resend">Resend invitation</button>':'<button class="btn outline" data-act="reset">Reset password</button>'}<button class="btn outline" data-act="${c.suspended?"activate":"suspend"}">${c.suspended?"Reactivate":"Suspend"}</button><button class="btn danger" data-act="revoke">Revoke access</button><button class="btn danger" data-act="remove">Delete</button>`}</div></td></tr>`};
const names=[...new Set([...(q?[]:groups.map(g=>g.name)),...list.map(c=>c.org_name||"Not assigned")])];
box.innerHTML=names.length?names.map(n=>{const people=list.filter(c=>(c.org_name||"Not assigned")===n);return`<h3>${esc(n)}</h3>`+(people.length?`<div class="table-wrap"><table class="org-table"><thead><tr><th>Client</th><th>Role</th><th>Status</th><th>Last login</th><th>Actions</th></tr></thead><tbody>${people.map(row).join("")}</tbody></table></div>`:'<p class="p-none">No officers registered.</p>')}).join(""):'<p class="p-none">No client administrator found.</p>'}
$("clientSearch").value=clientQuery;$("clientSearch").oninput=e=>{clientQuery=e.target.value;draw()};draw();
box.onclick=async e=>{const b=e.target.closest("[data-act]");if(!b)return;const act=b.dataset.act,email=b.parentElement.dataset.email,c=all.find(x=>x.email===email);
if(act==="view")return viewClient(c);
if(act!=="activate"&&b.dataset.sure!=="1"){b.dataset.sure="1";b.textContent="Tap to confirm";return}
b.disabled=true;try{
if(act==="suspend"||act==="activate"){await rpc("client_suspend",{p_email:email,p_suspended:act==="suspend"});toast(act==="suspend"?"Account suspended":"Account activated");render()}
else if(act==="remove"){await adminCall({action:"remove",email});toast("Record deleted");render()}
else if(act==="revoke"){await rpc("client_revoke",{p_email:email});toast("Access revoked");render()}
else{const r=await adminCall({action:"reset",email});render();showTemp({...r,name:c.full_name,phone:c.phone,org:c.org_name})}
}catch(x){toast(x.message);b.disabled=false}}}
async function viewClient(c){
const rows=[["Name",c.full_name||"—"],["Email",c.email],["Phone",c.phone||"—"],["Organization",c.org_name||"Not assigned"],["Role",c.client_role],["Status",clientStatus(c)[0]],["Account created",when(c.created_at)],["Last login",when(c.last_sign_in_at)]];
showModal("Account details",`${rows.map(([k,v])=>`<p class="d-row"><span>${k}</span><b>${esc(v)}</b></p>`).join("")}<h3>Login history</h3><div id="logins">Loading…</div><div class="modal-actions"><button type="button" class="btn solid" id="closeView">Close</button></div>`);
$("closeView").onclick=closeModal;
const box=$("logins");try{const l=await rpc("client_logins",{p_email:c.email});box.innerHTML=l.length?l.map(x=>`<p class="d-row"><span>${esc(x.device)}</span><b>${when(x.at)}</b></p>`).join(""):'<p class="p-none">No sign-ins recorded yet.</p>'}catch(x){box.textContent=x.message}}
async function openChair(orgId){
let orgs;try{orgs=await rpc("org_list")}catch(x){return toast(x.message)}
if(!orgs.length)return toast("Register a Group or Sacco first.");
showModal("Register client administrator",`<div class="form-grid"><label>Organization<select name="org" required>${orgs.map(o=>`<option value="${esc(o.id)}">${esc(o.name)}${o.status==="active"?"":" ("+o.status+")"}</option>`).join("")}</select></label><label>Account role<select name="role">${opts(["Chairman","Secretary","Treasurer"],config.default_role||"Chairman")}</select></label><label>Full name<input name="name" required></label><label>Email address<input name="email" type="email" required></label><label>Phone number<input name="phone" type="tel" required></label></div><p class="p-none">The organization must be Active before the client can sign in.</p><div class="modal-actions"><button type="button" class="btn outline" id="cancelForm">Cancel</button><button class="btn solid">Generate temporary password</button></div>`);
$("cancelForm").onclick=closeModal;
const f=$("recordForm");if(typeof orgId==="string")f.elements.org.value=orgId;
f.onsubmit=async e=>{e.preventDefault();const d=Object.fromEntries(new FormData(f)),b=f.querySelector(".solid");b.disabled=true;
try{const r=await adminCall({action:"create",name:d.name,email:d.email});
try{await rpc("client_setup",{p_email:r.email,p_org:d.org,p_role:d.role,p_phone:d.phone})}catch(x){toast("Account made but details not saved: "+x.message)}
render();showTemp({...r,name:d.name,phone:d.phone,org:orgs.find(o=>o.id===d.org)?.name})}catch(x){toast(x.message);b.disabled=false}}}
function showTemp({email,password,name,phone,org}){
const msg=`Hello ${name||""},\n\nYour ${org||"Group/Sacco"} account is ready.\nEmail: ${email}\nTemporary password: ${password}\n\nOpen the Groups & Saccos app, sign in, then create your own password. The temporary password expires in ${config.temp_days||7} days.`;
let digits=String(phone||"").replace(/\D/g,"");if(digits.startsWith("0"))digits="254"+digits.slice(1);
showModal("Login credentials",`<p>The password is shown only now.</p><p>Email: <b>${esc(email)}</b></p><p>Temporary password: <b class="temp-pass">${esc(password)}</b></p><div class="modal-actions"><button type="button" class="btn outline" id="mailTemp">Send by email</button>${digits?'<button type="button" class="btn outline" id="waTemp">Send by WhatsApp</button>':""}<button type="button" class="btn outline" id="copyTemp">Copy</button><button type="button" class="btn solid" id="doneTemp">Done</button></div>`);
$("mailTemp").onclick=()=>{location.href=`mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent("Your account login")}&body=${encodeURIComponent(msg)}`};
if(digits)$("waTemp").onclick=()=>{location.href=`whatsapp://send?phone=${digits}&text=${encodeURIComponent(msg)}`};
$("copyTemp").onclick=()=>navigator.clipboard.writeText(msg).then(()=>toast("Copied"),()=>toast("Could not copy. Write it down."));
$("doneTemp").onclick=closeModal}

async function showApp(){$("authView").classList.add("hidden");$("appView").classList.remove("hidden");$("year").textContent=new Date().getFullYear();$("connectionState").textContent=demo?"Demo preview":window.SUNRISE_ROLE==="super_admin"?"● Super Admin":"● Online";await load();render()}
async function load(){if(demo){try{records={...records,...JSON.parse(localStorage.getItem("sunrise360_demo")||"{}")}}catch{}return}if(!sb)return;for(const k of Object.keys(records)){records[k]=[];try{for(let from=0;;from+=1000){const{data,error}=await sb.from(k).select("*").order("created_at").order("id").range(from,from+999);if(error)throw error;records[k].push(...data);if(data.length<1000)break}}catch(e){console.warn(e);toast("Could not load "+k+": "+e.message)}}}
async function loadMembers(){if(demo||!sb)return;try{const all=[];for(let from=0;;from+=1000){const{data,error}=await sb.from("members").select("*").order("created_at").order("id").range(from,from+999);if(error)throw error;all.push(...data);if(data.length<1000)break}records.members=all}catch(e){console.warn(e)}}
async function dbRun(query){const{data,error}=await query.select().single();if(error)throw error;return data}

/* ---------- Generic tables (contributions, loans, transactions) ---------- */
function table(k,a){if(!a.length)return'<div class="empty">No records yet. Add the first record.</div>';let cols=["date","member","amount","note"];return`<div class="table-wrap"><table><thead><tr>${cols.map(c=>`<th>${c}</th>`).join("")}</tr></thead><tbody>${a.map(r=>`<tr>${cols.map(c=>`<td>${c==="amount"?money(r[c]):esc(r[c]??"—")}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`}

function render(){let el=$("pageContent");$("pageTitle").textContent=pages[active];const boss=window.SUNRISE_ROLE==="super_admin";el.classList.toggle("home",active==="dashboard"&&!boss);
if(/^treasurer$/i.test(window.SUNRISE_ROLE||"")){$("pageTitle").textContent="Treasurer Portal";treasurerRender({sb,toast,render,wirePassword,email:user?.email,hostId:"pageContent",name:window.SUNRISE_NAME||user?.email||"Treasurer"});return}
if(/^secretary$/i.test(window.SUNRISE_ROLE||"")){$("pageTitle").textContent="Secretary Portal";secretaryRender({sb,toast,render,wirePassword,email:user?.email,hostId:"pageContent",name:window.SUNRISE_NAME||user?.email||"Secretary"});return}
if(boss&&active==="dashboard"){renderPlatform(el);return}
if(active==="clear"){if(boss)renderClear(el,{sb,rpc,toast,esc});return}
if(active==="dashboard")el.innerHTML=`<div class="page-head"><div><h2>Good day 👋</h2><p>Here's the group's financial overview.</p></div><button class="btn solid" data-add="contributions">＋ Record contribution</button></div><div class="stats"><div class="stat"><small>Registered members</small><strong>${records.members.length}</strong></div><div class="stat"><small>Total contributions</small><strong>${money(totalContrib())}</strong></div><div class="stat"><small>Loans issued</small><strong>${money(sum(records.loans)+members().reduce((n,m)=>n+m.loan,0))}</strong></div><div class="stat"><small>Transactions</small><strong>${records.transactions.length+records.contributions.length}</strong></div></div><div class="panel"><h3>Recent contributions</h3>${table("contributions",records.contributions.slice(-5).reverse())}</div>`;
else if(active==="members"){renderMembers(el);loadMembers().then(()=>{if(active==="members"&&$("memberTable"))renderMemberTable()})}
else if(active==="chairmen")renderChairmen(el);
else if(active==="users")renderUsers(el);
else if(active==="orgs")renderOrgs(el);
else if(active==="subs")renderSubs(el);
else if(active==="sms")renderSms(el);
else if(active==="usage")renderUsage(el);
else if(active==="security")renderSecurity(el);
else if(active==="logs")renderLogs(el);
else if(active==="notices")renderNotices(el);
else if(active==="support")renderSupport(el);
else if(active==="profile")renderProfile(el);
else if(active==="register"){el.innerHTML=`<div class="page-head"><div><h2>Group Registration</h2><p>Create a login for a Group administrator</p></div></div><div class="panel"><p class="p-none">1. Register the organization under Groups &amp; Saccos and activate it.<br>2. Register its administrator here.<br>3. Send them the temporary password.</p><button class="btn solid" id="startRegister">＋ Register client administrator</button></div>`;$("startRegister").onclick=()=>openChair()}
else if(active==="settings"&&boss)renderConfig(el);
else if(active==="settings"&&sb&&!demo&&window.SUNRISE_ROLE==="chairman"){el.innerHTML=`<div class="panel"><h2>${esc(window.ORG_NAME)}</h2><p>Signed in: ${esc(user.email)}</p><p>App version: <b>${esc(window.SUNRISE_VERSION||"—")}</b></p><button class="btn outline" id="checkUpdate">Check for updates</button></div>`;brandForm(sb,el,toast,window.ORG_NAME);$("checkUpdate").onclick=()=>location.reload()}
else if(["contributions","loans","transactions"].includes(active))el.innerHTML=`<div class="page-head"><div><h2>${pages[active]}</h2><p>Manage group ${active} records.</p></div><button class="btn solid" data-add="${active}">＋ Add ${active.slice(0,-1)}</button></div><div class="panel">${table(active,records[active])}</div>`;
else if(active==="reports")el.innerHTML=`<div class="page-head"><div><h2>Financial reports</h2><p>Summary of recorded activity.</p></div></div><div class="stats"><div class="stat"><small>Contributions</small><strong>${money(totalContrib())}</strong></div><div class="stat"><small>Loans</small><strong>${money(sum(records.loans))}</strong></div><div class="stat"><small>Other transactions</small><strong>${money(sum(records.transactions))}</strong></div><div class="stat"><small>Members</small><strong>${records.members.length}</strong></div></div><div class="panel"><button class="btn outline" id="exportCsv">Export CSV</button></div>`;
else el.innerHTML=`<div class="panel"><h2>${boss?"Groups &amp; Saccos":"Sunrise 360 Development Group"}</h2><p>${boss?"Super Admin · Lead, Manage, Grow":"Sunrise 360 Group · Together We Grow"}</p><p>Signed in: ${esc(user?.email||"Demo administrator")}</p><p>Mode: ${demo?"Demo preview — this device only":"● Online"}</p><p>App version: <b>${esc(window.SUNRISE_VERSION||"—")}</b></p><button class="btn outline" id="checkUpdate">Check for updates</button><p class="hint">Test security settings before real financial use.</p></div>`;
if(active==="reports"&&sb&&!demo&&!boss)reportsPanel(sb,el,toast,records.members,[["No.","Member","Contributions after deductions","Loan balance"],...members().map(m=>[m.member_no,m.name,memberTotal(m)+sum(records.contributions.filter(c=>c.member_id===m.id)),m.loan])]);
if(active==="loans"&&sb&&!demo&&!boss){loanRequests(sb,el,toast);if(window.SUNRISE_ROLE==="chairman")loanApprovals(sb,el,toast)}
if(active==="dashboard"&&sb&&!demo&&window.SUNRISE_ROLE==="chairman")officerApprovals(sb,el,toast);
if(active==="transactions"&&sb&&!demo&&!boss)paymentRequests(sb,el,toast);
if(active==="dashboard"&&sb&&!demo&&!boss){announcementAdmin(sb,el,toast);meetingAdmin(sb,el,toast);requestAdmin(sb,el,toast);if(window.SUNRISE_ROLE==="chairman"){minutesPanel(sb,el,toast,"chairman");recordsPanel(sb,el,toast,"documents",false);recordsPanel(sb,el,toast,"letters",false);attendancePanel(sb,el,toast,false);eventsPanel(sb,el,toast,"chairman");electionsPanel(sb,el,toast,"chairman");auditPanel(sb,el)}}
el.querySelectorAll("[data-add]").forEach(b=>b.onclick=()=>openForm(b.dataset.add));if($("exportCsv"))$("exportCsv").onclick=exportCsv;if($("checkUpdate"))$("checkUpdate").onclick=async()=>{toast("Checking for updates…");const r=window.sunriseCheckUpdate?await window.sunriseCheckUpdate():"unavailable";toast(r==="available"?"Update available — tap Update now at the bottom":r==="latest"?"You are on the latest version":"Updates work in the installed app or the web address, not in this preview.")}}

/* ---------- Members page ---------- */
function renderMembers(el){
el.innerHTML=`<div class="page-head"><div><h2>Members</h2><p id="memberCount"></p></div><div class="head-actions"><button class="btn outline" id="importBtn">⬆ Import from Excel</button><button class="btn outline" id="exportMembers">⬇ Export CSV</button><button class="btn solid" id="addMember">＋ Add member</button></div></div>
<div class="panel"><div class="toolbar"><input id="memberSearch" type="search" placeholder="🔍 Search by name, phone, next of kin…" autocomplete="off"><select id="memberYear" aria-label="Contribution year">${Array.from({length:thisYear()-BASE_YEAR+2},(_,i)=>BASE_YEAR+i).map(y=>`<option${y===memberYear?" selected":""}>${y}</option>`).join("")}</select><div class="chips" id="memberChips"></div></div><div id="memberTable"></div></div>`;
$("memberSearch").value=memberQuery;$("memberSearch").oninput=e=>{memberQuery=e.target.value;renderMemberTable()};
$("memberYear").onchange=e=>{memberYear=Number(e.target.value);renderMemberTable()};
$("memberChips").onclick=e=>{const b=e.target.closest("[data-f]");if(!b)return;memberFilter=b.dataset.f;renderMemberTable()};
$("addMember").onclick=()=>openMember();$("importBtn").onclick=startImport;$("exportMembers").onclick=exportMembers;
$("memberTable").onclick=e=>{const r=e.target.closest("[data-edit]");if(r)openMember(r.dataset.edit)};
renderMemberTable()}

function renderMemberTable(){
const all=members(),q=memberQuery.trim().toLowerCase();
const nLoan=all.filter(m=>m.loan>0).length,nSet=all.filter(m=>m.settled).length;
$("memberChips").innerHTML=[["all","All ("+all.length+")"],["loan","With loan ("+nLoan+")"],["settled","Settled loans ("+nSet+")"]].map(([f,l])=>`<button type="button" class="chip${memberFilter===f?" on":""}" data-f="${f}">${l}</button>`).join("");
let list=all.filter(m=>(memberFilter==="all"||(memberFilter==="loan"?m.loan>0:!!m.settled))&&(!q||[m.member_no,m.name,m.phone,m.kin,m.kinPhone,m.settled].join(" ").toLowerCase().includes(q)));
$("memberCount").textContent=list.length===all.length?all.length+" registered members":"Showing "+list.length+" of "+all.length+" members";
if(!all.length){$("memberTable").innerHTML='<div class="empty">No members yet. Tap “Import from Excel” to load your current list, or “Add member”.</div>';return}
if(!list.length){$("memberTable").innerHTML='<div class="empty">No member matches your search.</div>';return}
const tot=Array(12).fill(0);let dT=0,iT=0,gT=0,lT=0;
const rows=list.map(m=>{const idx=all.indexOf(m)+1;const mv=yearMonths(m,memberYear);mv.forEach((v,i)=>tot[i]+=v);dT+=m.depositDed;iT+=m.interestDed;const t=memberTotal(m);gT+=t;lT+=m.loan;
return`<tr data-edit="${esc(m.id)}"><td class="num sticky1">${idx}</td><td class="sticky2"><b>${esc(m.name)}</b>${m.member_no?`<br><small>No. ${m.member_no}${m.status&&m.status!=="active"?" · "+(m.status==="left"?"Left":"Dormant"):""}</small>`:""}</td><td>${esc(m.phone)||"-"}</td><td>${esc(m.kin)||"-"}</td><td>${esc(m.kinPhone)||"-"}</td>${mv.map(v=>`<td class="num">${fmt(v)}</td>`).join("")}<td class="num">${fmt(m.depositDed)}</td><td class="num">${fmt(m.interestDed)}</td><td class="num tot">${fmt(t)}</td><td class="num">${fmt(m.loan)}</td><td class="settled">${esc(m.settled)||"-"}</td></tr>`}).join("");
$("memberTable").innerHTML=`<div class="table-wrap member-wrap"><table class="member-table"><thead><tr><th class="sticky1">No.</th><th class="sticky2">Member</th><th>Phone</th><th>Next of kin</th><th>Next of kin no.</th>${MONTHS.map(x=>`<th class="num">${x} ${memberYear}</th>`).join("")}<th class="num">Force/Vol loan deduction via deposit</th><th class="num">Force loan deduction via interest</th><th class="num">Totals</th><th class="num">Loan</th><th>Settled loan</th></tr></thead><tbody>${rows}</tbody><tfoot><tr><td class="sticky1"></td><td class="sticky2"><b>Total</b></td><td></td><td></td><td></td>${tot.map(v=>`<td class="num">${fmt(v)}</td>`).join("")}<td class="num">${fmt(dT)}</td><td class="num">${fmt(iT)}</td><td class="num tot">${fmt(gT)}</td><td class="num">${fmt(lT)}</td><td></td></tr></tfoot></table></div><p class="hint">Tap a row to edit or delete a member. Month columns show ${memberYear}. Totals = all years − loan deductions.</p>`}

function openMember(id){
const old=id?members().find(m=>m.id===id):null,m=old||blankMember();
showModal(old?"Edit member":"Add member",`<div class="form-grid"><label>Full name<input name="name" required></label><label>Phone number<input name="phone" type="tel"></label><label>Next of kin<input name="kin"></label><label>Next of kin number<input name="kinPhone" type="tel"></label><label>ID number<input name="id_number" inputmode="numeric"></label><label>Date of birth<input name="dob" type="date"></label></div><h4 class="form-sec">Monthly contributions ${memberYear} (KES)</h4><div class="form-grid months">${MONTHS.map((x,i)=>`<label>${x}<input name="m${i}" type="number" step="0.01"></label>`).join("")}</div><h4 class="form-sec">Loan</h4><div class="form-grid"><label>Force/Vol loan deduction via deposit<input name="depositDed" type="number" step="0.01"></label><label>Force loan deduction via interest<input name="interestDed" type="number" step="0.01"></label><label>Loan balance<input name="loan" type="number" step="0.01"></label><label>Settled loan note<input name="settled" placeholder="e.g. Settled Gube's loan balance"></label></div><div class="modal-actions">${old?'<button type="button" class="btn danger" id="delMember">Delete</button>':""}<button type="button" class="btn outline" id="cancelForm">Cancel</button><button class="btn solid">Save member</button></div>`,true);
const f=$("recordForm");const set=(n,v)=>{if(v)f.elements[n].value=v};
set("name",m.name);set("phone",m.phone);set("kin",m.kin);set("kinPhone",m.kinPhone);set("id_number",m.id_number);set("dob",m.dob);yearMonths(m,memberYear).forEach((v,i)=>set("m"+i,v));set("depositDed",m.depositDed);set("interestDed",m.interestDed);set("loan",m.loan);set("settled",m.settled);
$("cancelForm").onclick=closeModal;
if(old)$("delMember").onclick=async e=>{const b=e.target;if(b.dataset.sure!=="1"){b.dataset.sure="1";b.textContent="Tap again to confirm";return}try{await removeMember(id);closeModal();render();toast("Member deleted")}catch(x){toast("Delete failed: "+x.message)}};
f.onsubmit=async e=>{e.preventDefault();const d=Object.fromEntries(new FormData(f));const data={name:d.name.trim(),phone:d.phone.trim(),kin:d.kin.trim(),kinPhone:d.kinPhone.trim(),id_number:(d.id_number||"").trim(),dob:d.dob||null,months:MONTHS.map((_,i)=>toNum(d["m"+i])),depositDed:toNum(d.depositDed),interestDed:toNum(d.interestDed),loan:toNum(d.loan),settled:d.settled.trim()};try{await saveMember(withYear(data,old,memberYear),id);closeModal();render();toast("Member saved")}catch(x){toast("Save failed: "+x.message)}}}

async function saveMember(data,id){
if(demo){if(id){const i=records.members.findIndex(m=>m.id===id);records.members[i]={...records.members[i],...data,id}}else records.members.push({...data,id:"m"+Date.now().toString(36)+Math.random().toString(36).slice(2,6)});saveLocal();return}
if(id){const row=await dbRun(sb.from("members").update(data).eq("id",id));const i=records.members.findIndex(m=>m.id===id);records.members[i]=row}
else records.members.push(await dbRun(sb.from("members").insert(data)))}
async function removeMember(id){if(!demo)await dbRun(sb.from("members").delete().eq("id",id));records.members=records.members.filter(m=>m.id!==id);if(demo)saveLocal()}

/* ---------- Import from Excel ---------- */
function startImport(){
if(!window.XLSX)return toast("Excel reader did not load. Restart the app and try again.");
const inp=document.createElement("input");inp.type="file";inp.accept=".xlsx,.xls,.csv";
inp.onchange=async()=>{const file=inp.files[0];if(!file)return;try{const wb=XLSX.read(await file.arrayBuffer(),{type:"array"});const res=parseWorkbook(wb);if(!res)return toast("Could not find a members table. It needs a header row with “Members list” and month names.");previewImport(res,file.name)}catch(x){console.error(x);toast("Could not read that file: "+x.message)}};
inp.click()}

function parseWorkbook(wb){
for(const sn of wb.SheetNames){
const rows=XLSX.utils.sheet_to_json(wb.Sheets[sn],{header:1,defval:"",raw:true});
const hi=rows.findIndex(r=>{const h=r.map(c=>String(c).toLowerCase().trim());return h.some(x=>/^(members?( list)?|names?|member name|full name)$/.test(x))&&h.some(x=>x.startsWith("jan"))});
if(hi<0)continue;
const h=rows[hi].map(c=>String(c).toLowerCase().replace(/\s+/g," ").trim());
const find=fn=>h.findIndex(fn),kinWord=x=>/kin/.test(x),numWord=x=>/(\bno\b|no\.|number|phone|tel|contact|mobile)/.test(x);
const col={name:find(x=>/member|name/.test(x)&&!kinWord(x)),phone:find(x=>/phone|mobile|tel|contact/.test(x)&&!kinWord(x)),kin:find(x=>kinWord(x)&&!numWord(x)),kinPhone:find(x=>kinWord(x)&&numWord(x)),dep:find(x=>/deposit/.test(x)),int:find(x=>/interest/.test(x)),loan:find(x=>/^loan( balance)?$/.test(x)),settled:find(x=>/settled|remark|note/.test(x)),months:MONTHS.map(m=>find(x=>x.startsWith(m.toLowerCase())))};
if(col.settled<0&&col.loan>=0&&!h[col.loan+1])col.settled=col.loan+1;
const cell=(r,i)=>i>=0?r[i]:"",txt=v=>String(v??"").trim();
const phone=v=>{let s=txt(v).replace(/\.0$/,"");if(/^[17]\d{8}$/.test(s))s="0"+s;return s};
const out=[];
for(const r of rows.slice(hi+1)){const name=txt(cell(r,col.name));if(!name||/^(total|totals|grand total)/i.test(name))continue;
let settled=txt(cell(r,col.settled));if(/^[-\d.,\s]*$/.test(settled))settled="";
out.push({name,phone:phone(cell(r,col.phone)),kin:txt(cell(r,col.kin)),kinPhone:phone(cell(r,col.kinPhone)),months:col.months.map(i=>toNum(cell(r,i))),depositDed:toNum(cell(r,col.dep)),interestDed:toNum(cell(r,col.int)),loan:toNum(cell(r,col.loan)),settled})}
if(out.length)return{sheet:sn,list:out,missing:[["phone",col.phone],["next of kin",col.kin],["next of kin no.",col.kinPhone]].filter(x=>x[1]<0).map(x=>x[0])}}
return null}

function previewImport({sheet,list,missing},fname){
const have=new Map(members().map(m=>[m.name.toLowerCase(),m]));
const upd=list.filter(x=>have.has(x.name.toLowerCase())).length,add=list.length-upd,set=list.filter(x=>x.settled).length;
showModal("Import from Excel",`<p>Month columns will be saved as <b>${memberYear}</b>.</p><p><b>${esc(fname)}</b> · sheet “${esc(sheet)}”</p><p>Found <b>${list.length}</b> members: <b>${add}</b> new, <b>${upd}</b> already in the app (same name → updated). ${set?`<b>${set}</b> have a settled loan note.`:""}</p>${missing.length?`<p class="hint">Not in the file (left blank, add later): ${missing.join(", ")}.</p>`:""}<div class="modal-actions"><button type="button" class="btn outline" id="cancelForm">Cancel</button><button class="btn solid" id="doImport">Import ${list.length} members</button></div>`);
$("cancelForm").onclick=closeModal;
$("recordForm").onsubmit=async e=>{e.preventDefault();const b=$("doImport");b.disabled=true;let n=0;try{for(const x of list){const old=have.get(x.name.toLowerCase());const data=old?{...x,phone:x.phone||old.phone,kin:x.kin||old.kin,kinPhone:x.kinPhone||old.kinPhone}:x;await saveMember(withYear(data,old,memberYear),old?old.id:undefined);n++;if(n%10===0)b.textContent="Importing "+n+"/"+list.length+"…"}closeModal();render();toast("Imported "+n+" members")}catch(x){console.error(x);b.disabled=false;toast("Import stopped after "+n+": "+x.message)}}}

/* ---------- Generic add form (contributions, loans, transactions) ---------- */
function sendSms(){if(demo||!sb)return;sb.functions.invoke("send-sms").then(r=>{if(r.error)console.warn(r.error);else if(r.data&&r.data.no_credits)toast("Saved. No SMS credits left, the text is waiting.")}).catch(e=>console.warn(e))}
function openForm(k){const ms=[...records.members].sort((a,b)=>a.name.localeCompare(b.name));if(!ms.length)return toast("Add a member first.");const fs=[["amount","Amount (KES)","number"],["date","Date","date"],["note","Notes / reference","text"]];
showModal("Add "+k.slice(0,-1),`<div class="form-grid"><label>Member<select name="member_id" required><option value="">Select member</option>${ms.map(m=>`<option value="${esc(m.id)}">${esc(m.name)}${m.id_number?" - ID "+esc(m.id_number):""}</option>`).join("")}</select></label>${fs.map(([n,l,t])=>`<label>${l}<input name="${n}" type="${t}" ${n==="amount"?'min="0" step="0.01"':''} ${n==="date"?'value="'+new Date().toISOString().slice(0,10)+'"':''} required></label>`).join("")}</div><div class="modal-actions"><button type="button" class="btn outline" id="cancelForm">Cancel</button><button class="btn solid">Save record</button></div>`);
$("cancelForm").onclick=closeModal;
if(k==="transactions")($("recordForm").querySelector(".form-grid")||$("recordForm")).insertAdjacentHTML("afterbegin",'<label>Type<select name="kind"><option value="deposit">Deposit</option><option value="withdrawal">Withdrawal</option><option value="repayment">Loan repayment</option><option value="other">Other</option></select></label>');
$("recordForm").onsubmit=async e=>{e.preventDefault();let d=Object.fromEntries(new FormData(e.target));d.amount=Number(d.amount);d.member=ms.find(m=>m.id===d.member_id).name;try{if(demo){records[k].push(d);saveLocal()}else{records[k].push(await dbRun(sb.from(k).insert(d)));sendSms()}closeModal();render();toast("Record saved")}catch(x){toast("Save failed: "+x.message)}}}

/* ---------- Exports ---------- */
function download(name,rows){let blob=new Blob(["\ufeff"+rows.map(r=>r.map(v=>'"'+String(v??"").replace(/"/g,'""')+'"').join(",")).join("\n")],{type:"text/csv"}),a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download=name;a.click();URL.revokeObjectURL(a.href)}
function exportMembers(){download(`sunrise360-members-${memberYear}.csv`,[["No","Member","Phone","Next of kin","Next of kin no.",...MONTHS.map(x=>x+" "+memberYear),"Force/Vol loan deduction via deposit","Force loan deduction via interest","Totals","Loan","Settled loan"],...members().map((m,i)=>[i+1,m.name,m.phone,m.kin,m.kinPhone,...yearMonths(m,memberYear),m.depositDed,m.interestDed,memberTotal(m),m.loan,m.settled])])}
function exportCsv(){let rows=[["type","name/member","phone","email","amount","date","note"]];for(let[k,a]of Object.entries(records))for(let r of a){const m=k==="members"?norm(r):null;rows.push([k,r.name||r.member||"",r.phone||"",r.email||"",m?memberTotal(m):r.amount||"",r.date||"",r.note||m?.settled||""])}download("sunrise360-group.csv",rows)}

