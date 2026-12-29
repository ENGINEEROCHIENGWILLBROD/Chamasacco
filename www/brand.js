/* Group letterhead and logo, statement PDFs, and saving files on phone and computer. */
const SUN={name:"SUNRISE 360 DEVELOPMENT GROUP",founder:true,tagline:"TOGETHER WE GROW",logo:"assets/sunrise360-logo.png",letterhead:"",contact:["Off Concordia Police Station-Kengeleni Rd, P.O. Box 355-80100, Mombasa","+254 777340987, +254 780829310  |  sun360devgrp.2024tbanking@yahoo.com","www.sunrise360developmentgroup.co.ke"]};
export async function getBrand(sb,fallback=""){const{data:b}=await sb.rpc("brand_get");
if(b?b.founder:/^sunrise 360/i.test(fallback))return SUN;
return{name:b?.name||fallback,founder:false,tagline:b?.tagline||"",logo:b?.logo||"",letterhead:b?.letterhead||"",contact:[[b?.location,b?.phone,b?.email].filter(Boolean).join("  |  ")]}}

export function clearBrand(){const v=document.getElementById("appView");v.classList.remove("grp","nologo","haslh");v.querySelector(".lh-full")?.remove()}
/* Screens of a group other than Sunrise: its own logo at the side, on top and in the centre */
export async function applyBrand(sb,name){clearBrand();const b=await getBrand(sb,name);if(b.founder)return;
const v=document.getElementById("appView");v.classList.add("grp");v.classList.toggle("nologo",!b.logo);
v.querySelectorAll(".side-brand img,.lh-brand img").forEach(i=>{i.src=b.logo||"";i.alt=b.name});
if(b.logo)v.style.setProperty("--mark",`url("${b.logo}")`);
if(b.letterhead){const i=new Image();i.className="lh-full";i.src=b.letterhead;i.alt=b.name;v.classList.add("haslh");v.querySelector(".letterhead").append(i)}
const f=v.querySelector(".brand-footer");if(f){f.querySelector(".bf-tag b").textContent=b.tagline||b.name;f.querySelector("small").textContent="© "+new Date().getFullYear()+" "+b.name}}

export async function saveFile(blob,name){const cap=window.Capacitor;
if(cap?.isNativePlatform?.()){const{Filesystem,Share}=cap.Plugins;
if(!Filesystem||!Share)return alert("To save files on this phone, install the newest Android app.");
try{const data=await new Promise((ok,no)=>{const r=new FileReader();r.onload=()=>ok(r.result.split(",")[1]);r.onerror=no;r.readAsDataURL(blob)});
const{uri}=await Filesystem.writeFile({path:name,data,directory:"CACHE"});await Share.share({title:name,files:[uri]})}
catch(e){if(!/cancel/i.test(e.message))alert("Could not save the file: "+e.message)}return}
const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000)}

