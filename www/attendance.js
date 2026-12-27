/* Meeting attendance. canEdit: Secretary marks. Otherwise read only (Chairman). */
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const MARK={present:"Present",absent:"Absent",apology:"Apology"};

export async function attendancePanel(sb,el,toast,canEdit){
const box=document.createElement("div");el.appendChild(box);
const[mt,mm]=await Promise.all([sb.from("meetings").select("id,title,meet_at").order("meet_at",{ascending:false}).limit(50),
canEdit?sb.rpc("sec_members"):sb.from("members").select("id,name,member_no,status").order("name")]);
if(mt.error||mm.error){box.innerHTML=`<div class="panel"><p>Attendance is not available yet.</p></div>`;return}
box.innerHTML=`<div class="panel"><h3>Attendance</h3><label>Meeting<select data-meet><option value="">Choose a meeting</option>${mt.data.map(m=>`<option value="${esc(m.id)}">${esc(m.title)} · ${new Date(m.meet_at).toLocaleDateString("en-KE")}</option>`).join("")}</select></label><div data-list></div></div>`;
const pick=box.querySelector("[data-meet]"),out=box.querySelector("[data-list]");
pick.onchange=async()=>{const id=pick.value;out.innerHTML="";if(!id)return;
const{data,error}=await sb.from("attendance").select("member_id,status").eq("meeting_id",id);
if(pick.value!==id)return;
if(error){out.innerHTML="<p>Could not load.</p>";return}
const have=Object.fromEntries(data.map(a=>[a.member_id,a.status]));
const list=(mm.data||[]).filter(m=>have[m.id]||(canEdit&&m.status!=="left"));
const total=Object.keys(MARK).map(k=>`${MARK[k]}: ${data.filter(a=>a.status===k).length}`).join(" · ");
out.innerHTML=`<p>${total}</p><form>${list.map(m=>`<div class="p-row"><span><b>${m.member_no?m.member_no+". ":""}${esc(m.name)}</b></span>${canEdit?`<select name="${esc(m.id)}"><option value="">Not marked</option>${Object.entries(MARK).map(([k,l])=>`<option value="${k}"${have[m.id]===k?" selected":""}>${l}</option>`).join("")}</select>`:`<small>${MARK[have[m.id]]}</small>`}</div>`).join("")||"<p>Nothing marked yet.</p>"}${canEdit&&list.length?'<button class="btn solid">Save attendance</button>':""}</form>`;
out.querySelector("form").onsubmit=async e=>{e.preventDefault();
const marks=Object.fromEntries([...new FormData(e.target)].filter(([,v])=>v));
const{error}=await sb.rpc("sec_save_attendance",{p_meeting:id,p:marks});
if(error)return toast("Save failed: "+error.message);toast("Attendance saved");pick.onchange()}}}
