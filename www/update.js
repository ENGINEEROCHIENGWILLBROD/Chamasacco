(function(){
var KEY="sunrise360_post_update",$=function(i){return document.getElementById(i)};
var ov=document.createElement("div");ov.className="upd-overlay hidden";ov.innerHTML='<div class="upd-card"><div class="spinner" id="updSpin"></div><div class="upd-dots hidden" id="updDots"><i></i><i></i><i></i></div><div class="upd-count hidden" id="updCount"></div><div class="upd-tick hidden" id="updTick">✓</div><h2 id="updTitle"></h2><p id="updText"></p></div>';document.body.appendChild(ov);
var bar=document.createElement("div");bar.className="upd-banner hidden";bar.innerHTML='<span id="updMsg">Update available</span><button id="updBtn" type="button">Update now</button>';document.body.appendChild(bar);
function show(t,p,done){ov.classList.remove("hidden");$("updTitle").textContent=t;$("updText").textContent=p||"";$("updSpin").classList.toggle("hidden",!!done);$("updTick").classList.toggle("hidden",!done);$("updDots").classList.add("hidden");$("updCount").classList.add("hidden")}
function countdown(sec){return new Promise(function(res){var end=Date.now()+sec*1000;show("Updating","Installing the new version. Please keep the app open.");$("updSpin").classList.add("hidden");$("updDots").classList.remove("hidden");$("updCount").classList.remove("hidden");(function tick(){var left=Math.max(0,Math.ceil((end-Date.now())/1000));$("updCount").textContent=left+"s";if(left)setTimeout(tick,250);else res()})()})}
function hide(){ov.classList.add("hidden")}
function sleep(ms){return new Promise(function(r){setTimeout(r,ms)})}
function latest(){return fetch("version.json",{cache:"no-store"}).then(function(r){return r.ok?r.json():null}).catch(function(){return null})}
fetch("version.json").then(function(r){return r.ok?r.json():null}).then(function(j){if(j)window.SUNRISE_VERSION=j.version}).catch(function(){});

/* After an update: show "signing back in", re-enter, then confirm */
var post=null;try{post=JSON.parse(localStorage.getItem(KEY)||"null")}catch(e){}
if(post){localStorage.removeItem(KEY);show("Signing you back in…","Finishing the update");
var tries=0,t=setInterval(function(){tries++;
if(localStorage.getItem("sunrise360_wasDemo")==="1"&&$("authView")&&!$("authView").classList.contains("hidden")&&$("demoBtn")&&$("demoBtn").onclick)$("demoBtn").click();
if($("appView")&&!$("appView").classList.contains("hidden")){clearInterval(t);show("Update complete","You are now on version "+(post.version||"the latest"),true);setTimeout(hide,2200)}
else if(tries>100){clearInterval(t);hide();var to=$("toast");if(to){to.textContent="Updated. Please sign in.";to.classList.add("show");setTimeout(function(){to.classList.remove("show")},3000)}}},150)}

if(!("serviceWorker" in navigator)||location.protocol.indexOf("http")!==0)return;
var pending=null,regRef=null;
function offer(w){pending=w;latest().then(function(j){$("updMsg").textContent=j&&j.version?"Update available · version "+j.version:"Update available";bar.dataset.v=j&&j.version||"";bar.classList.remove("hidden")})}
async function apply(){bar.classList.add("hidden");var boss=window.SUNRISE_ROLE==="super_admin";if(!boss)show("Updating…","Installing the new version. Please keep the app open.");
var changed=new Promise(function(r){navigator.serviceWorker.addEventListener("controllerchange",r,{once:true});setTimeout(r,8000)});
pending.postMessage("SKIP_WAITING");await Promise.all([changed,boss?countdown(30):sleep(2500)]);
show("Signing out…","Restarting with the new version");await sleep(900);
localStorage.setItem(KEY,JSON.stringify({version:bar.dataset.v}));location.reload()}
$("updBtn").onclick=function(){apply()};
navigator.serviceWorker.register("./sw.js").then(function(reg){regRef=reg;
if(reg.waiting&&navigator.serviceWorker.controller)offer(reg.waiting);
reg.addEventListener("updatefound",function(){var w=reg.installing;if(w)w.addEventListener("statechange",function(){if(w.state==="installed"&&navigator.serviceWorker.controller)offer(w)})});
function chk(){reg.update().catch(function(){})}chk();setInterval(chk,60*1000);window.addEventListener("focus",chk);document.addEventListener("visibilitychange",function(){if(!document.hidden)chk()})}).catch(console.warn);
window.sunriseCheckUpdate=async function(){if(!regRef)return"unavailable";if(pending)return"available";try{await regRef.update()}catch(e){}
for(var i=0;i<20;i++){if(pending)return"available";await sleep(400)}return"latest"};
})();
