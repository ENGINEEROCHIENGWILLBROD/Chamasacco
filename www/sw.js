const V='__VERSION__',C='sunrise360-'+V;
const A=['./','./index.html','./styles.css','./app.js','./member.js','./secretary.js','./minutes.js','./records.js','./events.js','./elections.js','./attendance.js','./reports.js','./treasurer.js','./loans.js','./money.js','./cashbook.js','./fines.js','./finreports.js','./receipts.js','./update.js','./xlsx.full.min.js','./supabase-config.js','./manifest.webmanifest','./assets/sunrise360-logo.png','./assets/superadmin-logo.png'];
self.addEventListener('install',e=>e.waitUntil(caches.open(C).then(async c=>{await c.addAll(A.map(u=>new Request(u,{cache:'reload'})));await c.add(new Request('./version.json',{cache:'reload'})).catch(()=>{})})));
self.addEventListener('message',e=>{if(e.data==='SKIP_WAITING')self.skipWaiting()});
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x.startsWith('sunrise360-')&&x!==C).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{const r=e.request;if(r.method!=='GET'||r.cache==='no-store'||new URL(r.url).origin!==location.origin)return;e.respondWith(caches.open(C).then(c=>c.match(r,{ignoreSearch:true})).then(x=>x||fetch(r)))});