const load=src=>new Promise(ok=>{if(!src)return ok(null);const i=new Image();i.onload=()=>ok(i);i.onerror=()=>ok(null);i.src=src});
/* A4 pages drawn as pictures, so any logo or letterhead prints exactly. rows: arrays of cells */
export async function statementPdf(brand,title,who,rows,file){
const W=1240,H=1754,M=80,logo=await load(brand.logo),head=await load(brand.letterhead),pages=[];let c,g,y;
const text=(t,x,yy,size,bold,color="#10203f",align="left",max)=>{g.font=(bold?"bold ":"")+size+"px Arial";g.fillStyle=color;g.textAlign=align;g.fillText(String(t??""),x,yy,max)};
const page=()=>{c=document.createElement("canvas");c.width=W;c.height=H;g=c.getContext("2d");g.fillStyle="#fff";g.fillRect(0,0,W,H);
if(logo){const k=700/Math.max(logo.width,logo.height);g.globalAlpha=.09;g.drawImage(logo,(W-logo.width*k)/2,(H-logo.height*k)/2,logo.width*k,logo.height*k);g.globalAlpha=1}
if(head){const k=Math.min((W-2*M)/head.width,300/head.height);g.drawImage(head,(W-head.width*k)/2,50,head.width*k,head.height*k);y=50+head.height*k+20}
else{if(logo){const k=180/Math.max(logo.width,logo.height);g.drawImage(logo,M,50,logo.width*k,logo.height*k)}
const x=logo?M+210:M,max=W-M-x;text(brand.name,x,100,36,true,"#10203f","left",max);text(brand.tagline,x,140,23,true,"#b3152f","left",max);
brand.contact.forEach((t,i)=>text(t,x,178+i*30,20,false,"#333","left",max));y=270}
g.fillStyle="#f7b90b";g.fillRect(M,y,W-2*M,8);g.fillStyle="#10203f";g.fillRect(M,y+8,W-2*M,4);y+=70;pages.push(c)};
page();text(title,M,y,32,true);y+=44;text(who,M,y,24);y+=34;text("Date: "+new Date().toLocaleDateString("en-GB"),M,y,22);y+=50;
for(const r of rows){if(y>H-90)page();
if(r.length===1){y+=16;text(r[0],M,y,26,true);y+=38;continue}
const w=(W-2*M)/r.length;r.forEach((v,i)=>text(v,M+i*w,y,22,false,"#10203f","left",w-12));
g.fillStyle="#e3e8f0";g.fillRect(M,y+12,W-2*M,1);y+=40}
/* wrap the page pictures in a PDF */
const parts=[],at=[];let len=0;const add=s=>{const u=typeof s==="string"?new TextEncoder().encode(s):s;parts.push(u);len+=u.length};
const obj=(n,body,stream)=>{at[n]=len;add(`${n} 0 obj\n${body}\n`);if(stream){add("stream\n");add(stream);add("\nendstream\n")}add("endobj\n")};
add("%PDF-1.4\n");obj(1,"<</Type/Catalog/Pages 2 0 R>>");
obj(2,`<</Type/Pages/Kids[${pages.map((_,i)=>3+i*3+" 0 R").join(" ")}]/Count ${pages.length}>>`);
pages.forEach((p,i)=>{const n=3+i*3,jpg=Uint8Array.from(atob(p.toDataURL("image/jpeg",.9).split(",")[1]),x=>x.charCodeAt(0)),draw="q 595 0 0 842 0 0 cm /I Do Q";
obj(n,`<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</XObject<</I ${n+2} 0 R>>>>/Contents ${n+1} 0 R>>`);
obj(n+1,`<</Length ${draw.length}>>`,draw);
obj(n+2,`<</Type/XObject/Subtype/Image/Width ${W}/Height ${H}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${jpg.length}>>`,jpg)});
const x=len,count=3+pages.length*3;add(`xref\n0 ${count}\n0000000000 65535 f \n${at.slice(1).map(p=>String(p).padStart(10,"0")+" 00000 n \n").join("")}trailer\n<</Size ${count}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`);
await saveFile(new Blob(parts,{type:"application/pdf"}),file)}

/* Chairman, Settings page: upload the group's logo and letterhead */
const shrink=(file,max,type)=>new Promise((ok,no)=>{const i=new Image();i.onload=()=>{const k=Math.min(1,max/Math.max(i.width,i.height)),c=document.createElement("canvas");c.width=i.width*k;c.height=i.height*k;const g=c.getContext("2d");if(type==="image/jpeg"){g.fillStyle="#fff";g.fillRect(0,0,c.width,c.height)}g.drawImage(i,0,0,c.width,c.height);URL.revokeObjectURL(i.src);ok(c.toDataURL(type,.85))};i.onerror=()=>no(new Error("That file is not a picture"));i.src=URL.createObjectURL(file)});
export async function brandForm(sb,el,toast,name){const box=document.createElement("div");el.appendChild(box);
const b=await getBrand(sb,name);if(b.founder||!box.isConnected)return;
box.innerHTML=`<div class="panel"><h3>Group letterhead and logo</h3><form class="form-grid"><label>Logo<input type="file" name="logo" accept="image/*"></label><label>Letterhead picture (optional)<input type="file" name="letterhead" accept="image/*"></label><label>Motto (optional)<input name="tagline" maxlength="120"></label><label class="check"><input type="checkbox" name="drop"> Remove the letterhead picture</label><button class="btn solid">Save</button></form></div>`;
const f=box.querySelector("form");f.elements.tagline.value=b.tagline;
f.onsubmit=async e=>{e.preventDefault();const btn=f.querySelector("button");btn.disabled=true;
try{const l=f.elements.logo.files[0],h=f.elements.letterhead.files[0];
const{error}=await sb.rpc("brand_save",{p_logo:l?await shrink(l,500,"image/png"):b.logo,p_letterhead:f.elements.drop.checked?"":h?await shrink(h,1400,"image/jpeg"):b.letterhead,p_tagline:f.elements.tagline.value});
if(error)throw error;Object.assign(b,await getBrand(sb,name));await applyBrand(sb,name);toast("Saved")}catch(x){toast(x.message)}btn.disabled=false}}
