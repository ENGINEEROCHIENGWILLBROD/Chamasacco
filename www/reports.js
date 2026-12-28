/* PDF and Excel reports. money: Chairman's rows, or null for the Secretary. */
const MARK=["present","absent","apology"];
function save(blob,name){const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000)}
export function excel(title,rows){const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(rows),"Report");
save(new Blob([XLSX.write(wb,{type:"array",bookType:"xlsx"})]),title+".xlsx")}
/* Small text-only PDF, so it works offline with no extra library. */
export function pdf(title,rows){
const clean=v=>String(v??"").replace(/[^\x20-\x7e]/g,"?");
const w=rows[0].map((_,i)=>Math.min(30,Math.max(...rows.map(r=>clean(r[i]).length))));
const line=r=>r.map((v,i)=>clean(v).slice(0,w[i]).padEnd(w[i])).join("  ");
const size=Math.min(10,770/(line(rows[0]).length*.6)),pages=[];
for(let i=1;i<rows.length||!pages.length;i+=40)pages.push([title+" - "+new Date().toLocaleDateString("en-GB"),"",line(rows[0]),...rows.slice(i,i+40).map(line)]);
const obj=["<</Type/Catalog/Pages 2 0 R>>","","<</Type/Font/Subtype/Type1/BaseFont/Courier>>"],kids=[];
for(const p of pages){const s=`BT /F1 ${size.toFixed(2)} Tf 12 TL 36 550 Td ${p.map(t=>`(${t.replace(/[\\()]/g,"\\$&")}) Tj T*`).join(" ")} ET`;
const n=obj.length+1;kids.push(n+" 0 R");
obj.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 842 595]/Resources<</Font<</F1 3 0 R>>>>/Contents ${n+1} 0 R>>`,`<</Length ${s.length}>>\nstream\n${s}\nendstream`)}
obj[1]=`<</Type/Pages/Kids[${kids.join(" ")}]/Count ${kids.length}>>`;
let out="%PDF-1.4\n";const at=obj.map((o,i)=>{const p=out.length;out+=`${i+1} 0 obj\n${o}\nendobj\n`;return p});
const x=out.length;out+=`xref\n0 ${obj.length+1}\n0000000000 65535 f \n${at.map(p=>String(p).padStart(10,"0")+" 00000 n \n").join("")}trailer\n<</Size ${obj.length+1}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`;
save(new Blob([out],{type:"application/pdf"}),title+".pdf")}

async function attendanceRows(sb,members){const all=[];
for(let i=0;;i+=1000){const{data,error}=await sb.from("attendance").select("meeting_id,member_id,status").order("meeting_id").order("member_id").range(i,i+999);
if(error)throw error;all.push(...data);if(data.length<1000)break}
return[["No.","Member","Present","Absent","Apology"],...members.map(m=>[m.member_no,m.name,...MARK.map(k=>all.filter(a=>a.member_id===m.id&&a.status===k).length)])]}

export function reportsPanel(sb,el,toast,members,money){
const box=document.createElement("div");el.appendChild(box);
const list=[...members].sort((a,b)=>(a.member_no||0)-(b.member_no||0));
const reports={"Membership register":()=>[["No.","Member","Phone","Status"],...list.map(m=>[m.member_no,m.name,m.phone,m.status])],
"Attendance summary":()=>attendanceRows(sb,list),...(money?{"Member balances":()=>money}:{})};
box.innerHTML=`<div class="panel"><h3>PDF and Excel reports</h3>${Object.keys(reports).map(n=>`<div class="p-row"><span><b>${n}</b></span><span><button class="btn outline" data-r="${n}" data-f="pdf">PDF</button> <button class="btn outline" data-r="${n}" data-f="xlsx">Excel</button></span></div>`).join("")}</div>`;
box.onclick=async e=>{const b=e.target.closest("[data-r]");if(!b)return;
try{const rows=await reports[b.dataset.r]();(b.dataset.f==="pdf"?pdf:excel)(b.dataset.r,rows)}catch(x){toast("Report failed: "+x.message)}}}
