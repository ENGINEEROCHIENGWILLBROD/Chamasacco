/* Downloadable receipts for money received and paid out (Treasurer). */
import{pdf}from"./reports.js";
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const kes=n=>"KES "+Number(n||0).toLocaleString("en-KE",{maximumFractionDigits:2});

export async function receiptsPage(sb,el,toast){
el.innerHTML="<p>Loading…</p>";
const res=await Promise.all(["tr_data","tr_loans","tr_money"].map(f=>sb.rpc(f)));
const bad=res.find(r=>r.error);if(bad){el.innerHTML=`<p>Could not load: ${esc(bad.error.message)}</p>`;return}
const[d,loans,money]=res.map(r=>r.data);
const live=x=>!x.reversed&&!x.reverses;
const list=[
...d.entries.filter(live).map(e=>({ref:e.ref,date:e.date,who:e.member,what:e.category,amt:e.amount,method:e.method,code:e.pay_ref,out:false,by:e.recorded_by})),
...loans.payments.filter(live).map(x=>({ref:x.ref,date:x.date,who:x.member,what:"Loan repayment",amt:x.amount,method:x.method,code:x.pay_ref,out:false,by:x.recorded_by})),
...money.requests.filter(r=>r.status==="paid").map(r=>({ref:r.ref,date:r.paid_on,who:r.member||r.category,what:r.kind[0].toUpperCase()+r.kind.slice(1),amt:r.amount,method:r.method,code:r.pay_ref,out:true,by:r.created_by,ok:r.decided_by}))
].sort((a,b)=>b.date.localeCompare(a.date)||b.ref.localeCompare(a.ref));
el.innerHTML=`<h2>Receipts</h2><div class="panel"><label>Search<input type="search" placeholder="Name or receipt number"></label><div data-list></div></div>`;
const box=el.querySelector("[data-list]"),search=el.querySelector("input");
const draw=()=>{const t=search.value.toLowerCase();box.innerHTML=list.filter(r=>`${r.who} ${r.ref} ${r.code}`.toLowerCase().includes(t)).slice(0,100).map(r=>`<div class="p-row"><span><b>${esc(r.who)} · ${kes(r.amt)}</b><small>${r.date} · ${esc(r.what)} · ${esc(r.ref)}</small></span><button class="btn outline" data-ref="${esc(r.ref)}">Download</button></div>`).join("")||"<p>No receipts.</p>"};
search.oninput=draw;draw();
box.onclick=e=>{const b=e.target.closest("[data-ref]");if(!b)return;const r=list.find(x=>x.ref===b.dataset.ref);
try{pdf(`${r.out?"Payment voucher":"Receipt"} ${r.ref}`,[["Item","Details"],["Group",window.ORG_NAME||""],["Number",r.ref],["Date",r.date],[r.out?"Paid to":"Received from",r.who],["For",r.what],["Amount",kes(r.amt)],["Method",r.method||"Not recorded"],["Reference",r.code||"-"],["Recorded by",r.by],...(r.ok?[["Approved by",r.ok]]:[])])}catch(x){toast("Download failed: "+x.message)}}}
