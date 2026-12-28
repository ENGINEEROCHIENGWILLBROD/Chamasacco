/* Treasurer financial reports, built from the database records. */
import{excel,pdf}from"./reports.js";
import{arrears}from"./loans.js";
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const today=()=>new Date().toLocaleDateString("en-CA",{timeZone:"Africa/Nairobi"});
const back=n=>{const d=new Date(today()+"T12:00:00Z");d.setUTCDate(d.getUTCDate()-n);return d.toISOString().slice(0,10)};
const n=Number,sum=a=>Math.round(a.reduce((t,x)=>t+n(x),0)*100)/100;

export async function reportsPage(sb,el,toast){
el.innerHTML="<p>Loading…</p>";
const res=await Promise.all(["tr_data","tr_cashbook","tr_loans","tr_money","tr_fines"].map(f=>sb.rpc(f)));
const bad=res.find(r=>r.error);if(bad){el.innerHTML=`<p>Could not load: ${esc(bad.error.message)}</p>`;return}
const[d,book,loans,money,fines]=res.map(r=>r.data),name=Object.fromEntries(d.members.map(m=>[m.id,m.name]));
let from,to,member;
const within=x=>x&&x>=from&&x<=to;
const cash=a=>{const all=book.filter(x=>!a||x.account===a);let b=sum(all.filter(x=>x.date<from).map(x=>x.amount));
return[["Date","Reference","Details","Account","Amount","Balance","Matched"],["","","Opening balance","","",b,""],...all.filter(x=>within(x.date)).map(x=>[x.date,x.ref,x.what,x.account,n(x.amount),b=sum([b,x.amount]),x.matched?"Yes":"No"])]};
const requests=k=>[["Date","Reference","Details","Amount","Status","Paid on"],...money.requests.filter(r=>r.kind===k&&within(r.created_at.slice(0,10))).map(r=>[r.created_at.slice(0,10),r.ref,r.member||r.category,n(r.amount),r.status,r.paid_on||""])];
const contrib=()=>[["Date","Member","Category","Amount","Method","Receipt"],...d.entries.filter(e=>within(e.date)).map(e=>[e.date,e.member,e.category,n(e.amount),e.method,e.ref])];
const portfolio=only=>[["Member","Principal","Total due","Paid","Balance","Arrears","Status"],...loans.loans.filter(l=>!only||arrears(l)>0).map(l=>[l.member,n(l.principal),n(l.total),n(l.paid),sum([l.total,-l.paid]),arrears(l),l.status])];
const owed=fines.filter(f=>!f.cancelled&&f.amount>f.paid);
const receipts=()=>{const g={};book.filter(x=>within(x.date)&&!/^(Moved|Opening)/.test(x.what)).forEach(x=>{const k=x.what.split(" · ")[0];g[k]=sum([g[k]||0,x.amount])});
const a=Object.entries(g);return[["Type","Received","Paid out"],...a.map(([k,v])=>[k,v>0?v:"",v<0?-v:""]),["Total",sum(a.map(x=>x[1]).filter(v=>v>0)),-sum(a.map(x=>x[1]).filter(v=>v<0))]]};
const reports={
"Cashbook":()=>cash(),"Bank reconciliation":()=>cash("Bank"),"M-Pesa reconciliation":()=>cash("M-Pesa"),
"Receipts and payments":receipts,
"Income and expenditure":()=>{const inc={};d.entries.filter(e=>within(e.date)&&!["Monthly","Special"].includes(e.category)).forEach(e=>inc[e.category]=sum([inc[e.category]||0,e.amount]));
inc["Loan interest"]=sum(loans.payments.filter(x=>within(x.date)).map(x=>{const l=loans.loans.find(v=>v.id===x.loan_id);return l?x.amount*(l.total-l.principal)/l.total:0}));
const out={};money.requests.filter(r=>r.kind==="expense"&&r.status==="paid"&&within(r.paid_on)).forEach(r=>out[r.category]=sum([out[r.category]||0,r.amount]));
const ti=sum(Object.values(inc)),to=sum(Object.values(out));return[["Item","Amount"],["INCOME",""],...Object.entries(inc),["Total income",ti],["EXPENDITURE",""],...Object.entries(out),["Total expenditure",to],["Surplus or deficit",sum([ti,-to])]]},"Contributions":contrib,
"Savings (today)":()=>[["Member","Savings"],...d.members.map(m=>[m.name,n(money.savings[m.id])])],
"Loan portfolio (today)":()=>portfolio(),"Loan arrears (today)":()=>portfolio(true),
"Loan repayments":()=>[["Date","Member","Amount","Method","Receipt"],...loans.payments.filter(x=>within(x.date)).map(x=>[x.date,x.member,n(x.amount),x.method,x.ref])],
"Withdrawals":()=>requests("withdrawal"),"Expenses":()=>requests("expense"),"Dividends":()=>requests("dividend"),
"Fines and penalties":()=>[["Date","Member","Category","Fine","Paid","Cancelled"],...fines.filter(f=>within(f.date)).map(f=>[f.date,f.member,f.category,n(f.amount),n(f.paid),f.cancelled])],
"Outstanding payments (today)":()=>[["Member","Type","Amount"],...loans.loans.filter(l=>arrears(l)>0).map(l=>[l.member,"Loan arrears",arrears(l)]),...owed.map(f=>[f.member,"Fine: "+f.category,sum([f.amount,-f.paid])])],
"Group position (today)":()=>[["Item","Amount"],...["Cash","Bank","M-Pesa",""].map(a=>[(a||"Unassigned")+" balance",sum(book.filter(x=>x.account===a).map(x=>x.amount))]),["Loans outstanding",sum(loans.loans.filter(l=>l.status==="disbursed").map(l=>l.total-l.paid))],["Fines owed",sum(owed.map(f=>f.amount-f.paid))],["Member savings",sum(Object.values(money.savings))]],
"Member statement":()=>{if(!member)throw new Error("Select a member first");return[["Date","Details","Amount"],...book.filter(x=>within(x.date)&&x.what.endsWith(" · "+name[member])).map(x=>[x.date,x.what,n(x.amount)]),["","Savings today",n(money.savings[member])]]}};
el.innerHTML=`<h2>Financial Reports</h2><div class="panel"><h3>Period</h3><div class="form-grid"><label>Quick choice<select data-p><option value="0">Today</option><option value="6">Last 7 days</option><option value="m" selected>This month</option><option value="y">This year</option></select></label><label>From<input data-from type="date"></label><label>To<input data-to type="date"></label><label>Member (for statement)<select data-who><option value="">Select member</option>${d.members.map(m=>`<option value="${esc(m.id)}">${esc(m.name)}</option>`).join("")}</select></label></div></div><div class="panel">${Object.keys(reports).map(k=>`<div class="p-row"><span><b>${k}</b></span><span><button class="btn outline" data-r="${k}" data-f="pdf">PDF</button> <button class="btn outline" data-r="${k}" data-f="xlsx">Excel</button></span></div>`).join("")}</div>`;
const q=s=>el.querySelector(s),set=()=>{const p=q("[data-p]").value;q("[data-to]").value=today();q("[data-from]").value=p==="m"?today().slice(0,8)+"01":p==="y"?today().slice(0,5)+"01-01":back(n(p))};
q("[data-p]").onchange=set;set();
el.querySelectorAll("[data-r]").forEach(b=>b.onclick=()=>{from=q("[data-from]").value;to=q("[data-to]").value;member=q("[data-who]").value;
try{const k=b.dataset.r,rows=reports[k]();(b.dataset.f==="pdf"?pdf:excel)(k.includes("today")?k:`${k} ${from} to ${to}`,rows)}catch(x){toast(x.message)}})}
