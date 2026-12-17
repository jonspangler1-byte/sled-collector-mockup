(function(){
const $=s=>document.querySelector(s);
const esc=s=>String(s==null?"":s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const MAKERS=window.MAKERS_RAW.map(r=>({id:r[0],name:r[1],type:r[2],years:r[3],models:r[4],area:r[5],book:r[6],p:window.PROFILES[r[0]]||null}));
const M=id=>MAKERS.find(m=>m.id==id);
const FREE=window.FREE_MAKERS||{};
// Premium (subscription-only) makers are listed A to Z by display name, ignoring a leading "The" or quote mark (Jonathan, 16 Dec 2026).
const alphaKey=s=>String(s).replace(/^[^\p{L}\p{N}]+/u,"").replace(/^the\s+/i,"");
const isFree=m=>!!m&&Object.prototype.hasOwnProperty.call(FREE,m.id);
const disp=m=>m?(FREE[m.id]||(window.MAKER_LABELS||{})[m.id]||m.name):"Unknown maker";
// Displayed maker numbers follow the list order: the free makers first (in their existing order), then the
// Premium makers A to Z, numbered 1-67 without gaps (Jonathan, 17 Dec 2026). Internal ids (links, photos, pins, saved posts) are unchanged.
const premiumSorted=()=>MAKERS.filter(m=>!isFree(m)).sort((x,y)=>alphaKey(disp(x)).localeCompare(alphaKey(disp(y)),"en",{sensitivity:"base"}));
MAKERS.filter(isFree).concat(premiumSorted()).forEach((m,i)=>{m.num=i+1});
const numOf=m=>m?(m.num||m.id):"";
// Matrix #2 is split into two maker choices (Jonathan, 19 Nov 2026): Fire Fly and Yankee Clipper.
// Stored as maker:2 plus brand. Older row-2 posts with no brand stay "Fire Fly / Yankee Clipper" until someone picks one.
const SPLIT_BRANDS={"2-ff":{maker:2,brand:"Fire Fly",label:"Fire Fly – Planet Jr / S.L. Allen Co."},"2-yc":{maker:2,brand:"Yankee Clipper",label:"Yankee Clipper – Planet Jr / S.L. Allen Co."}};
const brandKey=s=>{if(!s||+s.maker!==2)return "";const b=String(s.brand||"");return Object.keys(SPLIT_BRANDS).find(k=>SPLIT_BRANDS[k].brand===b)||""};
const companyOf=m=>m&&(window.COMPANIES||[]).find(c=>c.brands.some(b=>b.maker==m.id));
const brandsOf=m=>{const c=companyOf(m);return c?c.brands.filter(b=>b.maker==m.id):[]};
const brandBox=m=>{const c=companyOf(m);if(!c)return "";const seen={};
  return `<h3 class="sec">Company & brands</h3><div class="card brandbox"><div class="bb-h"><b>${esc(c.name)}</b><div class="small muted">${esc(c.note)}</div></div>${c.brands.map(b=>{const bm=M(b.maker),here=b.maker==m.id,lk=!canViewCatalog()&&!isFree(bm);
   return `<a class="bb-r${here?" here":""}" href="#/maker/${b.maker}"><span class="tx"><span class="n">${esc(b.name)}</span><span class="small muted"> · matrix #${b.maker}${here?" · this page":""}</span></span>${isFree(bm)?'<span class="free-pill">Free</span>':(lk?'<span class="lock-pill">🔒 Premium</span>':'<span class="lock-pill">Premium</span>')}</a>`}).join("")}</div>`};
const models=m=>(window.MODELS||{})[m.id]||[];
const mImgs=x=>x.imgs&&x.imgs.length?x.imgs:(x.img?[x.img]:[]);
const firstSentence=t=>{const m=t.match(/^.*?(?:[a-z0-9)”"]{3}|\d)\.(?=\s+[A-Z“"])/);return m?m[0]:t};
const canSell=()=>!CLOUD||!!CLOUD.user; // signed-in members (free, paid, or lapsed) can browse and post sale ads; the demo role switcher can too
const LS={get:(k,d)=>{try{return JSON.parse(localStorage.getItem("svc_"+k))??d}catch(e){return d}},set:(k,v)=>localStorage.setItem("svc_"+k,JSON.stringify(v))};
// Photo store (fix 19 Nov 2026): photos go to IndexedDB, which has far more room than localStorage (~5 MB on
// iPhone Safari). Saved sleds keep "idb:<key>" refs. Older posts with inline photos are left as they are; they
// are only moved into IndexedDB (written there first, then the ref swapped in) if localStorage runs out of room.
const PH={db:null,cache:new Map(),rev:new Map()};
function phOpen(){return new Promise(res=>{try{const r=indexedDB.open("svc_photos",1);r.onupgradeneeded=()=>r.result.createObjectStore("p");r.onsuccess=()=>res(r.result);r.onerror=r.onblocked=()=>res(null)}catch(e){res(null)}})}
function phLoadAll(db){return new Promise(res=>{try{const rq=db.transaction("p","readonly").objectStore("p").openCursor();rq.onsuccess=()=>{const c=rq.result;if(c){PH.cache.set(c.key,c.value);PH.rev.set(c.value,c.key);c.continue()}else res()};rq.onerror=()=>res()}catch(e){res()}})}
function phPut(entries){return new Promise((res,rej)=>{try{const tx=PH.db.transaction("p","readwrite"),st=tx.objectStore("p");entries.forEach(([k,v])=>st.put(v,k));tx.oncomplete=()=>res();tx.onerror=tx.onabort=()=>rej(tx.error||new Error("photo store failed"))}catch(e){rej(e)}})}
const phURL=u=>typeof u==="string"&&u.startsWith("idb:")?(PH.cache.get(u.slice(4))||""):u;
async function storePics(list){if(!PH.db)return list;const out=[],put=[];
  list.forEach((u,i)=>{if(typeof u==="string"&&u.startsWith("data:")){let k=PH.rev.get(u);if(!k){k="p"+Date.now().toString(36)+i+Math.random().toString(36).slice(2,7);put.push([k,u])}out.push("idb:"+k)}else out.push(u)});
  if(put.length){await phPut(put);put.forEach(([k,v])=>{PH.cache.set(k,v);PH.rev.set(v,k)})}return out}
const isQuota=e=>!!e&&(e.name==="QuotaExceededError"||e.code===22||e.code===1014||/quota/i.test(String(e.message||e)));
async function migrateInlinePhotos(){if(!PH.db)return false;let moved=false;
  const fix=async arr=>{for(const x of arr){if(x&&Array.isArray(x.imgs)&&x.imgs.some(u=>String(u).startsWith("data:"))){x.imgs=await storePics(x.imgs);x.img=x.imgs[0];moved=true}else if(x&&String(x.img||"").startsWith("data:")){x.img=(await storePics([x.img]))[0];moved=true}}};
  const sl=LS.get("sleds",[]),li=LS.get("listings",[]),ed=LS.get("edits",{}),le=LS.get("ledits",{});
  await fix(sl);await fix(li);await fix(Object.values(ed));await fix(Object.values(le));
  if(moved){LS.set("sleds",sl);LS.set("listings",li);LS.set("edits",ed);LS.set("ledits",le)}return moved}
async function lsSave(fn){try{fn()}catch(e){if(!isQuota(e))throw e;if(await migrateInlinePhotos()){fn();return}throw e}}
function saveErr(e){console.error(e);toast(isQuota(e)?"Couldn't save: this phone's storage for the app is full. Nothing was lost. Try fewer photos, or tell Sled Finder.":"Couldn't save: "+(e&&e.message||e),6000)}
// Demo roles: free (never paid), premium (paid member), lapsed (membership ran out), admin (Jonathan / Sled Finder).
const ROLES={free:"Free (never paid)",premium:"Paid member",lapsed:"Membership lapsed",admin:"Admin · Sled Finder (Jonathan)"};
// Live mode (config.js filled in): the role comes from the signed-in account on the server (cloud.js).
// Only an admin can "view as" another role there, and only on their own screen.
const CLOUD=window.SFCloud&&window.SFCloud.enabled?window.SFCloud:null;
const isAndroidTwa=()=>!!(window.SF_isAndroidTwa&&window.SF_isAndroidTwa());
const twaPremiumNote="This app does not sell memberships. Sign in to use a membership you already have.";
// iOS App Store wrapper (?src=ios): no prices, Join/Upgrade buttons or checkout (guideline 3.1.1 / 3.1.3(a)).
const isIosApp=()=>!!(window.SF_isIosApp&&window.SF_isIosApp());
const iosSafe=html=>{if(!isIosApp()||typeof html!=="string")return html;
  return html.replace(/<a\b(?=[^>]*href="#\/upgrade")(?=[^>]*class="[^"]*\b(?:btn|promo|nudge)\b)[^>]*>[\s\S]*?<\/a>/g,"")
    .replace(/<a\b[^>]*href="#\/upgrade"[^>]*>Unlock<\/a>/g,"")
    .replace(/ · \$15\/yr/g,"").replace(/ \(\$15\/yr\)/g,"").replace(/ \$15\/year\./g,"")
    .replace(/Premium maker\. Upgrade to see/g,"Premium maker. Members only")};
// Photo ID is shown as a preview in the iOS app. The Sled Picker Map is available on web and iOS.
const IOS_HIDDEN_ROUTES=[];
const previewBadge='<span class="sample-tag preview-badge">Preview</span>';
const ID_PREVIEW_NOTE="Preview: photo identification is still in development. Results shown are sample matches, not an analysis of your photo. Photos you label and save here are stored to train the identifier.";
const twaPremiumHtml=signedIn=>`<p class="small muted" style="text-align:center">${twaPremiumNote}</p>${signedIn?`<button type="button" class="btn" id="refreshP">${isIosApp()?"Refresh membership":"I've paid, refresh"}</button>`:`<a class="btn" href="#/account">Sign in</a>`}`;
const canViewAs=()=>!CLOUD||CLOUD.realRole()==="admin";
const role=()=>{if(CLOUD)return CLOUD.role();const r=LS.get("role",null);return ROLES[r]?r:(LS.get("premium",false)?"premium":"free")};
const setRole=r=>{if(CLOUD){if(CLOUD.realRole()==="admin")CLOUD.setViewAs(r);return}LS.set("role",r);LS.set("premium",r==="premium"||r==="admin")};
const me=()=>CLOUD?(CLOUD.user?(CLOUD.handle()||"you"):"you"):"sample_collector";
const cloudTouch=(kind,id,op)=>{if(CLOUD)CLOUD.queue(kind,id,op)};
const premium=()=>{const r=role();return r==="premium"||r==="admin"};
// Limited-time catalog unlock. Do not change premium() — Stripe / paid plans stay intact.
const openAccess=()=>{if(CLOUD&&CLOUD.freeAccessPromo!=null)return !!CLOUD.freeAccessPromo;return !!(window.SF_CONFIG&&window.SF_CONFIG.FREE_ACCESS_PROMO)};
const canViewCatalog=()=>premium()||openAccess();
const canPostSled=()=>canViewCatalog()&&(!CLOUD||!!CLOUD.user);
const promoBanner=()=>openAccess()?`<div class="promo-banner">Free for a limited time — browse the sled database and add your sleds without a paid membership.${CLOUD&&!CLOUD.user?' <a href="#/account">Sign in to add a sled</a>.':""}</div>`:"";
const isAdmin=()=>role()==="admin";
const lapsed=()=>role()==="lapsed";
const userSleds=()=>LS.get("sleds",[]);
const normPics=s=>{const o=Object.assign({},s);o.imgs=(o.imgs&&o.imgs.length?o.imgs:(o.img?[o.img]:[])).map(phURL).filter(Boolean);o.img=o.imgs[0]||"";o.years=o.years||o.year||"Unknown";return o};
const allSleds=()=>{const ov=LS.get("edits",{}),del=LS.get("deleted",[]);return userSleds().concat(CLOUD?CLOUD.sharedSleds():[]).concat(window.SAMPLE_SLEDS.map(s=>ov[s.id]?Object.assign({},s,ov[s.id]):s)).filter(s=>!del.includes(s.id)).filter(visibleUGC).map(normPics)};
const allListings=()=>{const ov=LS.get("ledits",{}),del=LS.get("ldeleted",[]);return LS.get("listings",[]).concat(CLOUD?CLOUD.publicListings():[]).concat(window.SALE_LISTINGS.map(l=>ov[l.id]?Object.assign({},l,ov[l.id]):l)).filter(l=>!del.includes(l.id)).filter(visibleUGC).map(normPics)};
const SLED_TYPES=["Runner","Toboggan","Cutter","Bobsled","Saucer","Traverse","Flexy Racer","Ski Sled","Steerable Sled","Clipper","Sleigh","Tri-Runner","Other"];
const typeOf=x=>(x&&SLED_TYPES.includes(x.sledType)?x.sledType:"");
const typeSel=(name,cur)=>`<select name="${name}"><option value="">Type (optional)</option>${SLED_TYPES.map(t=>`<option value="${esc(t)}"${cur===t?" selected":""}>${esc(t)}</option>`).join("")}</select>`;
const typeLine=x=>{const t=typeOf(x);return t?`<div><dt>Sled type</dt><dd>${esc(t)}</dd></div>`:""};
const typeChipBar=(cur,makeHref)=>`<div class="chips" id="typef"><a class="chip ${cur?"":"on"}" href="${makeHref("")}">All types</a>${SLED_TYPES.map(t=>`<a class="chip ${cur===t?"on":""}" href="${makeHref(t)}">${esc(t)}</a>`).join("")}</div>`;
const YT_URL="https://youtube.com/@sleddymercury";
const MUSEUM_URL="https://rosebudsledmuseum.com/";
const OUT_LINKS=[["YouTube: Sleddy Mercury",YT_URL],["Rosebud Sled Museum website",MUSEUM_URL]];
const outLinkChips=()=>OUT_LINKS.map(([l,u])=>`<a class="chip" href="${u}" target="_blank" rel="noopener">${esc(l)} ↗</a>`).join("");
const outLinkMenu=()=>`<div class="menu">${OUT_LINKS.map(([l,u])=>`<a href="${u}" target="_blank" rel="noopener">${esc(l)} <span>↗</span></a>`).join("")}</div>`;
const outLinkAbout=()=>`<div class="about-links" id="about"><h3 class="sec">About</h3>${outLinkMenu()}</div>`;
const userPhotos=()=>LS.get("photoPosts",[]);
const userComments=()=>LS.get("comments",[]);
const allPhotoPosts=()=>{const ov=LS.get("pedits",{}),del=LS.get("pdeleted",[]);return userPhotos().concat(CLOUD?CLOUD.sharedPhotos():[]).concat((window.SAMPLE_PHOTO_POSTS||[]).map(s=>ov[s.id]?Object.assign({},s,ov[s.id]):s)).filter(s=>!del.includes(s.id)).filter(visibleUGC).map(x=>{const o=normPics(x);o.caption=o.caption||"";return o})};
const allComments=()=>{const del=LS.get("cdeleted",[]);return userComments().concat(CLOUD?CLOUD.sharedComments():[]).concat(window.SAMPLE_COMMENTS||[]).filter(c=>!del.includes(c.id)).filter(visibleUGC).map(c=>{const o=Object.assign({},c);o.imgs=(o.imgs&&o.imgs.length?o.imgs:(o.img?[o.img]:[])).map(phURL).filter(Boolean);return o})};
// ===== Report & Block for shared posts (App Store guideline 1.2) =====
const blockList=()=>CLOUD?CLOUD.blocks():LS.get("blocks",[]);
const ownUGC=x=>!!(x&&(x.mine||x.userAdded||x.user==="you"));
const isBlocked=x=>{if(!x||ownUGC(x))return false;return blockList().some(e=>(e.id&&x.ownerId&&e.id===x.ownerId)||(e.handle&&x.user&&e.handle===x.user))};
const visibleUGC=x=>!isBlocked(x)&&!(x&&x.hiddenByAdmin&&!ownUGC(x)&&!(CLOUD&&CLOUD.realRole()==="admin"));
const commentsOn=(type,id)=>allComments().filter(c=>c.targetType===type&&String(c.targetId)===String(id));
// Grouping: each submission is its own record (one user, one location); same maker + model are grouped for display.
const modelKey=s=>s.maker+"|"+String(s.model||"").toLowerCase().replace(/[“”"']/g,"").replace(/\s+/g," ").trim();
const sameModel=s=>allSleds().filter(x=>modelKey(x)===modelKey(s)&&(x.shared||isOwn(x)));
// Swipeable gallery with dots; locked items show the lock tile instead.
const gallery=(imgs,locked)=>locked?lockedPh("detail-ph"):(imgs.length<2?`<div class="detail-ph" style="background-image:url('${imgs[0]||""}')"></div>`:
  `<div class="gal"><div class="gal-track">${imgs.map((u,i)=>`<div class="detail-ph gal-slide" style="background-image:url('${u}')" aria-label="Photo ${i+1} of ${imgs.length}"></div>`).join("")}</div><div class="gal-count">1 / ${imgs.length}</div><div class="dots">${imgs.map((u,i)=>`<i class="${i?"":"on"}"></i>`).join("")}</div></div>`);
function bindGalleries(){document.querySelectorAll(".gal").forEach(g=>{const t=g.querySelector(".gal-track"),d=[...g.querySelectorAll(".dots i")],c=g.querySelector(".gal-count");
  t.onscroll=()=>{const i=Math.round(t.scrollLeft/t.clientWidth);d.forEach((x,j)=>x.classList.toggle("on",j===i));c.textContent=(i+1)+" / "+d.length};
  d.forEach((x,j)=>x.onclick=()=>t.scrollTo({left:j*t.clientWidth,behavior:"smooth"}))})}
// Multi-photo picker: real file upload (resized in the browser) plus demo photos. First photo = cover.
function resizeFile(file,max,q){max=max||1000;q=q||.72;return new Promise(res=>{const r=new FileReader();r.onload=()=>{const im=new Image();im.onload=()=>{const k=Math.min(1,max/Math.max(im.width,im.height));const c=document.createElement("canvas");c.width=Math.round(im.width*k);c.height=Math.round(im.height*k);c.getContext("2d").drawImage(im,0,0,c.width,c.height);res(c.toDataURL("image/jpeg",q))};im.src=r.result};r.readAsDataURL(file)})}
const pickerHTML=(id,req)=>`<div class="picker" id="${id}"><div class="pk-thumbs"></div><div class="${isIosApp()?"":"row2"}"><label class="btn pk-up">📷 Add photos${req?" *":""}<input type="file" accept="image/*" multiple hidden></label>${isIosApp()?"":`<button type="button" class="btn pk-demo">＋ Demo photo</button>`}</div><small class="muted pk-help">Add several photos. The first one is the cover; tap a photo to make it the cover. Tap the ✕ to remove a photo.</small></div>`;
function picker(id,initial,demo){const root=$("#"+id),T=root.querySelector(".pk-thumbs");let pics=(initial||[]).slice(),handled=false;
  const draw=()=>{T.innerHTML=pics.map((u,i)=>`<div class="pk-t" data-i="${i}" style="background-image:url('${u}')">${i===0?'<span class="pk-cover">Cover</span>':""}<button type="button" class="pk-x" data-x="${i}" aria-label="Remove photo">✕</button></div>`).join("")||'<div class="pk-empty">No photos yet</div>'};
  const hit=e=>{const xbtn=e.target.closest&&e.target.closest(".pk-x"),thumb=e.target.closest&&e.target.closest(".pk-t");if(!xbtn&&!thumb)return;if(handled&&(e.type==="click"||e.type==="pointerup")){e.preventDefault();e.stopPropagation();return}if(xbtn){e.preventDefault();e.stopPropagation();if(e.stopImmediatePropagation)e.stopImmediatePropagation();handled=true;const i=+xbtn.dataset.x;if(!(i>=0)||i>=pics.length)return;const [removed]=pics.splice(i,1);draw();toast("Photo removed",5000,{label:"Undo",onClick:()=>{if(!root.isConnected)return;pics.splice(Math.min(i,pics.length),0,removed);draw()}});return}if(e.type!=="click"&&e.type!=="pointerup")return;const i=+thumb.dataset.i;if(i){handled=true;const [p]=pics.splice(i,1);pics.unshift(p);draw();toast("Cover photo set")}};
  T.addEventListener("click",hit);T.addEventListener("pointerup",hit);T.addEventListener("pointerdown",e=>{handled=false;if(e.target.closest&&e.target.closest(".pk-x"))e.stopPropagation()});
  root.querySelector("input[type=file]").onchange=async e=>{for(const f of [...e.target.files].slice(0,10)){const sm=await resizeFile(f);pics.push(sm);if(driveSyncOn()){try{HIRES.set(sm,await resizeFile(f,1600,.85))}catch(x){}}}e.target.value="";draw()};
  const demoBtn=root.querySelector(".pk-demo");if(demoBtn)demoBtn.onclick=()=>{const left=demo.filter(u=>!pics.includes(u));pics.push(left.length?left[0]:demo[Math.floor(Math.random()*demo.length)]);draw();toast("Demo photo added (sample image)")};
  draw();return ()=>pics.slice()}
// ===== Drive sync (admin only): copies each saved sled (photos + maker, model, years, origin ZIP, notes)
// into Jonathan's "Sled Finder Uploads" Google Drive folder via a Google Apps Script web app.
// The token is never in this file: it is typed once on the admin's device and kept in that browser.
// localStorage stays the source of truth; failed uploads queue and can be retried from Profile.
const DRIVE_SYNC_URL=""; // paste the Apps Script web app /exec URL here after it is deployed
const HIRES=new Map(); // small photo -> larger copy (1600px) for training, this session only
const syncUrl=()=>LS.get("syncUrl","")||DRIVE_SYNC_URL;
const driveSyncOn=()=>isAdmin()&&!!syncUrl()&&!!LS.get("syncToken","");
const syncedMap=()=>LS.get("synced",{});
const unsyncedSleds=()=>{const sm=syncedMap();return userSleds().filter(s=>sm[s.id]!==sledSig(s))};
const sledSig=s=>[s.maker,s.brand,s.country,s.region,s.postal,s.makerText,s.model,s.years,s.zip,s.condition,s.size,s.found,s.notes,s.shared,(s.imgs||[]).length,(s.imgs||[]).map(u=>String(u).length).join(".")].join("|");
async function drivePost(body){const r=await fetch(syncUrl(),{method:"POST",headers:{"Content-Type":"text/plain;charset=utf-8"},body:JSON.stringify(Object.assign({token:LS.get("syncToken","")},body))});return r.json()}
async function pushSledToDrive(s){
  const own=(s.imgs||[]).map(phURL).filter(u=>/^data:image\//.test(u)); // idb: refs resolved to the stored photo // only photos taken/uploaded on this device; demo sample images are skipped
  const m=+s.maker?M(s.maker):null;
  const sled={id:s.id,maker:+s.maker||0,brand:+s.maker===2?(s.brand||""):"",makerText:s.makerText||"",model:s.model,years:s.years,zip:ccOf(s)!=="US"?"":(/^\d{5}$/.test(String(s.zip||""))?s.zip:((String(s.town||"").match(/^ZIP (\d{5})$/)||[])[1]||"")),country:ccOf(s),region:s.locType==="na"?"":(s.region||""),nation:s.nation||"",postalArea:ccOf(s)==="US"||s.locType==="na"?"":(s.postal||""),locType:s.locType,condition:s.condition,size:s.size,found:s.found,notes:s.notes,shared:!!s.shared};
  const res=await drivePost({action:"upsert",sled,makerLabel:brandKey(s)?SPLIT_BRANDS[brandKey(s)].label:m?disp(m):(s.makerText?s.makerText+" (custom)":"Unknown maker"),photos:own.map(u=>HIRES.get(u)||u)});
  if(!res||!res.ok)throw new Error(res&&res.error||"upload failed");
  const sm=syncedMap();sm[s.id]=sledSig(s);LS.set("synced",sm);return res}
function autoSync(s){if(!driveSyncOn())return;pushSledToDrive(s).then(r=>toast("Copied to Drive · "+r.folder+" · "+r.photos+" photo"+(r.photos===1?"":"s"))).catch(e=>toast("Saved here; Drive copy failed ("+e.message+"). Retry from Profile."))}
async function syncAllToDrive(btn){const list=unsyncedSleds();if(!list.length){toast("Everything is already in Drive");return}
  let ok=0,fail=0;for(const s of list){btn.textContent="Uploading "+(ok+fail+1)+" of "+list.length+"…";try{await pushSledToDrive(s);ok++}catch(e){fail++}}
  toast(ok+" sled"+(ok===1?"":"s")+" copied to Drive"+(fail?" · "+fail+" failed":""));route()}
const driveSyncHTML=()=>{if(!isAdmin())return "";const n=userSleds().length,u=unsyncedSleds().length,set=!!syncUrl()&&!!LS.get("syncToken","");
  return `<h3 class="sec">Drive sync · training photos (admin)</h3><div class="form" id="dsync" style="padding-top:0">
  <p class="legend" style="margin:0;padding:0">Copies each sled you save (photos, maker, model, years, origin ZIP, notes) to the “Sled Finder Uploads” folder in Google Drive, sorted by maker, for training the photo identifier. ZIP only, never a street address.</p>
  <label>Upload link<input name="url" value="${esc(syncUrl())}" placeholder="https://script.google.com/macros/s/…/exec"></label>
  <label>Sync key<input name="token" type="password" value="${esc(LS.get("syncToken",""))}" placeholder="Paste the key once on this phone"></label>
  <div class="row2"><button type="button" class="btn" id="dsave">Save</button><button type="button" class="btn" id="dtest">Test</button></div>
  <button type="button" class="btn solid" id="dall" ${set?"":"disabled"}>Sync my saved sleds to Drive (${u} of ${n} not yet copied)</button>
  <small class="muted" style="font-size:.7rem">${set?"New sleds you save are copied automatically.":"Not connected yet: sleds are saved only in this browser."} Don't tap “Reset demo” before syncing; it erases sleds saved on this phone.</small></div>`};
const bindDriveSync=()=>{const f=$("#dsync");if(!f)return;
  $("#dsave").onclick=()=>{LS.set("syncUrl",f.querySelector("[name=url]").value.trim());LS.set("syncToken",f.querySelector("[name=token]").value.trim());toast("Drive sync settings saved on this device");route()};
  $("#dtest").onclick=async()=>{LS.set("syncUrl",f.querySelector("[name=url]").value.trim());LS.set("syncToken",f.querySelector("[name=token]").value.trim());try{const r=await drivePost({action:"ping"});toast(r&&r.ok?"Connected to Drive ✓":"Drive said: "+(r&&r.error||"no answer"))}catch(e){toast("Couldn't reach the upload link")}};
  $("#dall").onclick=e=>{e.target.disabled=true;syncAllToDrive(e.target)}};
// Editing rule: Admin (Sled Finder) can edit/delete ANY submission or sale ad. Paid members can edit their own catalog posts and photos. Signed-in members can edit their own sale ads. Maker histories are never user-editable.
const canEdit=item=>!!item&&(isAdmin()||(!!(item.mine||item.userAdded)&&canPostSled()));
const canEditListing=item=>!!item&&(isAdmin()||(!!(item.mine||item.userAdded)&&canSell()));
// Local copy first (works offline); in live mode each change is also queued for upload (cloud.js outbox).
// "c<uuid>" ids are other members' posts from the cloud; only the admin can change those.
function saveSled(s){s.updatedAt=Date.now();if(CLOUD&&CLOUD.isCloudId(s.id)){CLOUD.adminSave("sled",s);return}if(String(s.id).startsWith("u")){const u=userSleds().map(x=>x.id===s.id?s:x);LS.set("sleds",u);cloudTouch("sled",s.id)}else{const ov=LS.get("edits",{});ov[s.id]=s;LS.set("edits",ov)}}
function saveListing(l){l.updatedAt=Date.now();if(CLOUD&&CLOUD.isCloudId(l.id)){CLOUD.adminSave("listing",l);return}if(String(l.id).startsWith("ul")){LS.set("listings",LS.get("listings",[]).map(x=>x.id===l.id?l:x));cloudTouch("listing",l.id)}else{const ov=LS.get("ledits",{});ov[l.id]=l;LS.set("ledits",ov)}}
function addSled(s){s.updatedAt=Date.now();const u=userSleds();u.unshift(s);LS.set("sleds",u);cloudTouch("sled",s.id)}
function addListing(l){l.updatedAt=Date.now();const u=LS.get("listings",[]);u.unshift(l);LS.set("listings",u);cloudTouch("listing",l.id)}
function deleteListing(id){if(CLOUD&&CLOUD.isCloudId(id)){CLOUD.adminDelete("listing",id);return}if(String(id).startsWith("ul")){LS.set("listings",LS.get("listings",[]).filter(x=>x.id!==id));cloudTouch("listing",id,"delete")}else{const d=LS.get("ldeleted",[]);d.push(id);LS.set("ldeleted",d)}}
function deleteSled(id){if(CLOUD&&CLOUD.isCloudId(id)){CLOUD.adminDelete("sled",id);return}if(String(id).startsWith("u")){LS.set("sleds",userSleds().filter(x=>x.id!==id));cloudTouch("sled",id,"delete")}else{const d=LS.get("deleted",[]);d.push(id);LS.set("deleted",d)}}
function savePhoto(x){x.updatedAt=Date.now();if(CLOUD&&CLOUD.isCloudId(x.id)){CLOUD.adminSave("photo",x);return}if(String(x.id).startsWith("ph")){LS.set("photoPosts",userPhotos().map(y=>y.id===x.id?x:y));cloudTouch("photo",x.id)}else{const ov=LS.get("pedits",{});ov[x.id]=x;LS.set("pedits",ov)}}
function addPhoto(x){x.updatedAt=Date.now();const u=userPhotos();u.unshift(x);LS.set("photoPosts",u);cloudTouch("photo",x.id)}
function deletePhoto(id){if(CLOUD&&CLOUD.isCloudId(id)){CLOUD.adminDelete("photo",id);return}if(String(id).startsWith("ph")){LS.set("photoPosts",userPhotos().filter(x=>x.id!==id));cloudTouch("photo",id,"delete")}else{const d=LS.get("pdeleted",[]);d.push(id);LS.set("pdeleted",d)}}
function addComment(c){c.updatedAt=Date.now();const u=userComments();u.unshift(c);LS.set("comments",u);cloudTouch("comment",c.id)}
function deleteComment(id){if(CLOUD&&CLOUD.isCloudId(id)){CLOUD.adminDelete("comment",id);return}if(String(id).startsWith("cm")&&!String(id).startsWith("cmt")){LS.set("comments",userComments().filter(x=>x.id!==id));cloudTouch("comment",id,"delete")}else{const d=LS.get("cdeleted",[]);d.push(id);LS.set("cdeleted",d)}}
const editBar=(item,editHref,kind)=>{const own=!!(item.mine||item.userAdded);
  const btns=lbl=>`<div class="row2"><a class="btn" href="${editHref}">✎ ${lbl}</a><button class="btn" data-del="${item.id}" data-kind="${kind}" style="color:var(--red);border-color:var(--red)">Delete</button></div>`;
  if(isAdmin())return btns(own?"Edit "+kind:"Admin edit")+(own?"":'<p class="legend" style="margin:6px 0 0;padding:0">Admin (Sled Finder): you can correct or remove any post or ad for accuracy.</p>');
  if(!own)return "";
  return (kind==="listing"?canSell():canEdit(item))?btns("Edit "+kind):`<a class="btn" href="#/upgrade">🔒 ${lapsed()?"Renew":"Upgrade"} to edit your submissions</a>`};
const editedNote=x=>x&&x.editedBy?`<span class="edited">✎ Edited by ${esc(x.editedBy)}</span>`:"";
// Membership gate: posting and viewing the Sled Maker and Model Database require paid membership.
const lapsedText=n=>`Your membership has lapsed. ${n?`Your ${n} earlier post${n==1?"":"s"} stay`:"Your earlier posts stay"} in Sled Finder and come back as soon as you renew.`;
const gate=(title,text)=>`<div class="gate"><div class="gl">🔒</div><b>${title}</b><p>${text}</p><a class="btn gold" href="#/upgrade">${lapsed()?"Renew membership · $15/yr":"Join · $15/yr"}</a><a class="small" href="#/terms">Terms &amp; Community Guidelines (draft)</a></div>`;
const signInGate=(title,text)=>`<div class="gate"><div class="gl">🔒</div><b>${title}</b><p>${text}</p><a class="btn gold" href="#/account">Sign in</a><a class="small" href="#/terms">Terms &amp; Community Guidelines (draft)</a></div>`;
const databaseGate=()=>gate(lapsed()?"Membership lapsed":"The Sled Maker and Model Database is for members",lapsed()?lapsedText(0)+" Renew to see the Sled Maker and Model Database again.":"Subscribers (paid members) can view and add their sleds, and search and map others' sleds. Free members can still browse the free makers' galleries.");
const dbIco=p=>`<span class="db-ico" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">${p}</svg></span>`;
const dbIntro=()=>`${promoBanner()}<h3 class="sec" id="database">Sled Maker and Model Database</h3><p class="legend">${openAccess()?"Free for a limited time — browse the shared database and add your sleds with a free account.":"Subscribers (paid members) can view and add their sleds, and search and map others' sleds."}</p>
<nav class="db-links" aria-label="Database tools">
  <a class="db-link" href="#/identify">${dbIco('<path d="M4 8h3l2-3h6l2 3h3v11H4V8z"/><circle cx="12" cy="13.5" r="3.2"/>')}Photo ID ${previewBadge}${canViewCatalog()?"":" 🔒"}</a>
  <a class="db-link" href="#/map">${dbIco('<path d="M9 3.5l6 2.5 5-2v15l-5 2-6-2.5-5 2.5v-15l5-2.5z"/><path d="M9 3.5v15M15 6v15"/>')}Sled Picker Map${canViewCatalog()?"":" 🔒"}</a>
  <a class="db-link" href="#/search">${dbIco('<circle cx="10.5" cy="10.5" r="6.5"/><path d="M16 16l5 5"/>')}Search</a>
  ${canViewCatalog()?`<a class="db-link db-link-add" href="#/add">${dbIco('<path d="M12 5v14M5 12h14"/>')}Add a sled</a>`:""}
</nav>`;
const ackHTML=()=>`<label class="ack"><input type="checkbox" name="ack" required><span>I agree my post and photos become part of Sled Finder and may be edited or removed by Sled Finder for accuracy. <a href="#/terms" target="_blank">Read the Terms</a></span></label>`;
// Maker on a post: a real maker id, or 0 = unknown with an optional custom text ("Likely Pratt").
const mk=s=>s&&brandKey(s)?SPLIT_BRANDS[brandKey(s)].label:s&&+s.maker?disp(M(s.maker)):(s&&s.makerText?s.makerText+" (unconfirmed)":"Unknown maker");
const makerFields=(id,E)=>`<label>Maker<select name="maker" id="${id}"><option value="0">Unknown maker</option><option value="custom">Custom…</option>${makerOpts(!!E&&+E.maker===2&&!brandKey(E))}</select></label>
  <label class="${E&&!+E.maker&&E.makerText?"":"hide"}" id="${id}-cw">Custom maker<input name="makerText" value="${esc(E&&E.makerText||"")}" placeholder="e.g. Likely Pratt or Kalamazoo"><small class="hint">Saved as typed and shown as unconfirmed. Sled Finder may reassign it later.</small></label>`;
function bindMaker(id,E){const s=$("#"+id),w=$("#"+id+"-cw");if(E)s.value=brandKey(E)||(+E.maker?E.maker:(E.makerText?"custom":"0"));const f=()=>w.classList.toggle("hide",s.value!=="custom");s.onchange=f;f()}
const makerVals=f=>{const v=String(f.get("maker"));if(SPLIT_BRANDS[v])return {maker:2,brand:SPLIT_BRANDS[v].brand,makerText:""};return v==="custom"?{maker:0,brand:"",makerText:String(f.get("makerText")||"").trim()}:{maker:+v,brand:"",makerText:""}};
const liked=()=>LS.get("liked",{});
document.title=window.APP_NAME+(window.SFCloud&&window.SFCloud.enabled?"":" — clickable mockup");
$("#sideTitle").textContent=window.APP_NAME;
if(!(window.SFCloud&&window.SFCloud.enabled)){const sn0=document.querySelector(".side-note .eyebrow");if(sn0)sn0.textContent="Clickable mockup · demo";}

function toast(t,ms,act){const e=$("#toast");e.replaceChildren(document.createTextNode(t));e.classList.toggle("has-action",!!act);if(act){const b=document.createElement("button");b.type="button";b.className="toast-act";b.textContent=act.label||"Undo";b.onclick=ev=>{ev.preventDefault();ev.stopPropagation();e.classList.remove("show");if(act.onClick)act.onClick()};e.appendChild(b)}e.classList.add("show");clearTimeout(e._t);e._t=setTimeout(()=>e.classList.remove("show","has-action"),ms||(act?5000:1900))}
const DEFAULT_NOTIFY_SETTINGS={sleds:true,articles:true,photos:true,listings:true};
function notifySettings(){
  const src=CLOUD&&CLOUD.notifySettings?CLOUD.notifySettings():LS.get("notifySettings",{});
  return Object.assign({},DEFAULT_NOTIFY_SETTINGS,src||{});
}
function setNotifySetting(key,on){
  if(CLOUD&&CLOUD.saveNotifySettings){CLOUD.saveNotifySettings({[key]:!!on});return}
  const s=notifySettings();s[key]=!!on;LS.set("notifySettings",s);
}
function notifyReads(){
  if(CLOUD&&CLOUD.notifyReads)return CLOUD.notifyReads()||{};
  return LS.get("notifyReads",{})||{};
}
function markNotificationRead(id){
  if(!id)return;
  if(CLOUD&&CLOUD.markNotificationRead){CLOUD.markNotificationRead(id);return}
  const r=notifyReads();r[id]=true;LS.set("notifyReads",r);
}
function markAllNotificationsRead(){
  const ids=visibleNotifications().map(n=>n.id);
  if(CLOUD&&CLOUD.markNotificationsRead){CLOUD.markNotificationsRead(ids);return}
  const r=notifyReads();ids.forEach(id=>r[id]=true);LS.set("notifyReads",r);
}
function rawNotifications(){
  if(CLOUD&&CLOUD.enabled&&CLOUD.user&&CLOUD.notifications)return CLOUD.notifications()||[];
  return window.SAMPLE_NOTIFICATIONS||[];
}
function visibleNotifications(){
  const st=notifySettings();
  return rawNotifications().filter(n=>{
    if(!n||!n.kind)return false;
    if(n.kind==="sled"&&!canViewCatalog())return false;
    if(n.kind==="photo"&&!premium())return false;
    if(n.kind==="listing"&&!canSell())return false;
    if(n.kind==="sled"&&st.sleds===false)return false;
    if(n.kind==="article"&&st.articles===false)return false;
    if(n.kind==="photo"&&st.photos===false)return false;
    if(n.kind==="listing"&&st.listings===false)return false;
    return true;
  }).slice().sort((a,b)=>(b.created||0)-(a.created||0));
}
function unreadNotificationCount(){const r=notifyReads();return visibleNotifications().filter(n=>!r[n.id]).length}
function notifyWhen(ts){
  const t=+ts||0;if(!t)return"";
  const d=Date.now()-t;
  if(d<60000)return"Just now";
  if(d<3600000)return Math.floor(d/60000)+" min ago";
  if(d<86400000)return Math.floor(d/3600000)+" hr ago";
  return new Date(t).toLocaleDateString();
}
const NOTIFY_ICONS={sled:"❄",article:"📖",photo:"📷",listing:"$"};
function bellBtn(){
  const n=unreadNotificationCount();
  const on=(location.hash||"").indexOf("#/notifications")===0;
  return `<a class="act bell${on?" on":""}" href="#/notifications" aria-label="${n?n+" unread notifications":"Notifications"}">${n?`<span class="bell-count">${n>9?"9+":n}</span>`:""}<span class="bell-ic" aria-hidden="true">🔔</span></a>`;
}
function bar(title,{back=false,sub="",act=""}={}){
  $("#appbar").innerHTML=(back?'<button class="back" onclick="history.length>1?history.back():location.hash=\'#/home\'" aria-label="Back">‹</button>':"")+
  '<h2>'+esc(title)+(sub?'<span class="sub">'+esc(sub)+'</span>':"")+'</h2>'+(canViewAs()?`<label class="viewas" title="${CLOUD?"Admin: preview another role on this screen only":"Switch the demo role"}"><span>Viewing as</span><select id="viewAs" aria-label="Viewing as">${[["free","Free"],["premium","Premium"],["lapsed","Lapsed"],["admin","Admin"]].map(([k,l])=>`<option value="${k}" ${role()===k?"selected":""}>${l}</option>`).join("")}</select></label>`:"")+bellBtn()+act;
  const va=$("#viewAs");if(va)va.onchange=()=>{setRole(va.value);toast("Viewing as "+va.options[va.selectedIndex].text);route()};
}
function tab(t){document.querySelectorAll(".tabbar a").forEach(a=>a.classList.toggle("on",a.dataset.tab===t))}
const isOwn=s=>!!(s.mine||s.userAdded);
const hidden=s=>{const m=M(s.maker);return !canViewCatalog()&&!isOwn(s)&&!!m&&!isFree(m)};
const lockedPh=(cls,tag="a")=>`<${tag} class="${cls} lockph"${tag==="a"?' href="#/upgrade"':""}><span class="lk">🔒</span><span class="lt">Premium maker. Upgrade to see</span></${tag}>`;
const tileHref=s=>hidden(s)?"#/upgrade":"#/sled/"+s.id;
const tileTh=s=>hidden(s)?lockedPh("th","div"):`<div class="th" style="background-image:url('${s.img}')"></div>`;
const groupList=(arr,cur,showMk)=>`<div class="list card">${arr.map(x=>`<a class="mrow" href="${tileHref(x)}"><span class="gthumb">${hidden(x)?'<span class="glk">🔒</span>':`<span style="background-image:url('${x.img}')"></span>`}</span><span class="tx"><div class="n">@${esc(x.user)}${x.id===cur?" · this entry":""}${isOwn(x)?" (you)":""}</div>${showMk?`<div class="d">${esc(mk(x))} · ${esc(x.model)}</div>`:""}<div class="d">📅 ${esc(x.years)} · 📍 ${esc(x.locType==="na"?"Location NA":(x.town||"—"))} · ${x.imgs.length} photo${x.imgs.length==1?"":"s"}${hidden(x)?" · Premium maker":""}</div></span><span class="lk">›</span></a>`).join("")}</div>`;
const nudge=s=>{const m=+s.maker&&M(s.maker);return isOwn(s)&&m&&!isFree(m)&&!canViewCatalog()?`<a class="nudge" href="#/upgrade">🔒 Unlock the full history of ${esc(disp(m))} →</a>`:""};
const makerName=id=>disp(M(id));
const sampleTag=s=>s.user&&!s.userAdded?' <span class="sample-tag">Example data</span>':"";
const initials=u=>u.replace(/[^a-z]/gi," ").trim().split(/\s+/).map(w=>w[0]).join("").slice(0,2).toUpperCase();

function postCard(s){
  const L=liked()[s.id];
  return `<article class="card post">${hidden(s)?lockedPh("ph"):`<a href="#/sled/${s.id}"><div class="ph" style="background-image:url('${s.img}')">${s.imgs&&s.imgs.length>1?`<span class="pcount">▣ ${s.imgs.length}</span>`:""}</div></a>`}
  <div class="meta"><div class="who"><span class="av">${initials(s.user)}</span>@${esc(s.user)}${sampleTag(s)}</div>
  <a href="#/sled/${s.id}" style="text-decoration:none"><div class="t">${esc(mk(s))} ${esc(s.model)}</div>
  <div class="m">Est. ${esc(s.years)} · ${esc(s.condition)}${s.town&&s.locType!=="na"?" · 📍 "+esc(s.town):""}</div></a>${editedNote(s)}${nudge(s)}
  <div class="bar"><button data-like="${s.id}">${L?"♥":"♡"} ${s.likes+(L?1:0)}</button><button type="button" data-soon>💬 Comment</button><button type="button" data-soon>↗ Share</button></div>${modBar("sled",s)}</div></article>`;
}
function bindLikes(){document.querySelectorAll("[data-like]").forEach(b=>b.onclick=()=>{const l=liked();l[b.dataset.like]=!l[b.dataset.like];LS.set("liked",l);route()})}
function commentBlock(targetType,targetId){
  const list=commentsOn(targetType,targetId);
  const form=premium()?`<form class="form cmt-form" data-cmt="${esc(targetType)}" data-tid="${esc(String(targetId))}">
    <label>Add a comment<textarea name="body" rows="3" maxlength="2000" placeholder="Write a comment…"></textarea></label>
    ${pickerHTML("cmtpk-"+String(targetId).replace(/[^a-z0-9_-]/gi,""),false)}
    <p class="legend" style="margin:0;padding:0">Optional photos (JPEG, PNG or WebP, about 2 MB each). You can post a comment, photos, or both.</p>
    <button class="btn pine" type="submit">Post comment</button></form>`
    :(lapsed()?`<p class="legend">Renew to comment or add photos.</p><a class="btn gold" href="#/upgrade">Renew membership · $15/yr</a>`:`<p class="legend">Commenting and photo comments are part of Premium.</p><a class="btn gold" href="#/upgrade">Join · $15/yr</a>`);
  const rows=list.map(c=>`<article class="cmt-card"><div class="who"><span class="av">${initials(c.user||"")}</span>@${esc(c.user||"member")}${sampleTag(c)}</div>
    ${c.body?`<p>${esc(c.body)}</p>`:""}
    ${(c.imgs||[]).length?`<div class="cmt-phs">${c.imgs.map(u=>`<span style="background-image:url('${u}')"></span>`).join("")}</div>`:""}
    ${canEdit(c)?`<button type="button" class="linkish" data-delcmt="${esc(c.id)}">Delete</button>`:""}${modBar("comment",c)}</article>`).join("")||'<p class="legend">No comments yet.</p>';
  return `<h3 class="sec" id="comments">Comments</h3><div class="cmt-list">${rows}</div><div class="pad" style="padding-top:0">${form}</div>`;
}
function bindComments(){
  document.querySelectorAll("[data-delcmt]").forEach(b=>b.onclick=()=>{if(!confirm("Delete this comment?"))return;deleteComment(b.dataset.delcmt);toast("Comment deleted");route()});
  document.querySelectorAll("form.cmt-form").forEach(f=>{
    const pid=f.getAttribute("data-tid"), typ=f.getAttribute("data-cmt"), pk=f.querySelector(".picker");
    const getPics=pk?picker(pk.id,[],["images/ff-flexy-racer-200.jpg","images/collection-pictorial-deck-photos-p31.jpg","images/collection-red-swirl-deck-photos-p28.jpg"]):()=>[];
    f.onsubmit=async e=>{e.preventDefault();if(!premium()){location.hash="#/upgrade";return}const body=String(new FormData(f).get("body")||"").trim().slice(0,2000);const pics=getPics();if(!body&&!pics.length){toast("Write a comment or add a photo");return}
      try{const imgs=pics.length?await storePics(pics):[];addComment({id:"cm"+Date.now(),user:me(),userAdded:true,mine:true,targetType:typ,targetId:pid,body,imgs});toast("Comment posted");route()}catch(err){saveErr(err)}}});
}

const UGC_LABEL={sled:"sled",listing:"sale listing",photo:"photo post",comment:"comment"};
const REPORT_REASONS=[["spam","Spam or advertising"],["abusive","Harassment, hate or abuse"],["sexual","Sexual or violent content"],["scam","Scam or fraud"],["off_topic","Not about sleds / off-topic"],["other","Something else"]];
const modBar=(kind,x)=>{if(!x||ownUGC(x))return "";const u=x.user||"member";return `<div class="modbar"><button type="button" class="linkish" data-report="${kind}" data-rid="${esc(String(x.id))}">⚑ Report</button><span class="muted"> · </span><button type="button" class="linkish" data-blockid="${esc(x.ownerId||"")}" data-blockh="${esc(u)}">Block @${esc(u)}</button></div>`};
const findUGC=(kind,id)=>(kind==="sled"?allSleds:kind==="listing"?allListings:kind==="photo"?allPhotoPosts:allComments)().find(x=>String(x.id)===String(id));
function closeSheet(){const o=document.getElementById("sheet");if(o)o.remove();restoreChrome(true)}
function sheet(html){closeSheet();const o=document.createElement("div");o.id="sheet";o.className="sheet-veil";o.innerHTML=`<div class="sheet" role="dialog" aria-modal="true">${html}</div>`;document.body.appendChild(o);o.addEventListener("click",e=>{if(e.target===o)closeSheet()});return o}
async function doBlock(id,handle){if(CLOUD)await CLOUD.block(id,handle);else{const l=LS.get("blocks",[]).filter(b=>b.handle!==handle);l.push({id:id||"",handle});LS.set("blocks",l)}}
async function doUnblock(id,handle){if(CLOUD)await CLOUD.unblock(id,handle);else LS.set("blocks",LS.get("blocks",[]).filter(b=>!((id&&b.id===id)||b.handle===handle)))}
function sendReportForm(r){try{if(!SUGGEST_FORM.action)return;const b=new URLSearchParams(),F=SUGGEST_FORM.fields;
  const link=r.kind==="sled"?"#/sled/"+r.id:r.kind==="listing"?"#/listing/"+r.id:r.kind==="photo"?"#/photopost/"+r.id:"(comment "+r.id+")";
  const msg=`[REPORT] ${r.reason} · ${UGC_LABEL[r.kind]||r.kind} by @${r.user}\n${r.details||"(no details)"}\n${String(r.id).startsWith("c")||r.stored?"https://sledfinder.com/"+link:link}\nSaved in Supabase: ${r.stored?"yes (see Profile → Reports)":"no"}`;
  b.append(F.category,"Other");b.append(F.message,msg);if(F.name)b.append(F.name,CLOUD&&CLOUD.user?"@"+me():"(signed out)");if(F.email)b.append(F.email,CLOUD&&CLOUD.user&&CLOUD.email?CLOUD.email():"");if(F.context)b.append(F.context,"Content report · "+location.hash+" · "+navigator.userAgent.slice(0,120));
  fetch(SUGGEST_FORM.action,{method:"POST",mode:"no-cors",body:b}).catch(()=>{})}catch(e){}}
function openReport(kind,id){const x=findUGC(kind,id);if(!x)return;const u=x.user||"member";
  const o=sheet(`<h3 style="margin:0 0 6px;font-family:var(--serif)">Report this ${UGC_LABEL[kind]||"post"}</h3><p class="small muted" style="margin:0 0 10px">Reports go to the Sled Finder team, who review them and remove content that breaks the <a href="#/terms">community guidelines</a>.</p>
  <form id="repf" class="form" style="padding:0"><label>Reason<select name="reason">${REPORT_REASONS.map(([v,l])=>`<option value="${v}">${esc(l)}</option>`).join("")}</select></label>
  <label>Details (optional)<textarea name="details" rows="3" maxlength="1000" placeholder="What's wrong with it?"></textarea></label>
  <label style="display:flex;gap:8px;align-items:center;font-weight:400"><input type="checkbox" name="block" style="width:auto"> Also block @${esc(u)}</label>
  <div class="row2"><button type="button" class="btn" id="repcancel">Cancel</button><button type="submit" class="btn solid">Send report</button></div></form>`);
  o.querySelector("#repcancel").onclick=closeSheet;
  o.querySelector("#repf").onsubmit=async e=>{e.preventDefault();const f=e.target,fd=new FormData(f),b=f.querySelector("button[type=submit]");b.disabled=true;b.textContent="Sending…";
    const reason=String(fd.get("reason")),details=String(fd.get("details")||"").trim().slice(0,1000);let stored=false;
    try{if(CLOUD&&x.cloudId)stored=(await CLOUD.report({kind,targetId:x.cloudId,targetOwner:x.ownerId,targetHandle:u,reason,details})).stored}catch(err){console.warn(err)}
    sendReportForm({kind,id:x.id,user:u,reason,details,stored});
    if(fd.get("block"))await doBlock(x.ownerId,u);
    closeSheet();toast(fd.get("block")?"Report sent and @"+u+" blocked":"Thanks. Your report was sent to the Sled Finder team.",4000);route()}}
function openBlock(id,handle){const o=sheet(`<h3 style="margin:0 0 6px;font-family:var(--serif)">Block @${esc(handle)}?</h3><p class="small" style="margin:0 0 12px">You won't see their sleds, sale listings, photo posts or comments. They aren't told. You can unblock them under Profile → Blocked users.</p><div class="row2"><button type="button" class="btn" id="blkc">Cancel</button><button type="button" class="btn solid" id="blky" style="background:var(--red);border-color:var(--red)">Block</button></div>`);
  o.querySelector("#blkc").onclick=closeSheet;o.querySelector("#blky").onclick=async()=>{await doBlock(id,handle);closeSheet();toast("Blocked @"+handle,3000);route()}}
function bindModeration(){document.querySelectorAll("[data-report]").forEach(b=>b.onclick=()=>openReport(b.dataset.report,b.dataset.rid));document.querySelectorAll("[data-blockh]").forEach(b=>b.onclick=()=>openBlock(b.dataset.blockid,b.dataset.blockh));
  document.querySelectorAll("[data-unblock]").forEach(b=>b.onclick=async()=>{await doUnblock(b.dataset.unblock,b.dataset.uh);toast("Unblocked @"+b.dataset.uh);route()});
  document.querySelectorAll("[data-mod]").forEach(b=>b.onclick=async()=>{b.disabled=true;try{await CLOUD.moderate(b.dataset.rep,b.dataset.mod);toast(b.dataset.mod==="hide"?"Hidden for everyone":"Report dismissed");route()}catch(err){b.disabled=false;toast(err.message||String(err),6000)}})}

const R={};
const STATE_NAMES={"illinois":"IL","wisconsin":"WI","michigan":"MI","indiana":"IN","iowa":"IA","minnesota":"MN","ohio":"OH","pennsylvania":"PA","new york":"NY","maine":"ME","massachusetts":"MA","california":"CA","texas":"TX","colorado":"CO","missouri":"MO"};
async function geocode(city,state,zip){
  city=(city||"").trim();state=(state||"").trim();zip=(zip||"").trim();
  let st=state.length>2?(STATE_NAMES[state.toLowerCase()]||state.toUpperCase()):state.toUpperCase();
  const key=(city+", "+st).toLowerCase();
  if(city&&window.TOWN_COORDS[key])return {lat:window.TOWN_COORDS[key][0],lng:window.TOWN_COORDS[key][1],how:"table"};
  try{ // low-volume Nominatim fallback (mockup only), rounded to town level
    const q=zip?`postalcode=${encodeURIComponent(zip)}`:`city=${encodeURIComponent(city)}&state=${encodeURIComponent(st)}`;
    if(zip||city){const ac=window.AbortController?new AbortController():null;const to=setTimeout(()=>ac&&ac.abort(),4000);const r=await fetch(`https://nominatim.openstreetmap.org/search?format=json&countrycodes=us&limit=1&${q}`,{headers:{"Accept":"application/json"},signal:ac?ac.signal:undefined});clearTimeout(to);
      const j=await r.json();if(j&&j[0])return {lat:Math.round(+j[0].lat*100)/100,lng:Math.round(+j[0].lon*100)/100,how:"nominatim"};}
  }catch(e){}
  if(window.STATE_CENTROIDS[st])return {lat:window.STATE_CENTROIDS[st][0],lng:window.STATE_CENTROIDS[st][1],how:"state"};
  return null;
}
// ===== Countries: US (ZIP), Canada (province + optional FSA), UK (county + optional outward postcode),
// Ireland (county + optional Eircode routing key). Town level only: never a street address or full postcode.
const COUNTRIES={US:{name:"United States",short:"USA",flag:"🇺🇸",cc:"us"},CA:{name:"Canada",short:"Canada",flag:"🇨🇦",cc:"ca"},GB:{name:"United Kingdom",short:"UK",flag:"🇬🇧",cc:"gb"},IE:{name:"Ireland",short:"Ireland",flag:"🇮🇪",cc:"ie"}};
const ccOf=s=>s&&COUNTRIES[s.country]?s.country:"US";
const CA_PROV={AB:"Alberta",BC:"British Columbia",MB:"Manitoba",NB:"New Brunswick",NL:"Newfoundland and Labrador",NS:"Nova Scotia",NT:"Northwest Territories",NU:"Nunavut",ON:"Ontario",PE:"Prince Edward Island",QC:"Quebec",SK:"Saskatchewan",YT:"Yukon"};
const CA_CENT={AB:[53.9,-116.6],BC:[53.7,-127.6],MB:[53.8,-98.8],NB:[46.5,-66.2],NL:[53.1,-57.7],NS:[44.7,-63.7],NT:[64.8,-124.8],NU:[70.3,-83.1],ON:[50.0,-85.3],PE:[46.5,-63.4],QC:[52.9,-73.5],SK:[52.9,-106.5],YT:[64.3,-135.0]};
const UK_NATIONS={England:[52.6,-1.5],Scotland:[56.8,-4.2],Wales:[52.3,-3.7],"Northern Ireland":[54.6,-6.7]};
const IE_COUNTIES=["Carlow","Cavan","Clare","Cork","Donegal","Dublin","Galway","Kerry","Kildare","Kilkenny","Laois","Leitrim","Limerick","Longford","Louth","Mayo","Meath","Monaghan","Offaly","Roscommon","Sligo","Tipperary","Waterford","Westmeath","Wexford","Wicklow"];
// Keep only the coarse part of a postcode. Returns {v, cut} (cut = we dropped the rest).
function coarsePostal(cc,raw){const t=String(raw||"").toUpperCase().replace(/[^A-Z0-9 ]/g,"").trim();if(!t)return {v:"",cut:false};
  if(cc==="US"){const m=t.match(/^\d{5}/);return {v:m?m[0]:"",cut:t.replace(/\s/g,"").length>5}}
  const n=t.replace(/\s+/g,"");
  if(cc==="CA"){const m=n.match(/^[ABCEGHJ-NPRSTVXY]\d[A-Z]/);return {v:m?m[0]:"",cut:n.length>3}}
  if(cc==="IE"){const m=n.match(/^([AC-FHKNPRTV-Y]\d{2}|D6W)/);return {v:m?m[0]:"",cut:n.length>3}}
  if(cc==="GB"){let out=t.includes(" ")?t.split(/\s+/)[0]:(n.length>=5&&/\d[A-Z]{2}$/.test(n)?n.slice(0,-3):n);const ok=/^[A-Z]{1,2}\d[A-Z\d]?$/.test(out);return {v:ok?out:"",cut:ok&&out!==n}}
  return {v:"",cut:false}}
const regionDisp=(cc,r)=>!r?"":cc==="IE"?"Co. "+r:r;
function placeTown(cc,city,region,nation,postal){if(cc==="US")return null;const parts=[city,regionDisp(cc,region)].filter(Boolean);if(!parts.length&&postal)parts.push(postal);if(cc==="GB"&&nation&&!region)parts.push(nation);parts.push(COUNTRIES[cc].short);return parts.join(", ")}
// Free, no-key geocoding via OpenStreetMap Nominatim: browser sends the page as Referer; we space calls >1 s apart
// and stop after a few seconds each. Results are rounded to town level (2 decimals ≈ 1 km); region fallbacks to 1 decimal.
let nomLast=0;
async function nominatim(params){const wait=nomLast+1100-Date.now();if(wait>0)await new Promise(r=>setTimeout(r,wait));nomLast=Date.now();
  const ac=window.AbortController?new AbortController():null;const to=setTimeout(()=>ac&&ac.abort(),4000);
  try{const r=await fetch("https://nominatim.openstreetmap.org/search?format=json&accept-language=en&"+params,{headers:{"Accept":"application/json"},signal:ac?ac.signal:undefined});return await r.json()}catch(e){return []}finally{clearTimeout(to)}}
const rnd=(x,d)=>Math.round(+x*Math.pow(10,d))/Math.pow(10,d);
const PLACE_TYPES=/^(city|town|village|hamlet|suburb|municipality|locality|neighbourhood|quarter|borough|isolated_dwelling|county|state_district)$/;
async function geocodeIntl(cc,city,region,nation,postal){
  const C=COUNTRIES[cc],enc=encodeURIComponent,reg=cc==="CA"?(CA_PROV[region]||region):region,start=Date.now(),late=()=>Date.now()-start>11000;
  const pick=(j,needle)=>{j=(j||[]).filter(x=>PLACE_TYPES.test(x.addresstype||x.type||""));if(!j.length)return null;if(needle){const n=needle.toLowerCase();const hit=j.find(x=>String(x.display_name).toLowerCase().includes(n));if(hit)return hit}return j[0]};
  if(city){let j=await nominatim(`countrycodes=${C.cc}&limit=5&q=${enc([city,reg].filter(Boolean).join(", "))}`);let h=pick(j);
    if(!h&&!late()){j=await nominatim(`countrycodes=${C.cc}&limit=8&q=${enc(city)}`);h=pick(j,reg||nation)}
    if(h)return {lat:rnd(h.lat,2),lng:rnd(h.lon,2),how:"town"}}
  if(postal&&!late()){const j=await nominatim(`countrycodes=${C.cc}&limit=1&postalcode=${enc(postal)}`);if(j&&j[0])return {lat:rnd(j[0].lat,2),lng:rnd(j[0].lon,2),how:"postal"}}
  if(reg&&!late()){const j=await nominatim(`countrycodes=${C.cc}&limit=1&q=${enc(reg)}`);if(j&&j[0])return {lat:rnd(j[0].lat,1),lng:rnd(j[0].lon,1),how:"region"}}
  if(cc==="CA"&&CA_CENT[region])return {lat:CA_CENT[region][0],lng:CA_CENT[region][1],how:"region"};
  if(cc==="GB"&&UK_NATIONS[nation])return {lat:UK_NATIONS[nation][0],lng:UK_NATIONS[nation][1],how:"region"};
  return null}
const ccSelect=(name,cur)=>`<select name="${name}">${Object.keys(COUNTRIES).map(k=>`<option value="${k}" ${k===cur?"selected":""}>${COUNTRIES[k].flag} ${COUNTRIES[k].name}</option>`).join("")}</select>`;
function locFields(cc,L){L=L||{};const city=esc(L.city||""),reg=L.region||"",pc=esc(L.postal||"");const sm='style="text-transform:none;letter-spacing:0;font-weight:400;color:var(--muted)"';
  if(cc==="US")return `<div class="row2"><label>City / town<input name="city" value="${city}" placeholder="Schaumburg"></label><label>State<input name="state" value="${esc(reg)}" placeholder="IL" maxlength="20"></label></div>
  <label>or ZIP<input name="zip" value="${pc}" inputmode="numeric" maxlength="5" placeholder="60193"></label>`;
  if(cc==="CA")return `<label>City / town<input name="city" value="${city}" placeholder="Toronto"></label>
  <label>Province / territory<select name="state"><option value="">Choose…</option>${Object.keys(CA_PROV).map(k=>`<option value="${k}" ${k===reg?"selected":""}>${CA_PROV[k]}</option>`).join("")}</select></label>
  <label>Postal code — first 3 only (optional)<input name="zip" value="${pc}" maxlength="7" placeholder="M5V" autocapitalize="characters"><small ${sm}>Only the first 3 characters (e.g. M5V) are kept. Never the full postal code.</small></label>`;
  if(cc==="GB")return `<label>City / town / village<input name="city" value="${city}" placeholder="Kendal"></label>
  <div class="row2"><label>County<input name="state" value="${esc(reg)}" placeholder="Cumbria" maxlength="40"></label><label>Nation<select name="nation"><option value="">Choose…</option>${Object.keys(UK_NATIONS).map(k=>`<option ${k===L.nation?"selected":""}>${k}</option>`).join("")}</select></label></div>
  <label>Postcode — first part only (optional)<input name="zip" value="${pc}" maxlength="8" placeholder="LA9" autocapitalize="characters"><small ${sm}>Only the first part (e.g. LA9 or SW1A) is kept. Never the full postcode.</small></label>`;
  return `<label>City / town / village<input name="city" value="${city}" placeholder="Galway"></label>
  <label>County<select name="state"><option value="">Choose…</option>${IE_COUNTIES.map(k=>`<option ${k===reg?"selected":""}>${k}</option>`).join("")}</select></label>
  <label>Eircode — first 3 only (optional)<input name="zip" value="${pc}" maxlength="8" placeholder="H91" autocapitalize="characters"><small ${sm}>Only the routing key (e.g. H91) is kept. Never the full Eircode.</small></label>`}
const townC=x=>x&&x.town?(x.town+(x.country&&x.country!=="US"&&!/(Canada|UK|Ireland)$/.test(x.town)?", "+COUNTRIES[x.country].short:"")):"";
const locLine=s=>s.locType==="na"?"Unknown / NA (no map pin)":(s.town?`${s.locType==="now"?"Now in":"Found in"} ${s.town}`:"");
const makerEntries=()=>MAKERS.flatMap(m=>m.id==2?Object.keys(SPLIT_BRANDS).map(k=>({value:k,label:SPLIT_BRANDS[k].label,m,brand:SPLIT_BRANDS[k].brand})):[{value:String(m.id),label:disp(m),m,brand:""}]).sort((a,b)=>a.label.localeCompare(b.label));
const makerOpts=legacy2=>(legacy2?`<option value="2">${esc(disp(M(2)))} (older post: pick Fire Fly or Yankee Clipper)</option>`:"")+makerEntries().map(e=>`<option value="${e.value}">${esc(e.label)}</option>`).join("");
function teaser(m){
  const p=m.p, ms=models(m);
  const line=p&&p.text?firstSentence(p.text[0]):"[History coming soon] No written history for this maker yet.";
  const ml=(m.models||"").split(/,\s*/).filter(Boolean);
  return `<div class="teaser"><p class="eyebrow" style="margin:0 0 6px">From the Premium profile 🔒</p>
  <p class="t1">${esc(line)}</p><p class="t2">${esc(p&&p.text?(p.text.slice(1).join(" ")||"More history, dates and sources in Premium."):"Premium will add the company history as it is researched.")}</p>
  ${ml.length?`<div class="mlist"><b>Models (${ml.length})</b>${ml.map((x,i)=>`<span class="${i>0?"bl":""}">${esc(i>0?"████████":x)}</span>`).join("")}</div>`:""}
  ${p&&(p.ad||p.img)?`<div class="tad" style="background-image:url('${p.ad||p.img}')"><span>🔒 Period ad &amp; photos</span></div>`:""}
  <a class="btn gold" href="#/upgrade" style="margin-top:10px">Unlock ${esc(disp(m))} · $15/yr</a></div>`;
}
R.home=()=>{bar(window.APP_SHORT,{sub:"Rosebud Sled Museum",act:'<a class="act" href="#/search" aria-label="Search">⌕</a>'});tab("home");
  const feed=allSleds().filter(s=>s.shared);
  const free=MAKERS.filter(isFree);
  return `<div class="hero" style="background-image:url(images/hero-flexible-flyer-3c-deck-p60.jpg)"><div class="in"><b>Coasting Through History</b><span>American sled makers, 1850–1990 · tap for the timeline</span></div><a href="#/timeline" style="position:absolute;inset:0;z-index:2" aria-label="Timeline"></a></div>
  <div class="chips"><a class="chip on" href="#/database">Sled Maker and Model Database</a><a class="chip" href="#/identify">📷 Photo ID ${previewBadge}</a><a class="chip" href="#/idhelp">What sled is this?</a><a class="chip" href="#/map">🗺 Sled Picker Map ${canViewCatalog()?"":"🔒"}</a><a class="chip" href="#/sale">Sleds for Sale ${canSell()?"":"🔒"}</a><a class="chip" href="#/photos">Community photos ${premium()?"":"🔒"}</a><a class="chip" href="#/search">Search</a><a class="chip" href="#/timeline">Timeline ${premium()?"":"🔒"}</a><a class="chip" href="#/articles">Articles</a><a class="chip" href="#/events">Upcoming Events</a>${outLinkChips()}</div>
  <div class="pad" style="padding-top:12px;padding-bottom:0"><a class="btn pine" href="#/identify">📷 Identify a sled from a photo ${previewBadge}${canViewCatalog()?"":" · try the preview"}</a>${orderMagBtn("margin-top:10px")}<button type="button" class="btn" style="margin-top:10px" onclick="startTour()">▶ Start tour</button><p class="legend" style="margin:8px 0 0;padding:0;text-align:center"><a href="#/suggest">💬 Send a suggestion to the developer</a></p></div>
  ${canViewCatalog()?"":dbIntro()+databaseGate()}
  ${!canViewCatalog()?"":`<h3 class="sec">What sled is this? <a href="#/idhelp">See all</a></h3>
  <div style="padding:0 16px">${window.ID_POSTS.slice(0,1).map(q=>`<a class="card idcard" href="#/idhelp"><div class="th" style="background-image:url('${q.img}')"></div><div><div class="small" style="font-weight:600">@${esc(q.user)} <span class="sample-tag">Example</span></div><div style="font-size:.84rem;margin-top:3px">${esc(q.q)}</div><div class="small muted" style="margin-top:3px">${q.answers.length} answer${q.answers.length==1?"":"s"} · Help identify →</div></div></a>`).join("")}</div>`}
  <h3 class="sec">Free makers <a href="#/makers">All ${MAKERS.length}</a></h3>
  <div class="hscroll">${free.map(m=>`<a class="card mk" href="#/maker/${m.id}"><div class="th" style="background-image:url('${(mImgs(models(m).find(x=>mImgs(x).length)||{})[0])||""}')"></div><div class="n">${esc(disp(m))}</div><div class="d">${esc(m.area)}</div></a>`).join("")}</div>
  ${premium()||openAccess()?"":`<a class="promo" href="#/upgrade"><img class="cv" src="images/vintage-runner-tuxedo-racer-cover-p1.jpg" alt=""><div><b>Become a member</b><span style="display:block;opacity:.8;margin-bottom:2px">${Object.keys(FREE).length} free · ${MAKERS.length-Object.keys(FREE).length} premium</span><span>Post your sleds, use the Sled Maker and Model Database, full histories, period ads, the timeline and exclusive articles. $15/year.</span></div></a>`}
  <h3 class="sec">Sleds for Sale <a href="#/sale">See all</a></h3>
  ${canSell()?`<div class="hscroll">${allListings().slice(0,4).map(l=>`<a class="card mk" href="#/listing/${l.id}"><div class="th" style="background-image:url('${l.img}')"></div><div class="n">${l.price?esc(l.price)+" · ":""}${esc(l.title.replace("[sample] ",""))}</div><div class="d">${esc(l.town)} · Ships: ${esc(l.ship)}</div></a>`).join("")}</div>`:`<div style="padding:0 16px 8px">${signInGate("Sign in to see Sleds for Sale","Create a free account or sign in to browse listings and post a sled for sale. Locations are shown by town only.")}</div>`}
  ${canViewCatalog()?dbIntro()+`<div class="feed">${feed.map(postCard).join("")}</div>`:""}
  ${outLinkAbout()}`;
};
R.database=()=>{const html=R.home();tab("database");setTimeout(()=>{const el=$("#database"),v=$("#view");if(el&&v)v.scrollTop=Math.max(0,el.offsetTop-8)},0);return html};
R.collection=()=>{bar("My Collection",{sub:"@"+me(),act:'<a class="act" href="#/add" aria-label="Add">＋</a>'});tab("collection");
  setTimeout(()=>{const g=$("#colgrid");if(!g)return;const tiles=[...g.children];document.querySelectorAll("#colf [data-f]").forEach(b=>b.onclick=()=>{const f=b.dataset.f;document.querySelectorAll("#colf [data-f]").forEach(x=>x.classList.toggle("on",x===b));
    tiles.forEach(t=>t.style.display=(f==="shared"&&t.dataset.sh!=="1")||(f==="private"&&t.dataset.sh==="1")?"none":"");
    (f==="maker"?tiles.slice().sort((a,b)=>a.dataset.mk.localeCompare(b.dataset.mk)):tiles).forEach(t=>g.appendChild(t))})});
  const mine=allSleds().filter(s=>s.mine||s.userAdded);
  if(!canViewCatalog())return lapsed()?`<div class="lapsed-ghost">${mine.slice(0,4).map(()=>'<div class="lgt"></div>').join("")}</div>${gate("Membership lapsed",lapsedText(mine.length)+" While it's lapsed, your posts are hidden, including from you.")}`
    :gate("Post your sleds with membership","Cataloging and sharing sleds is part of Sled Finder membership ($15/yr). Free members can browse the free makers' curated galleries, the maker directory and Sleds for Sale.");
  if(CLOUD&&!CLOUD.user)return signInGate("Sign in to see your collection","Create a free account or sign in to add sleds and keep them under your name. You don't need a paid membership right now.");
  const makers=new Set(mine.map(s=>s.maker));
  return `<div class="stats"><div><b>${mine.length}</b><span>Sleds</span></div><div><b>${makers.size}</b><span>Makers</span></div><div><b>${mine.filter(s=>s.shared).length}</b><span>Shared</span></div></div>
  <div class="chips" id="colf"><button type="button" class="chip on" data-f="all">All</button><button type="button" class="chip" data-f="shared">Shared</button><button type="button" class="chip" data-f="private">Private</button><button type="button" class="chip" data-f="maker">By maker</button><a class="chip" href="#/insurance">🖨 Insurance list</a></div>
  <div class="grid2" id="colgrid">${mine.map(s=>`<a class="card tile" href="#/sled/${s.id}" data-sh="${s.shared?1:0}" data-mk="${esc(mk(s))}"><div class="th" style="background-image:url('${s.img}')"></div><span class="vis">${s.shared?"Shared":"🔒 Private"}</span><div class="n">${esc(mk(s))}</div><div class="d">${esc(s.model)} · ${esc(s.years)}</div><div class="d">📍 ${esc(s.locType==="na"?"Location NA":(s.town||"—"))}</div>${s.editedBy?'<div class="d edited-s">✎ Edited by Sled Finder</div>':""}${+s.maker&&M(s.maker)&&!isFree(M(s.maker))&&!canViewCatalog()?'<div class="d" style="color:var(--red);font-weight:600">🔒 Unlock full history</div>':""}</a>`).join("")}</div>
  <p class="legend" style="margin-bottom:20px">Sleds marked as samples are example data for this mockup. ${driveSyncOn()?"Sleds you add are saved in this browser and copied to Sled Finder's Google Drive.":"Sleds you add here are stored only in this browser."} ${openAccess()?"You can edit or delete your own posts. Paid membership is not required for a limited time.":"Paid members can edit or delete their own posts."}</p>`;
};
R.add=(editId)=>{const E=editId?allSleds().find(x=>x.id==editId):null;
  const draft=!editId?LS.get("idDraft",null):null;
  if(!editId&&!canPostSled()){if(openAccess()&&CLOUD&&!CLOUD.user){bar("Add a Sled",{sub:"Sign in to post"});tab("add");return signInGate("Sign in to add a sled","Create a free account or sign in so your sled is saved under your name. You don't need a paid membership right now.")}bar("Add a Sled",{sub:"Members only"});tab("add");return gate(lapsed()?"Membership lapsed":"Posting sleds is for members",lapsed()?lapsedText(allSleds().filter(isOwn).length)+" Renew to post again.":"Adding and sharing your sleds is part of Sled Finder membership ($15/yr).")}
  if(editId&&!canEdit(E))return R.upgrade("Editing your own submissions is a paid-member feature.");
  const pre=E||(draft?{maker:draft.maker,brand:draft.brand||"",makerText:draft.makerText||"",model:draft.model||"",years:draft.years||"",zip:draft.zip||""}:null);
  const adminEdit=E&&isAdmin()&&!isOwn(E);
  bar(E?(adminEdit?"Admin edit":"Edit Sled"):"Add a Sled",{back:!!E,sub:E?(adminEdit?"@"+E.user+" · as Sled Finder":"Your submission"):(openAccess()?"Free for a limited time":"Members")});tab(E?"collection":"add");
  const v=k=>E&&E[k]!=null?esc(E[k]):(draft&&draft[k]!=null?esc(draft[k]):"");
  const pics=["collection-red-swirl-deck-photos-p28.jpg","collection-pictorial-deck-photos-p31.jpg","sherwood-bros-sled-top-owner-horizontal.jpg","whx-young-america-c1855-p51.jpg","paris-dirigo-clipper-p56.jpg"];
  setTimeout(()=>{
    const carried=idCarryPhoto||(draft&&draft.photo?phURL(draft.photo):"");
    const carry=!E&&draft&&carried&&/^data:image\//.test(carried)?[carried]:[];
    const getPics=picker("addpk",E?E.imgs:carry,pics.map(p=>"images/"+p));
    bindMaker("addmk",pre);
    if(E){$("#addf").condition.value=E.condition;const lt=$("#addf").querySelector(`input[name=locType][value=${E.locType||"found"}]`);if(lt)lt.checked=true;$("#addf").shared.checked=!!E.shared}
    if(draft){if(draft.years)$("#addf").years.value=draft.years;if(draft.zip&&$("#addf").zip)$("#addf").zip.value=draft.zip;if(draft.model)$("#addf").model.value=draft.model}
    $("#addunk").onclick=()=>{$("#addf").years.value="Unknown"};
    $("#addf").country.onchange=ev=>{const F=$("#addf");$("#addloc").innerHTML=locFields(ev.target.value,{city:F.city?F.city.value:""})};
    $("#addf").onsubmit=async e=>{e.preventDefault();const btn=e.target.querySelector("button[type=submit]");if(btn.disabled)return;const lbl=btn.textContent;btn.disabled=true;btn.textContent="Saving…";try{const f=new FormData(e.target);
      const lt=f.get("locType"),cc=COUNTRIES[f.get("country")]?f.get("country"):"US",city=String(f.get("city")||"").trim(),st=String(f.get("state")||"").trim(),nation=String(f.get("nation")||"");
      const pc=coarsePostal(cc,f.get("zip")),zip=pc.v;
      if(lt!=="na"&&String(f.get("zip")||"").trim()&&!zip){toast(cc==="US"?"Please enter a 5-digit ZIP, or leave it blank.":"That postcode doesn't look right. Enter just the first part, or leave it blank.",4500);return}
      let g=null,town="NA";
      if(lt!=="na"){btn.textContent="Finding the map spot…";
        if(cc==="US"){g=(city||st||zip)?await geocode(city,st,zip):null;town=city?(city+(st?", "+st.toUpperCase():"")):(zip?"ZIP "+zip:(st?st.toUpperCase():""))}
        else{town=(city||st||zip||nation)?placeTown(cc,city,st,nation,zip):"";g=town?await geocodeIntl(cc,city,st,nation,zip):null}
        btn.textContent="Saving…";
        if(!town&&E){town=E.town;g=E.lat!=null?{lat:E.lat,lng:E.lng,how:E.geo}:null}}
      const pinNote=lt==="na"||!town?"":(!g?" · no map pin: we couldn't find that town (you can edit it later)":(g.how==="region"||g.how==="state"?" · map pin placed at the "+(cc==="US"?"state":cc==="CA"?"province":"county/region")+" centre":""))+(pc.cut?" · only the first part of the postcode was kept":"");
      const base=E?Object.assign({},E):{id:"u"+Date.now(),user:"you",userAdded:true,mine:true,likes:0};
      const s=Object.assign(base,makerVals(f),{model:f.get("model")||"Untitled sled",sledType:SLED_TYPES.includes(f.get("sledType"))?f.get("sledType"):"",years:String(f.get("years")||"").trim()||"Unknown",year:undefined,size:f.get("size")||"—",condition:f.get("condition"),found:f.get("found")||"—",notes:f.get("notes")||"",shared:!!f.get("shared"),locType:lt,country:cc,city:lt==="na"?"":city,region:lt==="na"?"":st,nation:cc==="GB"&&lt!=="na"?nation:"",postal:lt==="na"?"":zip,zip:cc==="US"&&lt!=="na"?zip:"",town:town,lat:g?g.lat:null,lng:g?g.lng:null,geo:g?g.how:null,imgs:getPics().length?await storePics(getPics()):["images/collection-red-swirl-deck-photos-p28.jpg"],img:undefined});s.img=s.imgs[0];if(adminEdit)s.editedBy="Sled Finder";
      if(E){await lsSave(()=>saveSled(s));toast("Changes saved"+pinNote,pinNote?5000:0)}else{await lsSave(()=>addSled(s));try{LS.set("idDraft",null)}catch(x){}idCarryPhoto=null;toast("Sled saved to your collection"+pinNote,pinNote?5000:0)}
      if(String(s.id).startsWith("u"))autoSync(s);
      location.hash="#/sled/"+s.id}catch(err){saveErr(err)}finally{btn.disabled=false;btn.textContent=lbl}};
  });
  const [ci,stt]=(E&&E.town&&E.town!=="NA"&&!/^ZIP /.test(E.town))?E.town.split(/,\s*/):["",""];
  const locInit=E&&E.country&&E.country!=="US"?{cc:E.country,city:E.city||"",region:E.region||"",nation:E.nation||"",postal:E.postal||""}:{cc:"US",city:E&&E.city!=null?E.city:(ci||""),region:E&&E.region!=null?E.region:(stt||""),postal:(E&&(E.zip||((String(E.town||"").match(/^ZIP (\d{5})$/)||[])[1])))||(draft&&draft.zip)||""};
  return `<form class="form" id="addf">
  ${pickerHTML("addpk",false)}
  ${makerFields("addmk",pre)}
  <label>Model<input name="model" value="${v("model")}" placeholder="e.g. Speedster, Lightning Guider"></label>
  <label>Sled type${typeSel("sledType",E&&E.sledType||"")}</label>
  <label>Estimated years of manufacture<span class="inl"><input name="years" value="${v("years")}" placeholder="e.g. c. 1925–1935"><button type="button" class="btn sm" id="addunk">Unknown</button></span><small class="hint">Your best estimate. Leave blank or tap Unknown if you're not sure.</small></label>
  <label>Size<input name="size" value="${v("size")}" placeholder="e.g. 42 in."></label>
  <label>Condition<select name="condition"><option>Excellent</option><option selected>Good</option><option>Fair</option><option>Poor</option><option>Restored</option></select></label>
  <label>Where found<input name="found" value="${v("found")}" placeholder="Estate sale, barn, auction…"></label>
  <fieldset class="locset"><legend>Map location (town level only)</legend>
  <div class="seg"><label><input type="radio" name="locType" value="found" checked> Where it was found / sourced</label><label><input type="radio" name="locType" value="now"> Where it is now</label><label><input type="radio" name="locType" value="na"> Unknown / NA (no map pin)</label></div>
  <label>Country${ccSelect("country",locInit.cc)}</label>
  <div id="addloc" style="display:flex;flex-direction:column;gap:14px">${locFields(locInit.cc,locInit)}</div>
  <small class="muted" style="font-size:.7rem">Only the town shows on the map. Never enter a street address or a full postcode. Choose NA if you don't know.</small></fieldset>
  <label>Notes<textarea name="notes" placeholder="Stencils, stamps, repairs, provenance…">${v("notes")}</textarea></label>
  <label class="toggle"><span>Share in the Sled Maker and Model Database<small>Off = only you can see it</small></span><span class="sw"><input type="checkbox" name="shared" checked><i></i></span></label>
  ${adminEdit?'<p class="legend" style="margin:0;padding:0">Saving marks this post “Edited by Sled Finder”.</p>':ackHTML()}
  <button class="btn solid" type="submit">${E?"Save changes":"Save sled"}</button>
  ${E?"":`<p class="legend" style="margin:0">${openAccess()?"You can edit or delete your own posts later.":"Paid members can edit or delete their own posts later."}</p>${draft?'<p class="legend" style="margin:0">Maker, years and origin ZIP were filled from the Photo ID preview'+((idCarryPhoto||(draft&&draft.photo&&phURL(draft.photo)))?"; your photo from Identify is attached above":"")+'. You can change anything before you save.</p>':""}<a class="btn" href="#/identify">📷 Identify from a photo first ${previewBadge}</a><a class="btn" href="#/idhelp">Not sure? Ask “What sled is this?”</a>`}</form>`;
};
R.edit=id=>R.add(id);
R.sled=id=>{const s=allSleds().find(x=>x.id==id);if(!s)return R.home();const m=+s.maker?M(s.maker):null;
  if(!canViewCatalog()){bar("Sled",{back:true});tab(isOwn(s)?"collection":"home");return isOwn(s)&&lapsed()?gate("Membership lapsed",lapsedText(allSleds().filter(isOwn).length)):databaseGate()}
  bar(m?disp(m):"Sled",{back:true,sub:s.model});tab(s.mine||s.userAdded?"collection":"home");
  const grp=sameModel(s);
  return `${gallery(s.imgs,hidden(s))}
  <div class="title-block"><h1>${esc(mk(s))} ${esc(s.model)}</h1><div class="small muted" style="margin-top:4px">@${esc(s.user)}${sampleTag(s)} · ${s.shared?"Shared":"🔒 Private"}</div>${editedNote(s)}${modBar("sled",s)}</div>
  ${nudge(s)?`<div style="padding:8px 16px 0">${nudge(s)}</div>`:""}<dl class="dl"><div><dt>Maker</dt><dd>${m?`<a href="#/maker/${m.id}">${esc(mk(s))}</a>`:(s.makerText?esc(s.makerText)+' <span class="unconf">unconfirmed</span>':"Unknown maker")}</dd></div><div><dt>Model</dt><dd>${esc(s.model)}</dd></div>${typeLine(s)}<div><dt>Est. years made</dt><dd>${esc(s.years)}</dd></div><div><dt>Size</dt><dd>${esc(s.size)}</dd></div><div><dt>Condition</dt><dd>${esc(s.condition)}</dd></div><div><dt>Where found</dt><dd>${esc(s.found)}</dd></div>${s.town||s.locType==="na"?`<div><dt>Map location</dt><dd>${esc(locLine(s))}${!s.userAdded?" [sample]":""}${s.lat!=null?' · <a href="#/map">Sled Picker Map</a>':""}</dd></div>`:""}<div><dt>Notes</dt><dd>${esc(s.notes)}</dd></div></dl>
  ${isOwn(s)&&m&&!isFree(m)&&!canViewCatalog()?teaser(m):""}<div style="padding:16px;display:flex;flex-direction:column;gap:10px">${m?`<a class="btn pine" href="#/maker/${m.id}">About ${esc(disp(m))}</a>`:`<a class="btn pine" href="#/unknown">Unknown / unconfirmed makers</a>`}${editBar(s,"#/edit/"+s.id,"sled")}</div>
  ${commentBlock("sled",s.id)}
  ${m&&grp.length>1?`<h3 class="sec">${esc(mk(s))} ${esc(s.model)}: ${grp.length} collectors</h3>${groupList(grp,s.id)}`:""}`;
};
R.makers=()=>{bar("Makers",{sub:MAKERS.length+" American sled companies",act:'<a class="act" href="#/map" aria-label="Sled Picker Map">🗺</a>'});tab("makers");
  setTimeout(()=>{const i=$("#mq");i.oninput=()=>{const q=i.value.toLowerCase();document.querySelectorAll(".mrow").forEach(r=>r.style.display=r.dataset.s.includes(q)?"":"none")}});
  const row=m=>`<a class="mrow" href="#/maker/${m.id}" data-s="${esc((disp(m)+" "+m.name+" "+m.area+" "+m.models+" "+(companyOf(m)?companyOf(m).name+" "+companyOf(m).brands.map(b=>b.name).join(" "):"")).toLowerCase())}"><span class="num">${numOf(m)}</span><span class="tx"><div class="n">${esc(disp(m))}</div><div class="d"><span class="dot ${m.book?"blk":"grn"}"></span>${esc(m.area||"Location unknown")}${m.years?" · "+esc(m.years):""}</div>${companyOf(m)?`<div class="d co">Brand of ${esc(companyOf(m).name)}</div>`:""}</span>${isFree(m)?'<span class="free-pill">Free</span>':(canViewCatalog()?'<span class="lk">›</span>':'<span class="lk">🔒</span>')}</a>`;
  const free=MAKERS.filter(isFree),rest=premiumSorted();
  return `<div class="search"><span>⌕</span><input id="mq" placeholder="Search ${MAKERS.length} makers, towns, models"></div>
  <p class="legend"><span class="dot blk"></span>Listed in Joan Palicia's books &nbsp; <span class="dot grn"></span>Jonathan Spangler's finds</p>
  <p class="legend" style="margin-top:8px;font-weight:600;color:var(--ink-soft)">${free.length} free makers · ${rest.length} premium</p>
  <h3 class="sec">Free makers (${free.length}) <span class="small muted" style="font-family:var(--sans)">limited gallery</span></h3><div class="list card">${free.map(row).join("")}</div>
  <h3 class="sec">${canViewCatalog()?"Premium profiles":"Premium · name & dates only"} (${rest.length}) ${canViewCatalog()?"":'<a href="#/upgrade">Unlock</a>'}</h3><div class="list card">${rest.map(row).join("")}</div>
  <h3 class="sec">Unknown / unconfirmed makers</h3><div class="list card"><a class="mrow" href="#/unknown"><span class="num">?</span><span class="tx"><div class="n">Sleds with an unknown or custom maker</div><div class="d">${allSleds().filter(s=>!+s.maker&&(s.shared||isOwn(s))).length} posts · not filed under any real maker</div></span>${canViewCatalog()?'<span class="lk">›</span>':'<span class="lk">🔒</span>'}</a></div><div style="height:16px"></div>`;
};
function lockBox(title,sub){return `<div class="locked"><div class="blur">Company history, founders, factory locations, model guide with dates, catalog numbers and identifying marks, and period advertisements from the trade press.</div><div class="ov">🔒<b>${title}</b><span>${sub}</span><a class="btn gold" href="#/upgrade">See Premium · $15/yr</a></div></div>`}
R.maker=id=>{const m=M(id);if(!m)return R.makers();const p=m.p,free=isFree(m),P=canViewCatalog(),ms=models(m);
  bar(disp(m),{back:true,sub:P?"Premium profile":(free?"Free · limited":"Premium maker · locked")});tab("makers");
  const facts=`<dl class="facts"><div><dt>Production area</dt><dd>${esc(m.area||"—")}</dd></div><div><dt>Years (matrix)</dt><dd>${esc(m.years||"—")}</dd></div><div><dt>Sled type</dt><dd>${esc(m.type||"—")}</dd></div><div><dt>Source</dt><dd>${m.book?"Palicia's books":"Spangler find"}</dd></div></dl>`;
  const mcard=(x,i)=>{const im=mImgs(x);return `<${im.length?`a href="#/mphotos/${m.id}/${i}"`:"div"} class="card tile">${im.length?`<div class="th" style="background-image:url('${im[0]}')">${im.length>1?`<span class="pcount">▣ ${im.length}</span>`:""}</div>`:`<div class="th nophoto">${x.sample?"[sample model]":"No photo yet"}</div>`}<div class="n">${esc(x.n)}${x.sample?' <span class="sample-tag">Placeholder</span>':""}</div><div class="d">${esc(x.d)}</div></${im.length?"a":"div"}>`};
  let body="";
  if(P){
    body=`${p&&p.img?`<figure class="fig"><img src="${p.img}" alt="${esc(p.alt||p.cap||"")}"><figcaption>${esc(p.cap)}</figcaption></figure>`:""}
    ${p?`<div class="mp-head" style="padding-top:6px"><div class="small" style="font-weight:600">${esc(p.head)}</div></div><div class="prose">${p.text.map(t=>`<p>${esc(t)}</p>`).join("")}</div>`:`<div class="prose"><p class="muted">[History coming soon] No written history for this maker yet.</p></div>`}
    <h3 class="sec">Models & brands (matrix)</h3><div class="prose"><p>${esc(m.models||"—")}</p></div>
    ${brandsOf(m).length>1?brandsOf(m).map(b=>{const bi=ms.map((x,i)=>[x,i]).filter(([x])=>x.brand===b.name);return `<h3 class="sec">${esc(b.name)} models (${bi.length})</h3>${bi.length?`<div class="grid2">${bi.map(([x,i])=>mcard(x,i)).join("")}</div>`:'<p class="small muted" style="padding:0 16px">No models catalogued yet.</p>'}`}).join(""):(ms.length?`<h3 class="sec">Model gallery (${ms.length})</h3><div class="grid2">${ms.map(mcard).join("")}</div>`:"")}
    ${p&&p.ad?`<h3 class="sec">Period advertisement</h3><figure class="fig"><img src="${p.ad}" alt="${esc(p.adalt||p.adcap||"")}"><figcaption>${esc(p.adcap)}</figcaption></figure>`:""}
    <p class="src">${p?"History condensed from the Rosebud Sled Museum company briefs (Jonathan Spangler, Nov 2026), which list full sources.":"Name, place and dates from Jonathan Spangler's sled manufacturer matrix."}${p&&p.src?` <a href="${esc(p.src)}" target="_blank" rel="noopener" style="text-decoration:underline">${esc(p.srccap||p.src)}</a>.`:""}</p>`;
  }else if(free){
    const n=window.FREE_GALLERY_COUNT||5, shown=ms.slice(0,n), more=ms.length-shown.length;
    body=`<h3 class="sec">Model gallery <span class="small muted" style="font-family:var(--sans)">${shown.length} of ${ms.length}</span></h3><div class="grid2">${shown.map(mcard).join("")}</div>
    ${lockBox(more>0?`${more} more models & photos`:"Complete model list","The complete model list, extra photos, full history and period ads are Premium.")}
    ${p?`<h3 class="sec">History</h3><div class="prose"><p>${esc(firstSentence(p.text[0]))}</p></div>`+lockBox("Full history is Premium","Founders, factories, dates and sources."):""}
    ${p&&p.ad?`<h3 class="sec">Period advertisement</h3>`+lockBox("Period ads are Premium","Trade-press and catalog ads."):""}`;
  }else{
    body=`<div class="prose"><p class="muted">Free members see the name, place and dates. Premium unlocks the history, model gallery and period ads.</p></div>${lockBox("Premium maker","History, model gallery and period advertisements.")}`;
  }
  return `<div class="mp-head"><p class="eyebrow">Maker #${numOf(m)} of ${MAKERS.length} ${free?'· <span class="free-pill">Free</span>':""}</p><h1>${esc(disp(m))}</h1>${disp(m)!==m.name?`<div class="small muted">Matrix entry: ${esc(m.name)}</div>`:""}</div>${facts}${brandBox(m)}${body}
  <h3 class="sec">Collectors' sleds by model</h3>${!canViewCatalog()?databaseGate():(()=>{const G={};allSleds().filter(s=>s.maker==m.id&&(s.shared||isOwn(s))).forEach(s=>{(G[modelKey(s)]=G[modelKey(s)]||[]).push(s)});const ks=Object.keys(G);
    return ks.length?ks.map(k=>{const g=G[k];return `<p class="grp-h"><b>${esc(disp(m))} ${esc(g[0].model)}</b> · ${g.length} collector${g.length==1?"":"s"}</p>${groupList(g)}`}).join(""):'<p class="small muted" style="padding:0 16px">No shared sleds yet.</p>'})()}<div style="height:20px"></div>`;
};
R.search=()=>{bar("Search",{back:true,sub:"Makers, models, collectors"});tab("database");
  setTimeout(()=>{const i=$("#q"),out=$("#res");const run=()=>{const q=i.value.trim().toLowerCase();
    if(!q){out.innerHTML='<p class="legend">Try “Flyer”, “Chicago”, “Speedster”, “Garton” or “Flexy Racer”.</p>';return}
    const mks=makerEntries().filter(e=>(e.label+" "+(e.brand?"":e.m.name+" "+e.m.models)+" "+e.m.area).toLowerCase().includes(q));
    const sl=canViewCatalog()?allSleds().filter(s=>s.shared||s.mine||s.userAdded).filter(s=>(mk(s)+" "+s.model+" "+(s.sledType||"")+" "+s.user+" "+s.years+" "+(s.locType!=="na"?(s.town||"")+" "+COUNTRIES[ccOf(s)].name+" "+(s.region||""):"")).toLowerCase().includes(q)):[];
    out.innerHTML=`<h3 class="sec">Makers (${mks.length})</h3><div class="list card">${mks.map(({m,label})=>`<a class="mrow" href="#/maker/${m.id}"><span class="num">${numOf(m)}</span><span class="tx"><div class="n">${esc(label)}</div><div class="d">${esc(m.area)} · ${esc(m.models||"")}</div></span>${isFree(m)?'<span class="free-pill">Free</span>':canViewCatalog()?"›":"🔒"}</a>`).join("")||'<div class="mrow">No makers</div>'}</div>
    ${canViewCatalog()?`<h3 class="sec">Collectors' sleds (${sl.length})</h3><div class="grid2">${sl.map(s=>`<a class="card tile" href="${tileHref(s)}">${tileTh(s)}<div class="n">${esc(mk(s))}</div><div class="d">${esc(s.model)}${typeOf(s)?" · "+esc(typeOf(s)):""} · ${esc(s.years)}</div><div class="d">@${esc(s.user)}${s.town&&s.locType!=="na"?" · 📍 "+esc(s.town):""}</div></a>`).join("")}</div>`:`<h3 class="sec">Collectors' sleds</h3>${databaseGate()}`}`};
    i.oninput=run;i.value=LS.get("lastq","Paris");run();i.addEventListener("change",()=>LS.set("lastq",i.value))});
  return `<div class="search"><span>⌕</span><input id="q" placeholder="Search makers, models, types (e.g. Flexy Racer), collectors, towns" autofocus></div><div id="res"></div>`;
};
R.idhelp=()=>{bar("What sled is this?",{back:true,sub:"Community ID help"});tab("home");
  if(!canViewCatalog())return databaseGate();
  return `<div class="pad"><a class="btn pine" href="#/identify">📷 Identify from a photo ${previewBadge}</a><a class="btn solid" style="margin-top:10px" href="#/add">Post a photo for community ID</a></div>
  <div class="feed">${window.ID_POSTS.map(q=>`<article class="card post"><div class="ph" style="background-image:url('${q.img}')"></div><div class="meta"><div class="who"><span class="av">${initials(q.user)}</span>@${esc(q.user)} <span class="sample-tag">Example data</span></div><div style="font-size:.88rem">${esc(q.q)}</div>
  ${q.answers.map(a=>`<div style="margin-top:8px;padding:8px 10px;background:var(--stone);border-radius:10px;font-size:.8rem">${esc(a)}</div>`).join("")}
  <div class="bar"><span>💬 ${q.answers.length} answers</span><span>✋ I know this one</span></div></div></article>`).join("")}</div>`;
};
R.timeline=()=>{bar("Coasting Through History",{back:true,sub:premium()?"Sledding in America":"Preview · Premium"});tab("home");
  if(!premium()){const T=window.TIMELINE||[];return `<p class="legend" style="margin-top:14px">A preview of the Rosebud Sled Museum timeline. The full timeline is part of Premium.</p>
  <ol class="tl">${T.slice(0,3).map(t=>`<li class="${t.il?"il":""}"><div class="y">${esc(t.y)}${t.il?"<em>Illinois</em>":""}</div><p>${esc(t.t)}</p></li>`).join("")}</ol>
  <div class="locked" style="margin:0 16px 20px"><div class="blur">${T.slice(3,6).map(t=>esc(t.y+" — "+t.t)).join(" ")}</div><div class="ov">🔒<b>${T.length-3} more moments</b><span>The full Coasting Through History timeline is Premium.</span><a class="btn gold" href="#/upgrade">${lapsed()?"Renew membership · $15/yr":"Join · $15/yr"}</a></div></div>`}
  return `<p class="legend" style="margin-top:14px">From the Rosebud Sled Museum timeline prepared for the Gail Borden Public Library display (Jan 2027). Green dots are Illinois stories.</p>
  <ol class="tl">${window.TIMELINE.map(t=>`<li class="${t.il?"il":""}"><div class="y">${esc(t.y)}${t.il?"<em>Illinois</em>":""}</div><p>${esc(t.t)}</p></li>`).join("")}</ol>`;
};
function magazine(){return window.MAGAZINE||{orderUrl:"https://rosebudsledmuseum.com/#magazine",cover:"images/vintage-runner-tuxedo-racer-cover-p1.jpg",issue:"Issue 1",edition:"The Tuxedo Racer Edition"}}
// Articles are loaded from the server (teasers for everyone; bodies only when
// access is free, or the reader is a paid member). Until that data is available
// the list is empty — we do not ship exclusive text in this public file.
function liveArticles(){const cloud=CLOUD&&CLOUD.articles&&CLOUD.articles();return Array.isArray(cloud)?cloud:[]}
function articleById(id){return liveArticles().find(x=>x.id===id)}
function articleSourceLabel(a){return a&&a.source==="vintage-runner"?"Vintage Runner Magazine":"Online only"}
function isComingSoon(a){if(!a)return false;if(a.coming_soon===true||a.comingSoon===true)return true;const d=a.data||{};return d.comingSoon===true||d.coming_soon===true}
function listedArticle(a){return !!(a&&a.published!==false&&(!a.example||isComingSoon(a)))}
function listedArticles(){return liveArticles().filter(listedArticle).slice().sort((a,b)=>{const ac=isComingSoon(a)?1:0,bc=isComingSoon(b)?1:0;if(ac!==bc)return ac-bc;return (a.sort_order||0)-(b.sort_order||0)})}
function canReadArticle(a){if(!a||isComingSoon(a))return false;if(a.access==="free")return !!a.hasBody;return premium()&&!!a.hasBody} // openAccess()/promo does not unlock exclusive articles

// Order link for everyone (all tiers): the magazine section on rosebudsledmuseum.com (same link the app already uses).
const orderMagBtn=(st)=>`<a class="btn gold" href="${esc(magazine().orderUrl)}" target="_blank" rel="noopener"${st?` style="${st}"`:""}>📖 Order Vintage Runner Magazine</a>`;
function magCta(){
  const M=magazine();
  return `<div class="art-cta"><div><b>Want the photographs and the layout?</b><p>These are no-frills text editions for reading in the app. The printed Vintage Runner keeps the photos, catalog plates and original design.</p><p class="small muted">${esc(M.orderPrices||"")}. ${esc(M.shipping||"")}</p></div><a class="btn pine" href="${esc(M.orderUrl)}" target="_blank" rel="noopener">Order the print edition</a></div>`;
}
function artBlocks(blocks){
  return (blocks||[]).map(b=>{
    if(b.type==="h") return `<h3 class="art-h">${esc(b.text)}</h3>`;
    if(b.type==="p") return `<p>${esc(b.text)}</p>`;
    if(b.type==="quote") return `<blockquote class="art-q"><p>${esc(b.text)}</p>${b.cite?`<cite>${esc(b.cite)}</cite>`:""}</blockquote>`;
    if(b.type==="caption") return `<p class="art-cap">${esc(b.text)}</p>`;
    if(b.type==="note") return `<p class="art-note">${esc(b.text)}</p>`;
    if(b.type==="catalog") return `<ol class="art-cat">${(b.items||[]).map(it=>`<li><b>${esc(it.name)}</b><span>${esc([it.maker,it.place,it.years].filter(Boolean).join(" · "))}</span></li>`).join("")}</ol>`;
    if(b.type==="results") return `<div class="art-res"><h4>${esc(b.title||"Results")}</h4>${(b.groups||[]).map(g=>`<div class="art-res-g"><div class="art-res-h">${esc(g.name)}</div><ol>${(g.places||[]).map(x=>`<li>${esc(x)}</li>`).join("")}</ol></div>`).join("")}</div>`;
    if(b.type==="timeline") return `<ol class="art-years">${(b.items||[]).map(it=>`<li><b>${esc(it.year)}</b><span>${esc(it.text)}</span></li>`).join("")}</ol>`;
    return "";
  }).join("");
}
R.articles=()=>R.magazine();
R.magazine=()=>{
  const M=magazine(), all=listedArticles();
  const free=all.filter(a=>a.access==="free");
  const exclusive=all.filter(a=>a.access!=="free");
  bar("Articles",{back:true,sub:"Free and exclusive articles"});tab("content");
  const tags=a=>{
    const bits=[];
    if(isComingSoon(a))bits.push("Coming soon");
    if(a.source==="vintage-runner")bits.push("Vintage Runner");
    else bits.push("Online only");
    return `<span class="art-tags">${bits.map(x=>`<span class="sample-tag">${esc(x)}</span>`).join("")}</span>`;
  };
  const go=(a,i)=>{
    const can=canReadArticle(a);
    const soon=isComingSoon(a);
    const by=a.byline?`<span class="small muted">By ${esc(a.byline)}</span>`:"";
    const inner=`<span class="art-n">${String(i+1).padStart(2,"0")}</span><span class="art-meta"><b>${esc(a.title)}</b><em>${esc(a.dek||"")}</em>${by}${tags(a)}</span><span class="${can?"art-go":"art-lock"}">${can?"›":"🔒"}</span>`;
    if(soon) return `<div class="art-row" style="cursor:default">${inner}</div>`;
    return `<a class="art-row" href="#/article/${encodeURIComponent(a.id)}">${inner}</a>`;
  };
  const join=(!premium()&&exclusive.length)?`<p style="margin:0 0 12px"><a class="btn gold" href="#/upgrade">Join to read · $15/yr</a></p>`:"";
  const section=(id,title,intro,arr,withJoin)=>`<h3 class="sec" id="${id}" style="margin:0 0 8px">${title}</h3><p class="legend" style="margin:0 0 10px">${intro}</p>${withJoin?join:""}${arr.length?`<div class="art-list">${arr.map((a,i)=>go(a,i)).join("")}</div>`:`<p class="legend" style="margin:0 0 18px">Coming soon.</p>`}`;
  return `<div class="art-issue">
  <div class="art-hero" id="magazine"><img src="${esc(M.cover)}" alt="Vintage Runner cover"><div><div class="eyebrow">${esc(M.issue||"Issue 1")} · ${esc(M.edition||"")}</div><b>Vintage Runner Magazine</b><p>Published annually around Thanksgiving and winter. These are no-frills text editions to read in the app. The printed magazine keeps the photographs and the layout.</p></div></div>
  <div style="margin:14px 0">${orderMagBtn()}</div>
  ${section("free-articles","Free articles","Anyone can read these, even without signing in.",free,false)}
  ${section("exclusives","Exclusive articles","For paid members. Everyone can see the title and teaser.",exclusive,true)}
  ${magCta()}</div>`;
};
R.exclusive=id=>R.article(id);
R.article=id=>{
  const M=magazine();
  const all=liveArticles();
  const a=articleById(id);
  if(!a){
    bar("Articles",{back:true,sub:"Not available yet"});tab("content");
    return `<div class="pad" style="padding-top:24px"><p class="legend">That article isn't available yet. It will show up here after Sled Finder finishes loading it.</p><p class="legend"><a href="#/articles">Back to articles</a></p></div>`;
  }
  const d=a.data||{};
  const kicker=d.kicker||(a.source==="vintage-runner"?(M.issue||"Vintage Runner"):"Online article");
  const dateline=d.dateline||"";
  const fullTitle=d.fullTitle||"";
  const can=canReadArticle(a);
  const live=listedArticles(); const sib=live.filter(x=>!isComingSoon(x)&&((x.access==="free")===(a.access==="free")));
  const i=sib.findIndex(x=>x.id===a.id), prev=sib[i-1], next=sib[i+1];
  bar(a.source==="vintage-runner"?"Vintage Runner":"Articles",{back:true,sub:articleSourceLabel(a)+(isComingSoon(a)?" · Coming soon":a.access==="free"?" · Free":" · Exclusive")});tab("content");
  let body="";
  if(isComingSoon(a)){
    body=`<div class="pad" style="padding:18px 0 8px;text-align:center"><p class="legend" style="margin:0 0 12px">This article is coming soon.</p>${a.access==="exclusive"&&!premium()?`<a class="btn gold" href="#/upgrade">Join to read · $15/yr</a>`:""}</div>`;
  }else if(can){
    if(d.blocks&&d.blocks.length)body=artBlocks(d.blocks);
    else if(a.body)body=`<p>${esc(a.body)}</p>`;
    else body=`<p class="art-note">This article isn't available yet.</p>`;
  }else if(a.access==="exclusive"){
    body=`<div class="pad" style="padding:18px 0 8px;text-align:center"><p class="legend" style="margin:0 0 12px">This exclusive article is for paid members. You can still read the title and teaser below. The print magazine is sold separately.</p><a class="btn gold" href="#/upgrade">Join to read · $15/yr</a></div>`;
  }else{
    body=`<p class="art-note">This article isn't available yet.</p>`;
  }
  return `<article class="art-read">
    ${a.example&&!isComingSoon(a)?'<div class="mock-banner">Example placeholder · not a finished article</div>':""}
    <p class="eyebrow">${esc(kicker)}${dateline?" · "+esc(dateline):""}${a.access==="free"?" · Free":""}</p>
    <h1>${esc(a.title)}</h1>
    ${fullTitle&&fullTitle!==a.title?`<p class="art-full">${esc(fullTitle)}</p>`:""}
    <p class="art-dek">${esc(a.dek||"")}</p>
    ${a.byline?`<p class="art-by">By ${esc(a.byline)}</p>`:""}
    <div class="art-body">${body}</div>
    ${can&&a.source==="vintage-runner"?`<nav class="art-next">${prev?`<a href="#/article/${encodeURIComponent(prev.id)}">‹ ${esc(prev.title)}</a>`:"<span></span>"}${next?`<a href="#/article/${encodeURIComponent(next.id)}">${esc(next.title)} ›</a>`:"<span></span>"}</nav>${magCta()}`:""}
    <p class="legend"><a href="#/articles">Back to articles</a></p>
  </article>`;
};
function paywall(reason){return R.upgrade(reason)}
R.upgrade=(reason)=>{if(CLOUD)return liveUpgrade(reason);bar(window.APP_NAME+" Premium",{back:true,sub:"Mock paywall"});tab("");
  if(premium()){return `<div class="mock-banner">MOCKUP · no real payment was taken</div><div class="pad" style="text-align:center"><p style="font-family:var(--serif);font-size:1.6rem;margin:20px 0 6px">${isAdmin()?"Admin preview (Sled Finder)":"You're previewing Premium"}</p><p class="small muted">All ${MAKERS.length} makers, model lists, ads, the timeline, the articles and selling are unlocked in this demo.</p><div style="display:flex;flex-direction:column;gap:10px;margin-top:18px"><a class="btn pine" href="#/makers">Browse all ${MAKERS.length} makers</a><a class="btn" href="#/articles">Read the articles</a><a class="btn" href="#/timeline">Open the timeline</a><button class="btn" id="cancelP">End preview (back to Free)</button></div></div>`}
  setTimeout(()=>{$("#buy").onclick=()=>{const was=lapsed();setRole("premium");toast(was?"Mockup: membership renewed, your posts are back":"Mockup: Premium unlocked, no payment taken");location.hash=was?"#/collection":"#/makers"}});
  const r=(t,f,p)=>`<div class="r"><span>${t}</span><span class="${f?"yes":"no"}">${f===true?"✓":f||"—"}</span><span class="yes">✓</span></div>`;
  return `<div class="mock-banner">MOCKUP · no real payment · nothing is charged</div>
  <div class="pw-hero"><p class="eyebrow" style="color:#e7b7a5">${esc(window.APP_NAME)} Premium</p><h1>${lapsed()?"Welcome back. Renew to bring your posts back.":"Post, see and sell sleds. All ${MAKERS.length} makers."}</h1><p>${esc(typeof reason==="string"?reason:(lapsed()?lapsedText(allSleds().filter(isOwn).length):"Your research library and community for antique sleds."))}</p></div>
  <div class="compare"><div class="r h"><span>What you get</span><span>Free</span><span>Premium</span></div>
  ${r("Search makers & models",true)}${r("Browse Sleds for Sale",true)}${r("Maker profiles",`${Object.keys(FREE).length} free, limited`)}${r("Curated model galleries","Limited")}${r("Post & catalog your sleds",false)}${r("Sled Maker and Model Database (view, add, search &amp; map)",false)}${r("“What sled is this?” ID help",false)}${r("All ${MAKERS.length} company histories",false)}${r("Complete model lists & extra photos",false)}${r("Period advertisements",false)}${r("Sell your sleds",true)}${r("Edit & delete your own submissions",false)}${r("Coasting Through History timeline",false)}${r("Free articles",true)}${r("Exclusive articles","Titles &amp; teasers")}${r("Community photo posts &amp; comments",false)}${r("Museum admission ticket",false)}${r("Printable insurance list",false)}</div>
  <div class="price"><div><div class="small muted">Yearly · renews automatically</div><b>$15.00 / year</b></div><span class="badge-prem">Best value</span></div>
  <div class="pad"><button class="btn gold" id="buy">${lapsed()?"Renew membership (mock)":"Start Premium (mock)"}</button><a class="btn" style="margin-top:10px;border:0" href="#/home">Not now</a></div>
  <p class="fine">In the real app, payment would go through the App Store. The subscription renews each year unless cancelled at least 24 hours before renewal in your phone's Settings. This mockup does not charge anything. If a membership lapses, your posts stay in Sled Finder and come back when you renew. See the <a href="#/terms">Terms &amp; Community Guidelines (draft)</a>.</p>`;
};
R.profile=()=>{bar("Profile",{sub:ROLES[role()]});tab("profile");
  setTimeout(()=>{document.querySelectorAll("input[name=role]").forEach(r=>r.onchange=()=>{setRole(r.value);toast("Demo role: "+ROLES[r.value]);route()});bindDriveSync()});
  const mine=allSleds().filter(s=>s.mine||s.userAdded);
  const signedIn=!!(CLOUD&&CLOUD.user);
  return `<div class="prof"><span class="av big">${esc(initials(me())||"SF")}</span><div><h1>@${esc(me())}</h1><div class="small muted">${CLOUD?(signedIn?esc(CLOUD.email())+" · "+mine.length+" sleds":"Not signed in · "+mine.length+" sleds on this phone"):"Example profile · "+mine.length+" sleds · joined 2026"}</div></div></div>
  ${CLOUD?`<div class="menu"><a href="#/account">${signedIn?"Account, membership &amp; sync":"Sign in or create an account"} <span class="small muted">${signedIn?(CLOUD.pending()?CLOUD.pending()+" waiting to upload ›":"Synced ›"):"›"}</span></a></div>`:""}
  <div class="menu"><a href="#/notifications">Notifications ${unreadNotificationCount()?`<span class="small muted">${unreadNotificationCount()} new ›</span>`:"<span>›</span>"}</a><a href="#/collection">My collection <span>›</span></a><a href="#/photos">Community photos ${premium()?"":"🔒"}<span>›</span></a><a href="#/ticket">Museum ticket ${premium()?"":"🔒"}<span>›</span></a><a href="#/idhelp">My ID requests <span>›</span></a><a href="#/upgrade">Subscription <span class="small muted">${ROLES[role()]} ›</span></a><a href="${esc(magazine().orderUrl)}" target="_blank" rel="noopener">📖 Order Vintage Runner Magazine <span>↗</span></a><a href="#/blocked">🚫 Blocked users ${blockList().length?`<span class="small muted">${blockList().length} ›</span>`:"<span>›</span>"}</a>${CLOUD&&CLOUD.realRole()==="admin"?'<a href="#/reports">⚑ Reports (admin) <span>›</span></a>':""}<a href="#/suggest">💬 Send a suggestion to the developer <span>›</span></a></div>
  ${driveSyncHTML()}
  ${canViewAs()?`<h3 class="sec">${CLOUD?"Preview as (admin, this screen only)":"Demo role switcher"}</h3><div class="menu roles">${Object.keys(ROLES).map(k=>`<label><span>${ROLES[k]}</span><input type="radio" name="role" value="${k}" ${role()===k?"checked":""}></label>`).join("")}</div>`:""}
  <div class="menu"><a href="#/database">Sled Maker and Model Database ${canViewCatalog()?"":"🔒"}<span>›</span></a><a href="#/identify"><span>Identify a sled from a photo ${previewBadge}${canViewCatalog()?"":" 🔒"}</span><span>›</span></a><a href="#/map">Sled Picker Map ${canViewCatalog()?"":"🔒"}<span>›</span></a><a href="#/timeline">Coasting Through History ${premium()?"":"🔒"}<span>›</span></a><a href="#/articles">Articles <span>›</span></a><a href="#/events">Upcoming Events <span>›</span></a><a href="#/makers">Sled makers directory <span>›</span></a></div>
  <h3 class="sec">About</h3>
  ${outLinkMenu()}
  <div class="menu"><a href="#/privacy">Privacy: private sleds are visible only to you <span>›</span></a><a href="#/terms">Terms &amp; Community Guidelines (draft) <span>›</span></a></div>
  <p class="legend" style="padding-bottom:24px">${CLOUD?"Sled Finder "+APP_VER+". Your sleds are kept on this phone and, when you're signed in, in your Sled Finder account.":"Clickable mockup for review. No accounts, servers or payments."}</p>`;
};
R.sale=(arg)=>{const parts=String(arg||"").split(",").filter(Boolean);const fcc=COUNTRIES[parts[0]]?parts[0]:"";const typ=SLED_TYPES.includes(parts[0])?parts[0]:(SLED_TYPES.includes(parts[1])?parts[1]:"");
  bar("Sleds for Sale",{sub:canSell()?"Collector marketplace":"Sign in to browse",act:`<a class="act" href="${canSell()?"#/sell":"#/account"}" aria-label="Sell">${canSell()?"＋":"🔒"}</a>`});tab("sale");
  if(!canSell())return `<div class="sale-tease" aria-hidden="true">${[0,1,2].map(()=>'<div class="lgt"></div>').join("")}</div>${signInGate("Sign in to see Sleds for Sale","Create a free account or sign in to browse listings and post a sled for sale. Locations are shown by town only.")}`
  const all=allListings(),L=all.filter(l=>!fcc||ccOf(l)===fcc).filter(l=>!typ||typeOf(l)===typ),hid=0;
  const href=(c,t)=>"#/sale"+((c||t)?"/"+[c,t].filter(Boolean).map(encodeURIComponent).join(","):"");
  const ccChips=`<div class="chips"><a class="chip ${fcc?"":"on"}" href="${href("",typ)}">All countries</a>${Object.keys(COUNTRIES).map(k=>`<a class="chip ${fcc===k?"on":""}" href="${href(k,typ)}">${COUNTRIES[k].flag} ${COUNTRIES[k].short}</a>`).join("")}</div>`;
  return `<div class="pad" style="padding-bottom:4px"><a class="btn solid" href="#/sell">＋ Post a sled for sale</a></div>
  <p class="legend">Paid members can browse listings and post their own. Locations are shown by town only.</p>
  ${ccChips}${typeChipBar(typ,t=>href(fcc,t))}<div class="feed" style="margin-top:12px">${L.map(l=>`<a class="card post" href="#/listing/${l.id}" style="text-decoration:none"><div class="ph" style="background-image:url('${l.img}')"></div><div class="meta"><div class="who"><span class="av">${initials(l.user)}</span>@${esc(l.user)} ${l.mine?'<span class="sample-tag" style="background:#e5efe9;color:var(--pine);border-color:#bcd3c5">Your listing</span>':'<span class="sample-tag">Example data</span>'}</div><div class="t">${l.price?esc(l.price)+" · ":""}${esc(l.title)}</div><div class="m">${esc(mk(l))}${l.model?" · "+esc(l.model):""}${typeOf(l)?" · "+esc(typeOf(l)):""} · Est. ${esc(l.years)}${l.condition?" · "+esc(l.condition):""}</div><div class="m">📍 ${esc(townC(l))} · 📦 Ships: ${esc(l.ship)}</div><div class="m">✉ ${esc(l.email)}</div>${l.desc?`<p class="snip">${esc(l.desc)}</p>`:""}${editedNote(l)}</div></a>`).join("")||'<p class="legend">No listings in this filter.</p>'}</div>`;
};
R.listing=id=>{const l=allListings().find(x=>x.id==id);if(!l)return R.sale();
  if(!canSell()){bar("For Sale",{back:true});tab("sale");return signInGate("Sign in to see this listing","Create a free account or sign in to view sale listings and contact the seller.")}
  bar("For Sale",{back:true,sub:l.price||"Price not listed"});tab("sale");
  return `${gallery(l.imgs,false)}
  <div class="title-block"><h1>${esc(l.title)}</h1><div style="font-family:var(--serif);font-size:1.6rem;font-weight:700;color:var(--red);margin-top:4px">${l.price?esc(l.price):'<span class="muted" style="font-size:1rem">Price not listed · contact seller</span>'}</div><div class="small muted">@${esc(l.user)} ${l.mine?"· Your listing":'<span class="sample-tag">Example data</span>'}</div>${editedNote(l)}${modBar("listing",l)}</div>
  <dl class="dl"><div><dt>Maker</dt><dd>${+l.maker&&M(l.maker)?`<a href="#/maker/${l.maker}">${esc(mk(l))}</a>`:(l.makerText?esc(l.makerText)+' <span class="unconf">unconfirmed</span>':"Unknown maker")}</dd></div><div><dt>Model</dt><dd>${esc(l.model||"—")}</dd></div>${typeLine(l)}<div><dt>Est. years made</dt><dd>${esc(l.years)}</dd></div><div><dt>Condition</dt><dd>${esc(l.condition)}</dd></div><div><dt>Location</dt><dd>${esc(townC(l))}</dd></div><div><dt>Can ship?</dt><dd>${esc(l.ship)}</dd></div><div><dt>Contact</dt><dd><a href="mailto:${esc(l.email)}">${esc(l.email)}</a></dd></div></dl>${l.desc?`<div class="prose" style="padding-top:12px"><p>${esc(l.desc)}</p></div>`:""}
  <div class="pad"><a class="btn solid" href="mailto:${esc(l.email)}?subject=${encodeURIComponent("Your sled listing: "+l.title)}">✉ Email seller</a><div style="margin-top:10px">${editBar(l,"#/editlisting/"+l.id,"listing")}</div><p class="legend" style="margin:10px 0 0">Opens your email app. Sample listings use example.com addresses, which don't reach anyone. No sale happens in the app.</p></div>`;
};
R.editlisting=id=>R.sell(id);
R.sell=(editId)=>{const E=editId?allListings().find(x=>x.id==editId):null;
  if(!canSell()){bar(editId?"Edit Listing":"Post a Sled for Sale",{back:true,sub:"Sign in to post"});tab("sale");return signInGate("Sign in to post a listing","Create a free account or sign in to post or edit a sled for sale.");}
  if(editId&&!canEditListing(E))return R.sale();
  const adminEdit=E&&isAdmin()&&!E.mine;
  bar(E?(adminEdit?"Admin edit · listing":"Edit Listing"):"Post a Sled for Sale",{back:true,sub:adminEdit?"@"+E.user+" · as Sled Finder":(CLOUD?(CLOUD.user?"Posted to Sled Finder":"Sign in to post"):"Saved in this browser only")});tab("sale");
  const pics=["sale-flexible-flyer-eagle-deck.jpg","sale-hand-painted-sled.jpg","collection-red-swirl-deck-photos-p28.jpg","collection-pictorial-deck-photos-p31.jpg"];
  setTimeout(()=>{const getPics=picker("sellpk",E?normPics(E).imgs:[],pics.map(p=>"images/"+p));bindMaker("sellmk",E);$("#sellunk").onclick=()=>{$("#sellf").years.value="Unknown"};if(E){const F=$("#sellf");F.title.value=E.title;F.model.value=E.model||"";F.years.value=E.years&&E.years!=="Unknown"?E.years:"";F.condition.value=E.condition||"Good";F.price.value=(E.price||"").replace(/^\$/,"");F.town.value=E.town;F.ship.value=E.ship;F.email.value=E.email;F.desc.value=E.desc||"";$("#scount").textContent=F.desc.value.length+" / 500"}const ta=$("#sdesc"),sc=$("#scount");ta.oninput=()=>{sc.textContent=ta.value.length+" / 500"};
    $("#sellf").onsubmit=async e=>{e.preventDefault();try{const f=new FormData(e.target);const P0=getPics();if(!P0.length){toast("Please add at least one photo");return}const P=await storePics(P0);
      const l=Object.assign({},E||{id:"ul"+Date.now(),user:"you",mine:true},makerVals(f),{years:String(f.get("years")||"").trim()||"Unknown",sledType:SLED_TYPES.includes(f.get("sledType"))?f.get("sledType"):"",title:f.get("title"),ship:f.get("ship"),email:f.get("email"),model:f.get("model"),condition:f.get("condition"),price:f.get("price")?"$"+String(f.get("price")).replace(/^\$/,""):"",country:COUNTRIES[f.get("country")]?f.get("country"):"US",town:String(f.get("town")||"").trim(),imgs:P,img:P[0],desc:String(f.get("desc")||"").slice(0,500)});if(adminEdit)l.editedBy="Sled Finder";
      if(E){await lsSave(()=>saveListing(l));toast("Listing updated")}else{await lsSave(()=>addListing(l));toast(CLOUD?"Listing posted":"Listing posted (mockup)")}location.hash="#/listing/"+l.id}catch(err){saveErr(err)}}});
  return `<form class="form" id="sellf">${pickerHTML("sellpk",true)}
  <label>Sled name *<input name="title" required placeholder="e.g. Flexible Flyer No. 3C, original paint"></label>
  ${makerFields("sellmk",E)}
  <label>Model<input name="model" placeholder="Model name if known"></label>
  <label>Sled type${typeSel("sledType",E&&E.sledType||"")}</label>
  <label>Estimated years of manufacture<span class="inl"><input name="years" placeholder="e.g. c. 1925–1935"><button type="button" class="btn sm" id="sellunk">Unknown</button></span></label>
  <div class="row2"><label>Condition<select name="condition"><option>Excellent</option><option selected>Good</option><option>Fair</option><option>Poor</option><option>Restored</option></select></label><label>Price (optional)<input name="price" inputmode="decimal" placeholder="150"></label></div>
  <label>Country${ccSelect("country",E?ccOf(E):"US")}</label>
  <label>Location (town and state / province / county) *<input name="town" required placeholder="e.g. Schaumburg, IL · Kendal, Cumbria"><small style="text-transform:none;letter-spacing:0;font-weight:400;color:var(--muted)">Town only. Please don't post a street address.</small></label>
  <label>Can ship? *<select name="ship" required><option value="">Choose…</option><option>Yes</option><option>No</option></select></label>
  <label>Contact email *<input name="email" type="email" required placeholder="you@example.com"><small style="text-transform:none;letter-spacing:0;font-weight:400;color:var(--muted)">Shown on your listing so buyers can email you.</small></label>
  <label>Description (optional)<textarea name="desc" id="sdesc" maxlength="500" placeholder="Markings, size, repairs, pickup or shipping…"></textarea><small id="scount" style="text-transform:none;letter-spacing:0;font-weight:400;color:var(--muted);text-align:right">0 / 500</small></label>
  ${adminEdit?'<p class="legend" style="margin:0;padding:0">Saving marks this ad “Edited by Sled Finder”.</p>':ackHTML()}
  <button class="btn solid" type="submit">${E?"Save changes":"Post listing"}</button></form>`;
};

const MAP_MAKERS=window.MAP_MAKERS||[];
const mapByKey=k=>MAP_MAKERS.find(m=>m.key===k);
const mapLabel=m=>m?(m.short||m.label):"";
function mapKeyForSled(s){
  if(!s||!+s.maker)return null;
  if(+s.maker===2){
    if(s.brand==="Yankee Clipper")return "yclipper";
    if(s.brand==="Fire Fly")return "firefly";
    const md=String(s.model||"").toLowerCase();
    if(/yankee/.test(md))return "yclipper";
    if(/fire\s*fly|firefly/.test(md))return "firefly";
    return null;
  }
  const e=MAP_MAKERS.find(x=>x.id==s.maker&&!x.brand);
  return e?e.key:null;
}
function idChoiceFromKey(key, customText){
  if(key==="unknown")return {maker:0,brand:"",makerText:"",model:""};
  if(key==="custom")return {maker:0,makerText:customText||"",model:""};
  const m=mapByKey(key);
  if(m)return {maker:m.id,brand:m.brand||"",makerText:"",model:""};
  // Values from the full maker list (same as the Add a Sled maker dropdown).
  if(SPLIT_BRANDS[key])return {maker:2,brand:SPLIT_BRANDS[key].brand,makerText:"",model:""};
  if(/^\d+$/.test(String(key))&&M(+key))return {maker:+key,brand:"",makerText:"",model:""};
  return {maker:0,makerText:"",model:""};
}
// Identify-a-sled "pick a different maker" list: every maker in the app (Fire Fly and Yankee Clipper listed separately,
// as in the Add a Sled form), A to Z ignoring a leading "The" or quote marks.
const idSortKey=l=>String(l).replace(/^[\s"'“”‘’«]+/,"").replace(/^the\s+/i,"").toLowerCase();
const idMakerOpts=()=>makerEntries().slice().sort((a,b)=>idSortKey(a.label).localeCompare(idSortKey(b.label))).map(e=>`<option value="${e.value}">${esc(e.label)}</option>`).join("");
const ID_DEMO={
  high:{band:"likely",title:"Likely Flexible Flyer",note:"These are sample scores for the mockup. A real model is not running.",
    rows:[{key:"fflyer",pct:72},{key:"firefly",pct:14},{key:"paris",pct:6},{key:"snw",pct:4},{key:"garton",pct:2}]},
  low:{band:"low",title:"Low confidence — no clear match",note:"When scores are low, choose Unknown maker or type a Custom guess rather than accepting a weak suggestion.",
    rows:[{key:"acme",pct:22},{key:"pratt",pct:18},{key:"kal",pct:11},{key:"garton",pct:9},{key:"paris",pct:8}]}
};

// ===== Photo ID training set (17 Dec 2026) =====
// Labeled photos from "Identify a sled" are compressed on the phone (max 1200 px, JPEG ~0.82; done when the photo
// is picked), uploaded to the "photos" bucket at <user-id>/training/<random>.jpg and recorded in public.training_samples
// (docs/migrations/2026-12-17-training-samples.sql). Photos that cannot be uploaded yet (signed out, offline, or the
// table not set up yet) wait in a queue on this phone and are uploaded on the next visit once signed in.
let idCarryPhoto=null;   // photo picked on Identify, carried into Add a Sled (this session only)
const TR_ANGLES=["","Top-down","Side profile","Runners","Decal / stamp","Underside hardware","Steering bar","Bumper / front end","Other"];
const trQueue=()=>{const q=LS.get("trainQueue",[]);return Array.isArray(q)?q:[]};
const trSignedIn=()=>!!(CLOUD&&CLOUD.user&&CLOUD.client);
const trMissingTable=e=>/PGRST205|42P01|training_samples/i.test(String((e&&(e.code||""))+" "+(e&&e.message||e)));
function trLabel(sel){
  if(sel.makerText)return String(sel.makerText).trim()+" (Custom)";
  if(sel.brand)return sel.brand;
  if(+sel.maker&&M(+sel.maker))return disp(M(+sel.maker));
  return "Unknown maker";
}
async function trSha(s){try{const b=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s));return [...new Uint8Array(b)].slice(0,16).map(x=>x.toString(16).padStart(2,"0")).join("")}catch(e){return "t"+Date.now().toString(36)+Math.random().toString(36).slice(2,8)}}
async function trCounts(){
  if(!trSignedIn())return null;
  try{
    const all=await CLOUD.client.from("training_samples").select("id",{count:"exact",head:true});
    if(all.error)throw all.error;
    return {total:all.count||0};
  }catch(e){return {error:e}}
}
async function trMakerCount(sel){
  if(!trSignedIn())return null;
  try{
    let q=CLOUD.client.from("training_samples").select("id",{count:"exact",head:true});
    q=+sel.maker?q.eq("maker_id",+sel.maker).eq("brand",sel.brand||""):q.is("maker_id",null).eq("maker_name",trLabel(sel));
    const r=await q;return r.error?null:r.count;
  }catch(e){return null}
}
async function trUpload(item){
  const blob=await (await fetch(item.photo)).blob();
  const path=CLOUD.user.id+"/training/"+item.key+".jpg";
  const up=await CLOUD.client.storage.from("photos").upload(path,blob,{upsert:true,contentType:"image/jpeg",cacheControl:"31536000"});
  if(up.error)throw up.error;
  const url=CLOUD.client.storage.from("photos").getPublicUrl(path).data.publicUrl;
  const row={user_id:CLOUD.user.id,maker_id:+item.sel.maker||null,maker_name:trLabel(item.sel),brand:item.sel.brand||"",model:item.sel.model||"",years:item.years||"",photo_url:url,storage_path:path,angle_note:item.angle||"",source:item.source||"identify"};
  const ins=await CLOUD.client.from("training_samples").insert(row);
  if(ins.error&&!/duplicate key|23505/i.test(String(ins.error.code||"")+" "+String(ins.error.message||"")))throw ins.error;   // same photo + label already saved = saved
  return {ok:true};
}
async function trFlushQueue(){
  if(!trSignedIn())return 0;
  const q=trQueue();if(!q.length)return 0;
  const left=[];let sent=0;
  for(const it of q){
    const photo=phURL(it.photo)||it.photo;
    if(!photo||!/^data:image\//.test(photo)){continue}
    if(it.user&&it.user!==CLOUD.user.id){left.push(it);continue}
    try{await trUpload(Object.assign({},it,{photo}));sent++}catch(e){left.push(it)}
  }
  try{LS.set("trainQueue",left)}catch(e){}
  return sent;
}
// status: "saved" | "queued" | "signin" | "notable" | "error" | "demo"
async function trSave(photo,sel,opts){
  opts=opts||{};
  const key=(await trSha(photo))+"-"+((+sel.maker)||0)+"-"+(sel.brand||sel.makerText||"").replace(/[^a-z0-9]+/gi,"_").slice(0,30);
  const item={key,photo,sel:{maker:+sel.maker||0,brand:sel.brand||"",makerText:sel.makerText||"",model:sel.model||""},years:opts.years||"",angle:opts.angle||"",source:opts.source||"identify",at:Date.now(),user:trSignedIn()?CLOUD.user.id:null};
  const queueIt=async()=>{const q=trQueue();if(q.some(x=>x.key===key&&(!x.user||!item.user||x.user===item.user)))return;const [ref]=await storePics([photo]);q.push(Object.assign({},item,{photo:ref}));LS.set("trainQueue",q)};
  if(!CLOUD)return {status:"demo"};
  if(!trSignedIn()){try{await queueIt()}catch(e){}return {status:"signin"}}
  try{await trUpload(item);return {status:"saved"}}
  catch(e){
    try{await queueIt()}catch(x){}
    if(trMissingTable(e))return {status:"notable"};
    if(typeof navigator!=="undefined"&&navigator.onLine===false)return {status:"queued"};
    return {status:"error",error:String(e&&e.message||e)};
  }
}

R.identify=()=>{
  bar("Identify a sled",{back:true,sub:"Preview"});tab("home");
  const tryNote=canViewCatalog()?"":`<div class="id-try"><b>Try the preview.</b> Use the sample photo to see how Photo ID will work. Results are sample matches, not a real identification.</div>`;
  setTimeout(()=>{
    const preview=$("#idpreview"), file=$("#idfile"), go=$("#idgo"), results=$("#idresults"), hint=$("#idhint");
    const train=$("#idtrain"), tstat=$("#idtrstatus"), tcount=$("#idtrcount");
    let curPhoto=null, curSample=false, savedThisPhoto=false;
    const showCount=async()=>{
      if(!tcount)return;
      const qn=trQueue().length;
      const qtxt=qn?` · ${qn} waiting on this phone to upload`:"";
      if(!CLOUD){tcount.textContent="Training set: available in the live app."+qtxt;return}
      if(!trSignedIn()){tcount.innerHTML=`Training set: <a href="#/account">sign in</a> to save training photos to the cloud.`+qtxt;return}
      const c=await trCounts();
      if(!c||c.error){tcount.textContent=(c&&trMissingTable(c.error)?"Training set: the cloud training table is not set up yet.":"Training set: count unavailable right now.")+qtxt;return}
      tcount.textContent=`Training photos saved: ${c.total}`+qtxt;
    };
    const setStatus=(html,kind)=>{if(!tstat)return;tstat.innerHTML=html;tstat.className="id-tr-status"+(kind?" "+kind:"");tstat.classList.remove("hide")};
    const showPreview=(src,sample)=>{
      curPhoto=src;curSample=!!sample;savedThisPhoto=false;
      preview.style.backgroundImage=`url('${src}')`;preview.classList.add("has");preview.dataset.src=src;go.disabled=false;
      hint.textContent="You can retake or choose a different photo, then run the preview identification or save it for training.";
      if(train){train.classList.toggle("hide",curSample);const nx=$("#idtrnext");if(nx)nx.classList.add("hide")}
      if(tstat)tstat.classList.add("hide");
      results.classList.add("hide");results.innerHTML="";
    };
    file.onchange=async ev=>{const f=ev.target.files&&ev.target.files[0];if(!f)return;let src;try{src=await resizeFile(f,1200,.82)}catch(e){src=await new Promise(res=>{const r=new FileReader();r.onload=()=>res(r.result);r.readAsDataURL(f)})}showPreview(src,false);file.value=""};
    $("#idsample").onclick=()=>showPreview("images/flexible-flyer-3c-p60.jpg",true);
    const angleNow=()=>{const a=$("#idtrangle");return a?a.value:""};
    const yearsNow=()=>String(($("#idyears")||{}).value||"").trim();
    // Saves the current photo with a confirmed maker label and reports the result on screen.
    const saveTraining=async(sel,source,btn)=>{
      if(!curPhoto){toast("Add a photo first");return null}
      if(curSample){setStatus("The sample photo is not saved for training. Upload a photo of a real sled.","warn");return null}
      const lbl=btn?btn.textContent:"";if(btn){btn.disabled=true;btn.textContent="Saving…"}
      let res;
      try{res=await trSave(curPhoto,sel,{years:yearsNow(),angle:angleNow(),source})}catch(e){res={status:"error",error:String(e&&e.message||e)}}
      if(btn){btn.disabled=false;btn.textContent=lbl}
      const name=esc(trLabel(sel));
      if(res.status==="saved"){
        savedThisPhoto=true;
        const mc=await trMakerCount(sel), c=await trCounts();
        setStatus(`<b>Saved to training set: ${name}</b>${mc!=null?` (${mc} training photo${mc===1?"":"s"} for ${name}${c&&!c.error?`; ${c.total} in total`:""})`:(c&&!c.error?` (${c.total} training photo${c.total===1?"":"s"} saved)`:"")}`,"ok");
        const nx=$("#idtrnext");if(nx)nx.classList.remove("hide");
      }else if(res.status==="signin"){
        setStatus(`<b>Not saved to the cloud yet.</b> This photo (${name}) is kept on this phone. <a href="#/account">Sign in</a> so your training photos save to the cloud; it will upload the next time you open this screen signed in.`,"warn");
      }else if(res.status==="notable"){
        setStatus(`<b>Not saved to the cloud yet.</b> This photo (${name}) is kept on this phone because the training table is not set up in the cloud yet. It will upload automatically once it is.`,"warn");
      }else if(res.status==="queued"){
        setStatus(`<b>Saved on this phone for now.</b> This photo (${name}) will upload to the training set when you are back online.`,"warn");
      }else if(res.status==="demo"){
        setStatus("Training photos are saved in the live app only.","warn");
      }else{
        setStatus(`<b>Couldn't save to the training set.</b> ${esc(res.error||"")} The photo is kept on this phone and will be retried.`,"warn");
      }
      showCount();
      return res;
    };
    const nextPhoto=()=>{
      curPhoto=null;curSample=false;savedThisPhoto=false;idCarryPhoto=null;
      preview.style.backgroundImage="";preview.classList.remove("has");delete preview.dataset.src;go.disabled=true;
      results.classList.add("hide");results.innerHTML="";
      if(train)train.classList.add("hide");
      const nx=$("#idtrnext");if(nx)nx.classList.add("hide");
      hint.textContent="Upload the next sled photo.";
      try{file.click()}catch(e){}
      window.scrollTo(0,0);
    };
    const trnext=$("#idtrnext");if(trnext)trnext.onclick=nextPhoto;
    const trmk=$("#idtrmk"),trcw=$("#idtrcw");if(trmk)trmk.onchange=()=>trcw.classList.toggle("hide",trmk.value!=="custom");
    const trsave=$("#idtrsave");if(trsave)trsave.onclick=()=>{
      if(!trmk.value){toast("Choose the maker for this photo");return}
      const custom=String(($("#idtrcustom")||{}).value||"").trim();
      if(trmk.value==="custom"&&!custom){toast("Type the custom maker name");return}
      saveTraining(idChoiceFromKey(trmk.value,custom),"identify-save",trsave);
    };
    const renderResults=(mode,busy)=>{
      if(busy){results.innerHTML=`<div class="id-busy"><span class="spin"></span> Identifying…</div>`;results.classList.remove("hide");return}
      const demo=ID_DEMO[mode]||ID_DEMO.high, low=demo.band==="low";
      const rows=demo.rows.map((r,i)=>{const m=mapByKey(r.key);return `<label class="id-row"><input type="radio" name="idpick" value="${r.key}" ${!low&&i===0?"checked":""}><span class="id-sw" style="background:${m?m.color:"#888"}"></span><span class="id-name">${esc(m?m.label:r.key)} <span class="sample-tag">Sample result</span></span><span class="id-pct">${r.pct}%</span><span class="id-bar"><i style="width:${r.pct}%;background:${m?m.color:"#888"}"></i></span></label>`}).join("");
      results.classList.remove("hide");
      results.innerHTML=`<div class="id-note">${esc(ID_PREVIEW_NOTE)}</div>
        <div class="id-head"><b>${esc(demo.title)}</b><p>${esc(demo.note)}</p></div>
        <div class="id-list">${rows}</div>
        ${low?`<div class="id-low"><p>You can file this as <b>Unknown maker</b> or type a <b>Custom</b> guess (for example, “Likely Pratt or Kalamazoo”).</p>
          <div class="row2" style="margin-top:8px"><button type="button" class="btn sm" id="idunk">Unknown maker</button><button type="button" class="btn sm" id="idcustbtn">Custom…</button></div>
          <label class="hide" id="idcustwrap" style="margin-top:8px">Custom maker<input id="idcustom" placeholder="e.g. Likely Pratt or Kalamazoo"></label></div>`:""}
        <div class="id-fields form">
          <label>Estimated years of manufacture<input id="idyears" placeholder="e.g. c. 1925–1935"><small class="hint">The demo does not guess years. Leave blank if you are not sure.</small></label>
          <label>Origin ZIP<input id="idzip" inputmode="numeric" maxlength="5" placeholder="60193"><small class="hint">Town / ZIP level only. Never enter a street address.</small></label>
        </div>
        <button type="button" class="btn solid" id="idconfirm">${low?"Continue with a selection":"Confirm and add this sled"}</button>
        <button type="button" class="btn" id="idcorrect">Correct — pick a different maker</button>
        <div id="idcorrectbox" class="id-correct form hide">
          <label>Maker<select id="idalt"><option value="unknown">Unknown maker</option><option value="custom">Custom…</option>${idMakerOpts()}</select></label>
          <label class="hide" id="idaltcw">Custom maker<input id="idaltcustom" placeholder="e.g. Likely Pratt or Kalamazoo"></label>
          <button type="button" class="btn pine" id="idaltgo">Use this maker and add the sled</button>
          <button type="button" class="btn" id="idaltsave">Save this maker as the training label only</button>
        </div>
        <button type="button" class="btn" id="iddone">I'm done — just needed the ID</button>
        <p class="legend" style="margin:8px 0 0"><button type="button" class="linkish" id="idtoggle">${low?"Show typical sample results":"Show the low-confidence example"}</button></p>`;
      const goAdd=async(sel,source)=>{
        if(curPhoto&&!curSample&&!savedThisPhoto){await saveTraining(sel,source)}
        idCarryPhoto=curPhoto&&!curSample?curPhoto:null;
        let photoRef=null;
        if(idCarryPhoto){try{photoRef=(await storePics([idCarryPhoto]))[0]}catch(e){photoRef=null}}
        LS.set("idDraft",Object.assign({},sel,{years:($("#idyears")||{}).value||"",zip:($("#idzip")||{}).value||"",photo:photoRef}));
        if(curPhoto&&!curSample&&!savedThisPhoto&&trQueue().length)toast("Training photo kept on this phone — see Identify a sled for details",4000);
        location.hash="#/add"};
      const picked=()=>{const r=results.querySelector('input[name=idpick]:checked');return r?idChoiceFromKey(r.value):null};
      const conf=$("#idconfirm");if(conf)conf.onclick=()=>{const custom=($("#idcustom")||{}).value;if(custom&&String(custom).trim()){goAdd(idChoiceFromKey("custom",String(custom).trim()),"identify-add");return}const sel=picked();if(!sel){toast("Pick a maker, or use Unknown / Custom");return}goAdd(sel,"identify-add")};
      const corr=$("#idcorrect");if(corr)corr.onclick=()=>{$("#idcorrectbox").classList.remove("hide");$("#idcorrectbox").scrollIntoView({block:"nearest"})};
      const alt=$("#idalt"),cw=$("#idaltcw");if(alt)alt.onchange=()=>cw.classList.toggle("hide",alt.value!=="custom");
      const altSel=()=>{const custom=String(($("#idaltcustom")||{}).value||"").trim();if(alt.value==="custom"&&!custom){toast("Type the custom maker name");return null}return idChoiceFromKey(alt.value,custom)};
      const altgo=$("#idaltgo");if(altgo)altgo.onclick=()=>{const s=altSel();if(s)goAdd(s,"identify-correct")};
      const altsave=$("#idaltsave");if(altsave)altsave.onclick=()=>{const s=altSel();if(s)saveTraining(s,"identify-correct",altsave)};
      const unk=$("#idunk");if(unk)unk.onclick=()=>goAdd(idChoiceFromKey("unknown"),"identify-unknown");
      const cb=$("#idcustbtn");if(cb)cb.onclick=()=>{$("#idcustwrap").classList.remove("hide");const i=$("#idcustom");if(i)i.focus()};
      const done=$("#iddone");if(done)done.onclick=()=>{toast("Identification not posted");location.hash="#/home"};
      const tog=$("#idtoggle");if(tog)tog.onclick=()=>renderResults(low?"high":"low",false);
    };
    go.onclick=()=>{if(!preview.dataset.src){toast("Add a photo first");return}renderResults("high",true);setTimeout(()=>renderResults("high",false),700)};
    (async()=>{const sent=await trFlushQueue();if(sent)toast(`${sent} training photo${sent===1?"":"s"} uploaded from this phone`,3500);showCount()})();
  });
  return `<div class="id-note">${esc(ID_PREVIEW_NOTE)}</div>
    <div class="pad id-flow">${tryNote}
      <p class="id-lead">Take or upload a photo of a vintage sled, or use the sample photo, to see how ranked matches, confirm/correct, and the add-sled form will work.</p>
      <div class="id-preview" id="idpreview"><span>No photo yet</span></div>
      <div class="row2">
        <label class="btn">Upload a photo<input type="file" id="idfile" accept="image/*" hidden></label>
        <button type="button" class="btn" id="idsample">Use a sample photo</button>
      </div>
      <p class="small muted" id="idhint">Photos are resized on your phone before they are saved. A photo is only sent to Sled Finder when you save it for training or add the sled.</p>
      <div class="id-train form hide" id="idtrain">
        <b>Save this photo for training</b>
        <p class="small muted" style="margin:4px 0 0">Pick the maker you know made this sled and save the photo as a labeled training photo. This does not add a sled to your collection. The sample matches are not an identification, so choose the maker yourself.</p>
        <label>Maker<select id="idtrmk"><option value="">Choose the maker…</option><option value="unknown">Unknown maker</option><option value="custom">Custom…</option>${idMakerOpts()}</select></label>
        <label class="hide" id="idtrcw">Custom maker<input id="idtrcustom" placeholder="e.g. Likely Pratt or Kalamazoo"></label>
        <label>Angle (optional)<select id="idtrangle">${TR_ANGLES.map(a=>`<option value="${esc(a)}">${a?esc(a):"—"}</option>`).join("")}</select></label>
        <button type="button" class="btn pine" id="idtrsave">Save label for training</button>
      </div>
      <p class="id-tr-status hide" id="idtrstatus" role="status"></p>
      <button type="button" class="btn hide" id="idtrnext">Upload next photo</button>
      <p class="small muted" id="idtrcount" style="margin:6px 0 0"></p>
      <div class="id-angles">
        <b>Helpful angles</b>
        <ul>
          <li>Top-down of the whole sled</li>
          <li>Side profile of the runners</li>
          <li>Close-up of a decal or stamp</li>
          <li>Underside hardware / bolt patterns</li><li>Steering bar (front crossbar)</li><li>Bumper / front end</li>
        </ul>
        <p>One clear photo is enough for this demo. Extra angles can be added later.</p>
      </div>
      <button type="button" class="btn solid" id="idgo" disabled>Identify (preview)</button>
      <div id="idresults" class="id-results hide"></div>
    </div>`;
};


function lookupTown(name){
  if(!name)return null;
  let k=String(name).toLowerCase().replace(/\./g,"").replace(/\s+/g," ").trim();
  if(k==="nyc"||k==="n y c"||k==="new york city, ny")k="new york, ny";
  const table=window.TOWN_COORDS||{};
  if(table[k])return {key:k,lat:table[k][0],lng:table[k][1]};
  const alt=k.replace(/\bst\s+/,"st ");
  if(table[alt])return {key:alt,lat:table[alt][0],lng:table[alt][1]};
  return null;
}
function parseMakerTowns(area){
  if(!area)return [];
  const a=String(area).trim();
  if(/^[?]+$|^unknown$/i.test(a))return [];
  if(/maker location unknown/i.test(a))return [];
  const chunks=a.split(/\s*;\s*|\s+&\s+|\s+and\s+(?=[A-Z])/).map(s=>s.trim()).filter(Boolean);
  const towns=[];
  for(let p of chunks){
    p=p.replace(/\([^)]*\)/g," ").replace(/\s+/g," ").trim();
    p=p.replace(/^(promoted in|also advertised in)\s+/i,"");
    if(/^(nyc|n\.?y\.?c\.?)$/i.test(p)){towns.push("New York, NY");continue}
    const re=/([A-Za-z][A-Za-z .'\-]*),\s*([A-Z]{2})\b/g;
    let m; while((m=re.exec(p))) towns.push(m[1].trim()+", "+m[2]);
  }
  const seen=new Set(), out=[];
  towns.forEach(t=>{const k=t.toLowerCase();if(!seen.has(k)){seen.add(k);out.push(t)}});
  return out;
}
function makerPlace(m){
  if(!m)return null;
  const names=parseMakerTowns(m.area);
  for(const n of names){
    const hit=lookupTown(n);
    if(hit)return {lat:hit.lat,lng:hit.lng,town:n,all:names};
  }
  return null;
}
function makerPinColor(id){
  const e=MAP_MAKERS.find(x=>x.id==id&&!x.brand);
  if(e)return e.color;
  const pal=["#3E5C4A","#6B4F2A","#2F5D7C","#7A3B2E","#4A5A2E","#5C3D6E","#1E6B5C","#8A5A1E","#3B4E6B","#6E3B4A"];
  return pal[(+id||0)%pal.length];
}
function sledColor(s){
  const key=mapKeyForSled(s);
  const ent=key&&mapByKey(key);
  if(ent)return ent.color;
  return makerPinColor(s&&s.maker);
}
function postedSledPins(){
  return allSleds().filter(s=>(s.shared||isOwn(s))&&s.lat!=null&&s.lng!=null&&s.locType!=="na");
}
function spreadPins(list){
  const groups={};
  list.forEach((p,i)=>{
    const k=(+p.lat).toFixed(2)+","+(+p.lng).toFixed(2);
    (groups[k]=groups[k]||[]).push(p);
  });
  const out=[];
  Object.values(groups).forEach(arr=>{
    arr.forEach((p,i)=>{
      if(arr.length===1){out.push(p);return}
      const r=0.012, ang=(2*Math.PI*i)/arr.length;
      out.push(Object.assign({},p,{lat:+(p.lat+r*Math.cos(ang)).toFixed(3),lng:+(p.lng+r*Math.sin(ang)).toFixed(3)}));
    });
  });
  return out;
}
function factoryIcon(color){
  return L.divIcon({className:"map-factory",html:`<span class="map-factory-pin" style="background:${color}"></span>`,iconSize:[16,16],iconAnchor:[8,8],popupAnchor:[0,-8]});
}

R.map=()=>{const locked=!canViewCatalog();
  bar("Sled Picker Map",{back:true,sub:locked?"Preview · members can use the map":"Manufacturer towns and posted sleds · town level only"});tab("makers");
  const makerPins=MAKERS.map(m=>{const pl=makerPlace(m);return pl?Object.assign({kind:"maker",id:m.id,name:disp(m),years:m.years||"",models:m.models||"",color:makerPinColor(m.id)},pl):null}).filter(Boolean);
  const sledPinsRaw=locked?[]:postedSledPins().map(s=>Object.assign({kind:"sled"},s));
  const demo=window.MAP_DEMO||{count:200,label:"Demo — 200 sample pins, not real finds.",makers:["fflyer","firefly","yclipper","paris","snw","acme","autowheel","garton","pratt","kal"]};
  const CC_BOUNDS={US:[[24.5,-125],[49.5,-66.9]],CA:[[41.7,-141],[70,-52.6]],GB:[[49.8,-8.7],[60.9,1.8]],IE:[[51.3,-10.7],[55.45,-5.9]],NA:[[24.5,-141],[70,-52.6]],UKI:[[49.8,-10.7],[60.9,1.8]]};
  let mcc="",mtype="",showMakers=true,showSleds=true,showSample=false;
  const allPts=()=>makerPins.map(p=>[p.lat,p.lng]).concat(sledPinsRaw.map(p=>[p.lat,p.lng]));
  const fitDefault=m=>{
    const pts=allPts();
    if(pts.length&&m&&m.fitBounds)m.fitBounds(L.latLngBounds(pts).pad(.18),{padding:[24,24],maxZoom:6,animate:false});
    else if(m&&m.fitBounds)m.fitBounds(CC_BOUNDS.US,{padding:[16,16],maxZoom:5,animate:false});
  };
  setTimeout(()=>{
    if(!window.L){$("#map").innerHTML='<p class="pad small">Map library could not load (offline?).</p>';return}
    const map=L.map("map",{worldCopyJump:true,zoomControl:!locked,attributionControl:true,dragging:!locked,scrollWheelZoom:!locked,doubleClickZoom:!locked,boxZoom:!locked,keyboard:!locked,touchZoom:!locked,maxZoom:11});
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:11,attribution:"© OpenStreetMap contributors"}).addTo(map);
    const layer=L.layerGroup().addTo(map);
    const typeOk=p=>{if(!mtype)return true;return typeOf(p)===mtype};
    const draw=()=>{
      layer.clearLayers();
      let nM=0,nS=0,nD=0;
      if(showMakers){
        spreadPins(makerPins).forEach(p=>{
          const mk=L.marker([p.lat,p.lng],{icon:factoryIcon(p.color),interactive:!locked,keyboard:!locked,zIndexOffset:100});
          if(!locked){
            const more=p.all&&p.all.length>1?`<br><span>Also listed: ${esc(p.all.filter(t=>t!==p.town).join("; "))}</span>`:"";
            mk.bindPopup(`<div class="mp-card"><span class="map-kind maker">Manufacturer</span><br><b>${esc(p.name)}</b><br><span>📍 ${esc(p.town)}</span>${p.years?`<br>${esc(p.years)}`:""}${more}<br><a href="#/maker/${p.id}">Open profile →</a></div>`,{maxWidth:260});
          }
          layer.addLayer(mk);nM++;
        });
      }
      if(!locked&&showSleds){
        spreadPins(sledPinsRaw.filter(p=>(!mcc||ccOf(p)===mcc)&&typeOk(p))).forEach(p=>{
          const color=sledColor(p);
          const c=L.circleMarker([p.lat,p.lng],{radius:8,weight:2,color:"#fff",fillColor:color,fillOpacity:.92,interactive:true});
          const who=isOwn(p)?"your post":(p.user?"@"+p.user:"");
          c.bindPopup(`<div class="mp-card">${p.img||(p.imgs&&p.imgs[0])?`<a href="#/sled/${p.id}"><div class="mp-ph" style="background-image:url('${p.img||p.imgs[0]}')"></div></a>`:""}<span class="map-kind sled">Posted sled</span><br><b>${esc(mk(p))}</b><br>${esc(p.model||"Sled")} · Est. ${esc(p.years||"Unknown")}<br><span>📍 ${esc(p.town||"")} ${who?("· "+esc(who)):""}</span><br><a href="#/sled/${p.id}">Open →</a></div>`,{maxWidth:240});
          layer.addLayer(c);nS++;
        });
      }
      if(!locked&&showSample){
        const samples=(mcc&&mcc!=="US"?[]:(window.SAMPLE_MAP_PINS||[])).filter(typeOk);
        samples.forEach(p=>{
          const ent=mapByKey(p.key), color=ent?ent.color:"#555";
          const c=L.circleMarker([p.lat,p.lng],{radius:6,weight:1,color:"#fff",fillColor:color,fillOpacity:.55,interactive:true});
          c.bindPopup(`<div class="mp-card"><span class="sample-tag">SAMPLE</span><br><b>${esc(ent?ent.label:p.key)}</b><br>${p.model?esc(p.model)+" · ":""}Est. ${esc(p.years)}<br><span>${esc(p.town)} · ZIP ${esc(p.zip)}</span><br><span>Sample pin — not a real find.</span></div>`,{maxWidth:240});
          layer.addLayer(c);nD++;
        });
      }
      const el=$("#mlegend");
      if(el) el.innerHTML=`<span class="map-leg-i"><i class="map-leg-factory"></i>Manufacturers ${nM}</span><span class="map-leg-i"><i></i>Posted sleds ${nS}</span>`+(nD?`<span class="map-leg-i"><i style="opacity:.55"></i>Sample finds ${nD}</span>`:"");
      const mc=$("#mcount");
      if(mc) mc.textContent=(nM+nS+nD)+" pin"+(nM+nS+nD===1?"":"s")+" shown"+(nD?` · ${nD} sample`:"");
    };
    if(!locked){
      const box=(id,fn)=>{const el=$(id);if(el)el.onchange=()=>{fn(!!el.checked);draw()}};
      box("#lymakers",v=>showMakers=v);
      box("#lysleds",v=>showSleds=v);
      box("#lysample",v=>showSample=v);
      const fit=b=>map.fitBounds(b,{padding:[16,16],maxZoom:9,animate:false});
      document.querySelectorAll("#mcc [data-cc]").forEach(b=>b.onclick=()=>{mcc=b.dataset.cc;document.querySelectorAll("#mcc [data-cc]").forEach(x=>x.classList.toggle("on",x===b));draw();if(mcc)fit(CC_BOUNDS[mcc]);else fitDefault(map)});
      document.querySelectorAll("#mtype [data-type]").forEach(b=>b.onclick=()=>{mtype=b.dataset.type;document.querySelectorAll("#mtype [data-type]").forEach(x=>x.classList.toggle("on",x===b));draw()});
      document.querySelectorAll("#mview [data-v]").forEach(b=>b.onclick=()=>{const v=b.dataset.v;if(v==="mine"){const pts=sledPinsRaw.filter(p=>isOwn(p)&&(!mcc||ccOf(p)===mcc)).map(p=>[p.lat,p.lng]);if(pts.length)fit(L.latLngBounds(pts).pad(.3));else toast("None of your sleds have a map pin yet")}else if(v==="makers"){const pts=makerPins.map(p=>[p.lat,p.lng]);if(pts.length)fit(L.latLngBounds(pts).pad(.18));}else fit(CC_BOUNDS[v])});
    }else{
      const prev=$("#mapPreview");if(prev)prev.onclick=()=>{setRole("premium");toast("Demo role: Paid member");route()};
    }
    draw();setTimeout(()=>{map.invalidateSize();fitDefault(map)},50);
  });
  const legend=`<div id="mlegend" class="map-legend"></div>`;
  const intro=`<p class="legend">Manufacturer pins sit at the town listed for each company. Posted-sled pins sit at the town or ZIP the owner entered — never a street address. Pins are coloured by maker when a colour is on file.</p>`;
  if(locked)return `${intro}
    ${legend}
    <div class="map-stage">
      <div id="map" class="mapbox"></div>
      <div class="map-veil" aria-hidden="true"></div>
      <div class="map-lock-card">
        <div class="gl">🔒</div>
        <b>The Sled Picker Map is for members</b>
        <p>${lapsed()?"Renew to pan, zoom and open pins.":"Join to pan, zoom and open pins. This preview shows manufacturer towns."}</p>
        <a class="btn gold" href="#/upgrade">${lapsed()?"Renew membership · $15/yr":"Join · $15/yr"}</a>
        <button type="button" class="btn" id="mapPreview">Try the demo as Premium</button>
      </div>
    </div>`;
  return `${intro}
    <div class="map-actions map-layers"><label class="map-mk"><input type="checkbox" id="lymakers" checked><i class="map-leg-factory"></i>Manufacturers</label><label class="map-mk"><input type="checkbox" id="lysleds" checked><i></i>Posted sleds</label><label class="map-mk"><input type="checkbox" id="lysample"><i style="opacity:.55"></i>Sample finds (demo)</label><span id="mcount" class="muted"></span></div>
    <div class="chips" id="mcc" style="padding-top:0"><button type="button" class="chip on" data-cc="">All countries</button>${Object.keys(COUNTRIES).map(k=>`<button type="button" class="chip" data-cc="${k}">${COUNTRIES[k].flag} ${COUNTRIES[k].short}</button>`).join("")}</div>
    <div class="chips" id="mtype" style="padding-top:0"><button type="button" class="chip on" data-type="">All types</button>${SLED_TYPES.map(t=>`<button type="button" class="chip" data-type="${esc(t)}">${esc(t)}</button>`).join("")}</div>
    <div class="map-actions" id="mview"><span class="muted" style="font-size:.72rem">View:</span><button type="button" class="btn sm" data-v="makers">All manufacturers</button><button type="button" class="btn sm" data-v="NA">North America</button><button type="button" class="btn sm" data-v="UKI">UK &amp; Ireland</button><button type="button" class="btn sm" data-v="mine">My sleds</button></div>
    ${legend}
    <div id="map" class="mapbox"></div>
    <p class="legend" style="padding-bottom:16px">Town level only: the map never shows a street address. Makers with an unknown or unplaced area are left off. Sample finds are optional demo pins, not real posts.</p>`;
};


R.mphotos=(arg)=>{const [mid,idx]=String(arg).split(",");const m=M(mid),x=m&&models(m)[+idx];if(!x)return R.makers();
  const ok=canViewCatalog()||(isFree(m)&&+idx<(window.FREE_GALLERY_COUNT||5));if(!ok)return R.upgrade("Extra model photos are part of Premium.");
  bar(x.n,{back:true,sub:disp(m)});tab("makers");
  return `${gallery(mImgs(x),false)}<div class="title-block"><h1>${x.brand?esc(x.n):esc(disp(m))+" "+esc(x.n)}</h1>${x.brand?`<p class="small muted" style="margin:4px 0 0">${esc(x.brand)} brand · ${esc(companyOf(m)?companyOf(m).name:disp(m))}</p>`:""}<p class="small muted" style="margin:6px 0 0">${esc(x.d)}</p></div><div class="pad"><a class="btn pine" href="#/maker/${m.id}">Back to ${esc(disp(m))}</a></div>`;
};

R.unknown=()=>{bar("Unknown / unconfirmed makers",{back:true,sub:"Not filed under any real maker"});tab("makers");
  if(!canViewCatalog())return databaseGate();
  const arr=allSleds().filter(s=>!+s.maker&&(s.shared||isOwn(s))),G={};
  arr.forEach(s=>{const k=(s.makerText||"").trim()||"Unknown maker";(G[k]=G[k]||[]).push(s)});
  return `<p class="legend" style="margin-top:12px">Posts whose maker is unknown or typed in as a guess. They stay here, not under any of the ${MAKERS.length} makers, until Sled Finder confirms and reassigns them.${isAdmin()?" As admin, open a post and use Admin edit to pick the real maker.":""}</p>
  ${Object.keys(G).sort().map(k=>`<p class="grp-h"><b>${esc(k==="Unknown maker"?k:k+" (unconfirmed)")}</b> · ${G[k].length} post${G[k].length==1?"":"s"}</p>${groupList(G[k],null,true)}`).join("")||'<p class="small muted" style="padding:0 16px">No posts yet.</p>'}<div style="height:20px"></div>`;
};
// ===== Suggestions to the developer. Delivered free with no keys in the app:
// 1) a Google Form in Sled Finder's Google account (set SUGGEST_FORM.action + entry ids once the form exists), posted
//    straight from the app so the existing Google Form alert catches it; 2) otherwise a pre-filled email to the museum.
const APP_VER="b19";
const SUGGEST_FORM={action:"https://docs.google.com/forms/d/e/1FAIpQLSeL5-bPPHkSnMlo-utOtZdRJfQN5yUCQRQOt19Bgt4VAjkmBA/formResponse",fields:{category:"entry.1937538793",message:"entry.790371823",name:"entry.1603670551",email:"entry.1586826346",context:"entry.1782360007"}};
let lastScreen="#/home";window.addEventListener("hashchange",e=>{try{const h=new URL(e.oldURL).hash||"#/home";if(!/^#\/suggest/.test(h))lastScreen=h}catch(x){}});
const SUGGEST_EMAIL="rbsledmuseum@gmail.com";
const SUGGEST_CATS=[["Suggestion","Suggestion"],["Bug","Bug / something isn't working"],["Missing maker or info","Missing maker or info"],["Other","Other"]]; // values must match the Google Form choices exactly

R.notifications=()=>{
  bar("Notifications",{back:true,sub:CLOUD&&CLOUD.user?"Your alerts":"Example alerts"});tab("profile");
  const list=visibleNotifications();
  const reads=notifyReads();
  const st=notifySettings();
  const signed=!(CLOUD&&CLOUD.enabled)||!!(CLOUD&&CLOUD.user);
  setTimeout(()=>{
    document.querySelectorAll("[data-nread]").forEach(a=>a.addEventListener("click",()=>markNotificationRead(a.dataset.nread)));
    const all=$("#nAllRead");if(all)all.onclick=()=>{markAllNotificationsRead();toast("All caught up");route()};
    document.querySelectorAll("[data-nset]").forEach(inp=>inp.onchange=()=>{setNotifySetting(inp.dataset.nset,inp.checked);toast(inp.checked?"You'll be notified":"This category is off");route()});
    const push=$("#nPush");if(push)push.onclick=()=>{if(!CLOUD||!CLOUD.enablePush)return;push.disabled=true;CLOUD.enablePush().then(()=>{toast("This device will get alerts");route()}).catch(e=>{push.disabled=false;toast(e.message||String(e),4000)})};
    const unpush=$("#nUnpush");if(unpush)unpush.onclick=()=>{if(!CLOUD||!CLOUD.disablePush)return;CLOUD.disablePush().then(()=>{toast("Alerts on this device are off");route()}).catch(e=>{toast(e.message||String(e),4000)})};
  });
  const rows=list.map(n=>{
    const unread=!reads[n.id];
    const when=notifyWhen(n.created);
    const tag=n.example?' <span class="sample-tag">Example</span>':"";
    return `<a class="${unread?"unread":""}" data-nread="${esc(n.id)}" href="${esc(n.href||"#/notifications")}"><span class="nk">${NOTIFY_ICONS[n.kind]||"•"}</span><span><div class="nt">${esc(n.title||"Sled Finder")}${tag}</div><div class="nb">${esc(n.body||"")}</div><div class="nm">${when}${unread?" · New":""}</div></span></a>`;
  }).join("");
  const empty=signed?`<p class="legend">No notifications right now. When someone shares a sled, posts a photo, publishes an article, or lists a sled for sale, it will show up here.</p>`:`<p class="legend">Sign in to see notifications when the community or Sled Finder adds something new.</p><div class="pad"><a class="btn solid" href="#/account">Sign in</a></div>`;
  const cats=`<div class="nset card" style="margin:16px;padding:8px 16px"><h3 class="sec" style="margin:8px 0 4px">Notify me about</h3>
    <label>Shared sleds <input type="checkbox" data-nset="sleds" ${st.sleds?"checked":""} ${canViewCatalog()?"":"disabled"}></label>
    <label>Articles <input type="checkbox" data-nset="articles" ${st.articles?"checked":""}></label>
    <label>Community photos <input type="checkbox" data-nset="photos" ${st.photos?"checked":""} ${premium()?"":"disabled"}></label>
    <label>Sleds for Sale ${premium()?"":"· members only "}<input type="checkbox" data-nset="listings" ${st.listings?"checked":""} ${premium()?"":"disabled"}></label>
    ${premium()?"":(canViewCatalog()?'<p class="small muted">Community photos notify paid members only.</p>':'<p class="small muted">Shared sleds, community photos and sale listings notify paid members only.</p>')}
  </div>`;
  const vapid=!!(window.SF_CONFIG&&window.SF_CONFIG.VAPID_PUBLIC_KEY);
  const pushOn=CLOUD&&CLOUD.pushEnabled&&CLOUD.pushEnabled();
  const livePush=CLOUD&&CLOUD.user&&vapid;
  const pushBox=CLOUD?`<div class="nset card" style="margin:16px;padding:12px 16px" id="nPushBox"><h3 class="sec" style="margin:0 0 8px">Alerts on this device</h3>
    ${livePush?(pushOn
      ?`<p class="small muted">This installed app or browser will get a banner when something new is posted (and the category is on).</p><button type="button" class="btn" id="nUnpush">Turn off alerts on this device</button>`
      :`<p class="small muted">Install Sled Finder (Add to Home Screen) or keep it in this browser, then turn on alerts. On iPhone, the app must be added to the Home Screen first.</p><button type="button" class="btn solid" id="nPush">Notify me on this device</button>`
    ):(CLOUD.user?`<p class="small muted">Web push will be available once the VAPID public key is set in config.js (see docs/go-live.md). In-app notices still work.</p>`:`<p class="small muted">Sign in to turn on alerts on this device.</p>`)}</div>`:`<div class="nset card" style="margin:16px;padding:12px 16px"><p class="small muted">This is the demo. Sample notifications are marked Example. Device alerts are part of the live app.</p></div>`;
  return `${list.length?`<div class="n-actions">${list.some(n=>!reads[n.id])?`<button type="button" class="btn" id="nAllRead">Mark all read</button>`:""}</div><div class="nlist" id="nList">${rows}</div>`:empty}${cats}${pushBox}`;
};

R.insurance=()=>{bar("Insurance list",{back:true,sub:premium()?"Printable list of your sleds":"Preview · Premium"});tab("collection");
  const mine=allSleds().filter(isOwn);
  const rows=(arr)=>`<table class="ins"><thead><tr><th>Maker</th><th>Model</th><th>Years</th><th>Condition</th><th>Size</th></tr></thead><tbody>${arr.map(s=>`<tr><td>${esc(mk(s))}</td><td>${esc(s.model)}</td><td>${esc(s.years)}</td><td>${esc(s.condition||"")}</td><td>${esc(s.size||"")}</td></tr>`).join("")||'<tr><td colspan="5" class="muted">No sleds yet. Add one with ＋.</td></tr>'}</tbody></table>`;
  if(!premium())return `<p class="legend" style="margin-top:14px">A printable list of your collection (maker, model, years, condition, size and photos) to give your insurer. Part of Premium.</p>
  <div class="locked" style="margin:12px 16px 20px"><div class="blur">${rows([{maker:1,model:"No. 3C",years:"c. 1925",condition:"Good",size:"42 in."},{maker:7,model:"Coast to Coast",years:"1969–1970",condition:"Good",size:"66 in."}])}</div><div class="ov">🔒<b>Insurance list is Premium</b><span>Print or save a list of every sled you own.</span><a class="btn gold" href="#/upgrade">${lapsed()?"Renew membership · $15/yr":"Join · $15/yr"}</a></div></div>`;
  return `<div class="pad"><p class="small muted" style="margin:0 0 10px">${mine.length} sled${mine.length===1?"":"s"} · ${new Date().toLocaleDateString()}</p>${rows(mine)}<button type="button" class="btn solid" style="margin-top:14px" onclick="window.print()">🖨 Print or save as PDF</button></div>`};
R.suggest=()=>{bar("Send a suggestion",{back:true,sub:"To the Sled Finder developer"});tab("profile");
  setTimeout(()=>{const F=$("#sugf");if(!F)return;F.onsubmit=async e=>{e.preventDefault();const f=new FormData(F);const msg=String(f.get("message")||"").trim();
    if(msg.length<3){toast("Please write a short message first.",3500);return}
    const d={category:f.get("category"),message:msg.slice(0,3000),name:String(f.get("name")||"").trim().slice(0,100),email:String(f.get("email")||"").trim().slice(0,200),context:"Sled Finder "+APP_VER+" · role: "+role()+" · screen: "+lastScreen+" · "+navigator.userAgent.slice(0,120)};
    const btn=F.querySelector("button[type=submit]");btn.disabled=true;btn.textContent="Sending…";let how="form";
    try{if(!SUGGEST_FORM.action)throw new Error("no form");const b=new URLSearchParams();Object.keys(SUGGEST_FORM.fields).forEach(k=>{if(SUGGEST_FORM.fields[k])b.append(SUGGEST_FORM.fields[k],d[k]||"")});
      await fetch(SUGGEST_FORM.action,{method:"POST",mode:"no-cors",body:b})}
    catch(err){how="email";const body=`${d.message}\n\n— ${d.name||"(no name)"}${d.email?" · "+d.email:""}\nCategory: ${d.category}\n${d.context}`;location.href=`mailto:${SUGGEST_EMAIL}?subject=${encodeURIComponent("Sled Finder suggestion: "+d.category)}&body=${encodeURIComponent(body)}`}
    $("#view").innerHTML=`<div class="pad" style="text-align:center;padding-top:40px"><div style="font-size:2.4rem">🙏</div><h2 style="font-family:var(--serif);margin:8px 0">Thank you!</h2><p class="small muted" style="max-width:300px;margin:0 auto 18px">${how==="form"?"Your note went straight to the Sled Finder developer. Nothing else to do.":"Your email app should have opened with your note filled in. Press <b>Send</b> there to deliver it."}${d.email?" We'll reply to "+esc(d.email)+" if needed.":""}</p><a class="btn solid" href="#/home">Back to Home</a><a class="btn" style="margin-top:10px" href="#/suggest">Send another</a></div>`}});
  return `<form class="form" id="sugf"><p class="legend" style="margin:0;padding:0">Ideas, bugs, a missing maker or a fact to fix: tell us here. It goes to the person building Sled Finder.</p>
  <label>Category<select name="category">${SUGGEST_CATS.map(([v,l])=>`<option value="${esc(v)}">${esc(l)}</option>`).join("")}</select></label>
  <label>Message *<textarea name="message" required maxlength="3000" placeholder="What would make Sled Finder better?"></textarea></label>
  <div class="row2"><label>Your name (optional)<input name="name" maxlength="100" autocomplete="name"></label><label>Email for a reply (optional)<input name="email" type="email" maxlength="200" autocomplete="email"></label></div>
  <small class="muted" style="font-size:.7rem">Please don't include a street address or anything private.</small>
  <button class="btn solid" type="submit">Send suggestion</button></form>`};
const legalSection=(h,ps)=>`<h3 class="sec">${h}</h3><div class="prose">${ps.map(p=>`<p>${p}</p>`).join("")}</div>`;
const legalBanner=()=>`<div class="mock-banner">Draft for review, not legal advice</div>`;
R.privacy=()=>{bar("Privacy Policy",{back:true,sub:"Draft for review"});tab("profile");
  const S=legalSection;
  return `${legalBanner()}
  <div class="mp-head"><p class="eyebrow">Sled Finder</p><h1>Privacy Policy</h1><div class="small muted">Draft, November 2026. Effective November 2026.</div></div>
  ${S("1. Who we are",["Sled Finder is a membership app for antique sled collectors, operated by Jonathan Spangler in Schaumburg, Illinois. Questions: <a href=\"mailto:rbsledmuseum@gmail.com\">rbsledmuseum@gmail.com</a>."])}
  ${S("2. What we collect",["To sign you in, we collect your email address and send you a one-time sign-in code.","If you set a public name or username, we store that. We also store your membership status, such as whether you have a current paid year.","When you post, we store the sleds, sale listings, community photos and comments you add, including the photos you upload and the town-level location you give. We never ask for a street address. A coarse map point may be stored so a find can appear on the Sled Picker Map. In the United States a ZIP code may be stored; in other countries only the first part of a postal code is kept.","We store your notification choices and, if you turn on device alerts, a push subscription for that browser.","If you report a post, we store the report (the reason, any details you write, the post and your account) and send a copy to Sled Finder's feedback form. If you block a member, we store your block list so their posts stay hidden for you.","If you send a suggestion through the feedback form, we receive the message and category, any name and email you choose to include, and a short note about the app version and screen you were on."])}
  ${S("3. Who handles it",["Supabase stores the data and handles sign-in.","Stripe processes membership payments. Sled Finder never sees your card number.","Brevo sends the sign-in emails.","GitHub Pages hosts this website.","Suggestions go to a Google Form in Sled Finder's Google account. If the form can't be reached, the app opens an email to rbsledmuseum@gmail.com instead.","The map uses OpenStreetMap for map images. When you enter a town or a postal code to place a pin, the app may look that place up through OpenStreetMap's Nominatim service. The site also loads fonts from Google Fonts and the map library from a public CDN (unpkg)."])}
  ${S("4. What's visible to whom",["Private sleds are not shown to other members. They are visible only to you, and to the operator of Sled Finder if needed to run or correct the service.","Sale listings are visible to signed-in members, including free members. Shared sleds, community photo posts and comments are visible to paid members. If a membership lapses, that member's shared sleds stay in Sled Finder but are hidden from others until the membership is renewed. Sale ads stay visible.","Your public name or username is shown on your posts. If you post a sled for sale, the email address you include on the listing is shown to signed-in members so they can contact you.","Photo files are stored at unguessable addresses so the app can show them. Anyone who has the exact file address could open that photo, even if the sled itself is private and is not shown in the app."])}
  ${S("5. We don't sell your data",["We don't sell your information, and Sled Finder has no ads. The app does not include an advertising or analytics service."])}
  ${S("6. Cookies and data on your device",["The app does not use advertising cookies. It uses your browser's local storage, and IndexedDB for photos saved on this device, so you can stay signed in and keep a working copy of your data. If you turn on device alerts, a service worker is used to deliver them."])}
  ${S("7. Deleting your account",["You can delete your account under Account → Delete my account. You will be asked to confirm.","When you delete your account, Sled Finder cancels any paid membership, removes the photos you uploaded, and deletes your account, profile, sleds (including private ones), sale listings, community photo posts, comments, notification settings and device-alert subscriptions from Sled Finder.","Sleds that are still saved on this phone stay on this phone as local copies. They are no longer part of your Sled Finder account.","Notices already sent to other members about a post may remain, without your name attached. Suggestions you already sent, and payment records Stripe keeps for billing, are not removed by account deletion. Email rbsledmuseum@gmail.com if you want a suggestion removed."])}
  ${S("8. Children",["Sled Finder is not for children under 13. If we learn that a child under 13 has created an account, we will delete it."])}
  ${S("9. Changes",["We may update this policy. If changes are significant, members will be told in the app. The effective date is shown at the top of this page."])}
  ${S("10. Contact",["Email rbsledmuseum@gmail.com. Sled Finder is operated by Jonathan Spangler, Schaumburg, Illinois."])}
  <p class="fine"><a href="#/terms">Terms &amp; Community Guidelines</a></p>`};
R.terms=()=>{bar("Terms & Guidelines",{back:true,sub:"Draft for review"});tab("profile");
  const S=legalSection;
  return `${legalBanner()}
  <div class="mp-head"><p class="eyebrow">Sled Finder</p><h1>Terms &amp; Community Guidelines</h1><div class="small muted">Draft, November 2026</div></div>
  ${S("1. Membership",["Posting sleds to the Sled Maker and Model Database, and seeing other members' shared sleds and photos (the Sled Maker and Model Database, the Sled Picker Map, “What sled is this?” and collectors' sleds on maker pages) require a paid Sled Finder membership, currently $15 a year, renewing automatically until you cancel.","Payments go through Stripe. You can cancel any time through Account → Manage membership. There are no refunds; you keep access until the end of the year you paid for.","Without a paid membership you can still browse the maker directory and the free makers' curated galleries. Signed-in members, including free members, can browse Sleds for Sale and post sale ads. Anyone can read free articles, even without signing in. Exclusive articles are for paid members. Titles and teasers of every article are visible to everyone.","You must be 13 or older to use Sled Finder."])}
  ${S("2. Your posts and photos",["You keep ownership of the photos and information you post.","By posting, you give Sled Finder permission to store, show, resize and organize your posts and photos inside Sled Finder for other members to see, for as long as they stay in Sled Finder. Your posts become part of Sled Finder's shared record of antique sleds."])}
  ${S("3. Only post photos you own",["Post only photos you took yourself or have permission to use. Don't post other people's photos, catalog scans or ads unless you have the right to share them."])}
  ${S("4. Keep it accurate",["Give the maker, model, estimated years of manufacture and location as accurately as you can. A best guess is fine. Choose “Unknown” or use a custom maker such as “Likely Pratt” when you're not sure.","Use town-level locations only. Never post a street address."])}
  ${S("5. Sled Finder may edit or remove posts",["To keep the record accurate, Sled Finder may correct a post's maker, model, years, location, name or photos, or remove posts and ads. Corrected posts show a small “Edited by Sled Finder” note.","Sled Finder may remove posts that break these guidelines, such as photos you don't have the right to share, off-topic or offensive content, or spam."])}
  ${S("6. Editing and deleting your own posts",["Paid members can edit or delete their own posts and ads. You can't edit other members' posts or Sled Finder's own content, such as maker histories."])}
  ${S("7. If your membership lapses",["Your posts stay in Sled Finder. While your membership is lapsed you can't see the Sled Maker and Model Database, including your own posts, and you can't post or edit. When you renew, your posts come back."])}
  ${S("8. Sleds for Sale",["Buying and selling happen directly between members by email. Sled Finder isn't part of the sale and doesn't hold payments or guarantee items, descriptions or shipping."])}
  ${S("9. Be respectful",["Be kind and helpful, especially when helping identify sleds. No harassment, spam or misleading listings.","Sled Finder has no tolerance for objectionable content or abusive users. Don't post anything hateful, threatening, sexual, violent, illegal or harassing.","Use ⚑ Report on any shared sled, sale listing, photo post or comment to flag it, and Block to stop seeing a member's posts. Sled Finder reviews reports, removes content that breaks these rules and may remove the accounts of members who post it."])}
  ${S("10. Changes",["Sled Finder may update these terms. If changes are significant, members will be told in the app."])}
  ${S("11. Deleting your account",["You can delete your account at any time under Account → Delete my account. That removes your account and your posts from Sled Finder, as described in the <a href=\"#/privacy\">Privacy Policy</a>."])}
  ${S("12. No warranty",["Sled Finder is provided as is, with no warranty. To the extent the law allows, Sled Finder's liability is limited to the membership fees you paid in the last 12 months."])}
  ${S("13. Illinois law and contact",["These terms are governed by the laws of the State of Illinois. Questions: <a href=\"mailto:rbsledmuseum@gmail.com\">rbsledmuseum@gmail.com</a>. Sled Finder is operated by Jonathan Spangler, Schaumburg, Illinois."])}
  <p class="fine"><a href="#/privacy">Privacy Policy</a> · Draft for review, not legal advice.</p>`};
window.__toast=toast;
// ===== Live mode screens: account (email code sign-in), membership, sync, migration =====
const ago=t=>{if(!t)return "never";const m=Math.round((Date.now()-t)/60000);return m<1?"just now":m<60?m+" min ago":Math.round(m/60)+" h ago"};
const memberLine=()=>{const p=CLOUD&&CLOUD.profile,r=CLOUD?CLOUD.realRole():"free";if(r==="admin")return "Admin · Sled Finder";if(r==="premium")return "Premium member · renews or ends "+new Date(p.premium_until).toLocaleDateString();if(r==="lapsed")return "Membership lapsed on "+new Date(p.premium_until).toLocaleDateString();return "Free account"};
const openStripeUrl=async(btn,kind)=>{if(!CLOUD)return;if(isAndroidTwa()){toast(twaPremiumNote,5000);return}const prev=btn.textContent;btn.disabled=true;btn.textContent="Opening…";try{const url=kind==="portal"?await CLOUD.startPortal():await CLOUD.startCheckout();if(!url)throw new Error("Couldn't open Stripe");location.href=url}catch(err){btn.disabled=false;btn.textContent=prev;toast(err.message||String(err),6000)}};
R.account=()=>{bar("Account",{back:true,sub:CLOUD&&CLOUD.user?"@"+me():"Sign in"});tab("profile");
  if(!CLOUD)return `<div class="pad"><p>Accounts are turned off in this demo. Everything you add is saved only in this browser.</p><a class="btn" href="#/profile">Back to Profile</a></div>`;
  if(!CLOUD.ready&&!CLOUD.lastError)return `<div class="pad"><p class="muted">Connecting…</p></div>`;
  if(!CLOUD.user){const pe=CLOUD.pendingEmail();
    setTimeout(()=>{const f=$("#signf");if(f)f.onsubmit=async e=>{e.preventDefault();const b=f.querySelector("button");b.disabled=true;b.textContent="Sending…";
        try{await CLOUD.sendCode(String(new FormData(f).get("email")).trim());toast("Check your email for your sign-in code",4000);route()}catch(err){toast("Couldn't send: "+(err.message||err),5000);b.disabled=false;b.textContent="Email me a sign-in code"}};
      const v=$("#codef");if(v)v.onsubmit=async e=>{e.preventDefault();const b=v.querySelector("button[type=submit]");b.disabled=true;b.textContent="Checking…";
        try{await CLOUD.verifyCode(pe,new FormData(v).get("code"));toast("Signed in");location.hash="#/account"}catch(err){toast("That code didn't work: "+(err.message||err),5000);b.disabled=false;b.textContent="Sign in"}};
      const pw=$("#pwf");if(pw)pw.onsubmit=async e=>{e.preventDefault();const b=pw.querySelector("button");b.disabled=true;b.textContent="Signing in…";const fd=new FormData(pw);
        try{await CLOUD.signInPassword(String(fd.get("email")).trim(),String(fd.get("password")));toast("Signed in");location.hash="#/account"}catch(err){toast("Couldn't sign in: "+(err.message||err),5000);b.disabled=false;b.textContent="Sign in"}};
      const o=$("#otherEmail");if(o)o.onclick=()=>{LS.set("pendingEmail","");route()}});
    return `<div class="form">${CLOUD.lastError?`<p class="legend" style="color:var(--red)">${esc(CLOUD.lastError)}</p>`:""}
    ${pe?`<form id="codef" class="form" style="padding:0"><p class="legend" style="padding:0">We emailed a sign-in code to <b>${esc(pe)}</b>. Type it here, or tap the link in that email on this phone.</p>
      <label>Sign-in code<input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6,8}" minlength="6" maxlength="8" title="The 6 to 8 digit code from the email" required></label><button type="submit" class="btn solid">Sign in</button><button type="button" class="btn" id="otherEmail">Use a different email</button></form>`
    :`<form id="signf" class="form" style="padding:0"><p class="legend" style="padding:0">No password needed. Enter your email and we'll send you a sign-in code. New here? This also creates your free account.</p>
      <label>Email<input name="email" type="email" autocomplete="email" required></label><button type="submit" class="btn solid">Email me a sign-in code</button></form>
      <details id="pwbox" style="margin-top:4px"><summary class="small muted" style="cursor:pointer">Sign in with a password</summary>
      <form id="pwf" class="form" style="padding:8px 0 0"><p class="small muted" style="margin:0">Only for accounts that were given a password.</p><label>Email<input name="email" type="email" autocomplete="username" required></label><label>Password<input name="password" type="password" autocomplete="current-password" required></label><button type="submit" class="btn">Sign in</button></form></details>`}
    <small class="muted">Sleds you saved on this phone stay here; after you sign in you can add them to your account.</small></div>`}
  const r=CLOUD.realRole(),n=CLOUD.unclaimedCount(),pend=CLOUD.pending();
  setTimeout(()=>{
    const h=$("#handlef");if(h)h.onsubmit=async e=>{e.preventDefault();try{await CLOUD.setHandle(new FormData(h).get("handle"));toast("Name saved")}catch(err){toast(err.message,5000)}};
    const dn=$("#dispnamef");if(dn)dn.onsubmit=async e=>{e.preventDefault();try{await CLOUD.setDisplayName(new FormData(dn).get("display_name"));toast("Ticket name saved")}catch(err){toast(err.message,5000)}};
    const m=$("#migrate");if(m)m.onclick=async()=>{m.disabled=true;m.textContent="Uploading…";await CLOUD.claimLocal();toast(CLOUD.pending()?"Some sleds are still waiting to upload":"Your sleds are in your account");route()};
    const k=$("#skipmig");if(k)k.onclick=()=>{CLOUD.skipMigration();route()};
    const y=$("#syncnow");if(y)y.onclick=async()=>{y.disabled=true;y.textContent="Syncing…";await CLOUD.syncNow();toast(CLOUD.lastError?"Sync problem: "+CLOUD.lastError:"Synced");route()};
    const mp=$("#manageP");if(mp)mp.onclick=()=>openStripeUrl(mp,"portal");
    const dl=$("#delacct");if(dl)dl.onclick=async()=>{if(!confirm("Delete your Sled Finder account? This cancels any membership and permanently removes all your sleds on the server, shared and private, plus your sale ads and uploaded photos. Sleds saved only on this phone stay on this phone. This can't be undone."))return;if(prompt("Type DELETE to confirm")!=="DELETE")return;dl.disabled=true;try{await CLOUD.deleteAccount();toast("Account deleted",4000);location.hash="#/profile"}catch(err){dl.disabled=false;toast(err.message,6000)}};
    const o=$("#signout");if(o)o.onclick=async()=>{if(!confirm("Sign out of Sled Finder on this phone?"))return;try{await CLOUD.signOut();toast("Signed out");location.hash="#/profile"}catch(err){toast(err.message,6000)}}});
  return `<div class="form">
  <h3 class="sec" style="margin:0">Membership</h3><p style="margin:0"><b>${esc(memberLine())}</b></p>
  ${isAndroidTwa()?`<p class="small muted">${twaPremiumNote}</p>`:(CLOUD.paymentsOn()&&(r==="premium"||CLOUD.hasOpenSubscription())?`<button type="button" class="btn" id="manageP">Manage or cancel membership ↗</button>`:(r==="premium"||r==="admin"?"":`<a class="btn gold" href="#/upgrade">${r==="lapsed"?"Renew membership · $15/yr":"Join Premium · $15/yr"}</a>`))}
  ${n&&!CLOUD.migrationAsked()?`<div class="card" style="padding:12px"><b>${n} item${n===1?"":"s"} saved on this phone</b><p class="small" style="margin:6px 0">These were saved before you had an account. Add them to your account so they show on your other devices and on the website?${r==="premium"||r==="admin"?"":" They upload once your membership is active."}</p><div class="row2"><button type="button" class="btn solid" id="migrate">Add to my account</button><button type="button" class="btn" id="skipmig">Not now</button></div></div>`:(n?`<button type="button" class="btn" id="migrate">Add ${n} item${n===1?"":"s"} saved on this phone to my account</button>`:"")}
  <h3 class="sec" style="margin:8px 0 0">Your public name</h3>
  <form id="handlef" class="row2" style="align-items:end"><label style="flex:1">Shown as @name on shared sleds<input name="handle" value="${esc(CLOUD.handle())}" pattern="[a-z0-9_]{3,30}" required></label><button class="btn" type="submit">Save</button></form>
  <h3 class="sec" style="margin:8px 0 0">Name on your museum ticket</h3>
  <form id="dispnamef" class="row2" style="align-items:end"><label style="flex:1">The name staff will see at the door<input name="display_name" maxlength="80" value="${esc(CLOUD.displayName&&CLOUD.displayName()||"")}" placeholder="Your name"></label><button class="btn" type="submit">Save</button></form>
  <a class="btn pine" href="#/ticket">Museum ticket</a>
  <h3 class="sec" style="margin:8px 0 0">Sync</h3>
  <p class="small" style="margin:0">${pend?pend+" change"+(pend===1?"":"s")+" waiting to upload":"Everything on this phone is uploaded"} · last synced ${ago(CLOUD.lastSync)}${navigator.onLine?"":" · offline"}</p>
  ${CLOUD.lastError?`<p class="small" style="color:var(--red);margin:0">${esc(CLOUD.lastError)}</p>`:""}
  <button type="button" class="btn" id="syncnow">Sync now</button>
  <p class="small muted" style="margin:0">Signed in as ${esc(CLOUD.email())}</p>
  <button type="button" class="btn" id="signout" style="color:var(--red);border-color:var(--red)">Sign out</button>
  <button type="button" class="linkbtn small" id="delacct" style="color:var(--red);margin-top:6px">Delete my account…</button></div>`};
R.blocked=()=>{bar("Blocked users",{back:true,sub:"Their posts are hidden for you"});tab("profile");const l=blockList();
  return `<div class="pad">${l.length?`<div class="list card">${l.map(b=>`<div class="mrow" style="align-items:center"><span class="tx"><div class="n">@${esc(b.handle||"member")}</div></span><button type="button" class="btn sm" data-unblock="${esc(b.id||"")}" data-uh="${esc(b.handle||"")}">Unblock</button></div>`).join("")}</div>`:'<p class="legend">You haven\'t blocked anyone. Use “Block” on a shared sled, listing, photo post or comment to hide that member\'s posts.</p>'}</div>`};
R.reports=()=>{bar("Reports",{back:true,sub:"Admin · open reports"});tab("profile");
  if(!CLOUD||CLOUD.realRole()!=="admin")return `<div class="pad"><p class="legend">Only the Sled Finder admin can see reports.</p></div>`;
  const path={sled:"#/sled/c",listing:"#/listing/c",photo:"#/photopost/c"};
  CLOUD.openReports().then(res=>{const el=$("#replist");if(!el)return;
    if(!res.ok){el.innerHTML=`<p class="legend">${res.missing?"Reports aren't set up on the server yet (run docs/migrations/2026-11-26-report-block.sql). Reports still arrive through the feedback form.":"Couldn't load reports: "+esc(res.error||"")}</p>`;return}
    el.innerHTML=res.rows.length?res.rows.map(r=>`<article class="card" style="padding:12px;margin:0 0 10px"><b>${esc((REPORT_REASONS.find(x=>x[0]===r.reason)||[0,r.reason])[1])}</b> · ${esc(UGC_LABEL[r.kind]||r.kind)} by @${esc(r.target_handle||"member")}<div class="small muted">${esc(new Date(r.created_at).toLocaleString())}</div>${r.details?`<p class="small">${esc(r.details)}</p>`:""}${path[r.kind]?`<a class="small" href="${path[r.kind]}${esc(r.target_id)}">Open the ${esc(UGC_LABEL[r.kind])} ›</a>`:""}<div class="row2" style="margin-top:8px"><button type="button" class="btn sm" data-mod="dismiss" data-rep="${esc(r.id)}">Dismiss</button><button type="button" class="btn sm solid" data-mod="hide" data-rep="${esc(r.id)}" style="background:var(--red);border-color:var(--red)">Hide for everyone</button></div></article>`).join(""):'<p class="legend">No open reports.</p>';
    bindModeration()});
  return `<div class="pad" id="replist"><p class="muted">Loading…</p></div>`};
function liveUpgrade(reason){bar(window.APP_NAME+" Premium",{back:true,sub:isIosApp()?"":"$15 per year"});tab("");
  const r=CLOUD.realRole(),signedIn=!!CLOUD.user,usePortal=signedIn&&CLOUD.hasOpenSubscription();
  if(isIosApp()&&r!=="premium"&&r!=="admin"){setTimeout(()=>{const b=$("#refreshP");if(b)b.onclick=async()=>{b.disabled=true;await CLOUD.loadProfile();await CLOUD.syncNow();toast(premium()?"Premium is on.":"Not showing yet. Give it a minute and try again.",4000);route()}});
    return `<div class="pad" style="text-align:center"><p style="font-family:var(--serif);font-size:1.4rem;margin:20px 0 6px">Sled Finder Premium</p><p class="small muted">${esc(signedIn?memberLine():"Not signed in")}</p>${typeof reason==="string"?`<p class="small">${esc(reason)}</p>`:""}<div style="display:flex;flex-direction:column;gap:10px;margin-top:14px">${twaPremiumHtml(signedIn)}<a class="btn" style="border:0" href="#/home">Back to Home</a></div></div>`}
  if(r==="premium"||r==="admin")return `<div class="pad" style="text-align:center"><p style="font-family:var(--serif);font-size:1.6rem;margin:20px 0 6px">${r==="admin"?"Admin (Sled Finder)":"You're a Premium member"}</p><p class="small muted">${esc(memberLine())}</p><div style="display:flex;flex-direction:column;gap:10px;margin-top:18px"><a class="btn pine" href="#/makers">Browse all ${MAKERS.length} makers</a><a class="btn" href="#/ticket">Museum ticket</a><a class="btn" href="#/account">Account &amp; membership</a></div></div>`;
  const payCta=usePortal?`<button type="button" class="btn gold" id="joinP">Update payment or manage membership</button>`:`<button type="button" class="btn gold" id="joinP">${r==="lapsed"?"Renew membership · $15/yr":"Join Premium · $15/yr"}</button>`;
  const cta=isAndroidTwa()?twaPremiumHtml(signedIn):(!signedIn?`<a class="btn gold" href="#/account">Sign in to join · $15/yr</a>`:(CLOUD.paymentsOn()?`${payCta}<p class="small muted" style="text-align:center">Secure checkout by Stripe. Back in the app, tap “I've paid, refresh” if Premium doesn't switch on by itself.</p><button type="button" class="btn" id="refreshP">I've paid, refresh</button>`:`<button class="btn gold" disabled>Memberships open soon</button>`));
  setTimeout(()=>{const b=$("#refreshP");if(b)b.onclick=async()=>{b.disabled=true;await CLOUD.loadProfile();await CLOUD.syncNow();toast(premium()?"Premium is on. Thank you!":"Not showing yet. Give it a minute and try again.",4000);route()};const j=$("#joinP");if(j)j.onclick=()=>openStripeUrl(j,usePortal?"portal":"checkout")});
  return `<div class="pw-hero"><p class="eyebrow" style="color:#e7b7a5">${esc(window.APP_NAME)} Premium</p><h1>${r==="lapsed"?"Welcome back. Renew to bring your posts back.":"Post, see and sell sleds. All ${MAKERS.length} makers."}</h1><p>${esc(typeof reason==="string"?reason:(r==="lapsed"?lapsedText(allSleds().filter(isOwn).length):"Your research library and community for antique sleds."))}</p></div>
  <div class="price"><div><div class="small muted">Yearly · renews automatically</div><b>$15.00 / year</b></div></div>
  <div class="pad">${cta}<a class="btn" style="margin-top:10px;border:0" href="#/home">Not now</a></div>
  <p class="fine">The membership renews each year until you cancel. You can cancel any time from Account → Manage membership; it stays active until the end of the year you paid for. If a membership lapses, your posts stay in Sled Finder and come back when you renew. See the <a href="#/terms">Terms &amp; Community Guidelines (draft)</a>.</p>`}
function chicagoDate(iso){try{return new Date(iso).toLocaleDateString("en-US",{month:"long",day:"numeric",year:"numeric",timeZone:"America/Chicago"})}catch(e){return ""}}
function ticketName(){if(CLOUD&&CLOUD.user){const n=CLOUD.displayName&&CLOUD.displayName();return n||("@"+me())}return isAdmin()?"Jonathan Spangler":"Sample Member"}
function ticketSince(){if(CLOUD&&CLOUD.memberSince&&CLOUD.memberSince())return chicagoDate(CLOUD.memberSince());return "November 21, 2026"}
function ticketUntil(){const p=CLOUD&&CLOUD.profile;if(p&&p.premium_until)return chicagoDate(p.premium_until);if(CLOUD&&isAdmin()&&!(p&&p.premium_until))return "Museum staff";return "November 21, 2027"}
function ticketId(){if(CLOUD&&CLOUD.memberId&&CLOUD.memberId())return CLOUD.memberId();return isAdmin()?"SF-ADMIN":"SF-DEMO-P"}
R.ticket=()=>{bar("Museum Ticket",{back:true,sub:"Rosebud Sled Museum"});tab("profile");
  if(!premium())return gate(lapsed()?"Membership lapsed":"The museum ticket is for members",lapsed()?"Renew to show your admission ticket at the museum.":"Paid members get a museum admission ticket to show at the door. Free and lapsed members can join or renew to unlock it.");
  const name=ticketName(),needName=CLOUD&&CLOUD.user&&!(CLOUD.displayName&&CLOUD.displayName());
  return `<div class="ticket-wrap">
    <div class="ticket" id="museumTicket">
      <div class="ticket-stub"><div class="ticket-admit">ADMIT</div><div class="ticket-stub-id">${esc(ticketId())}</div></div>
      <div class="ticket-body">
        <p class="eyebrow">Rosebud Sled Museum · Schaumburg</p>
        <h1>Rosebud Sled Museum — Member Admission</h1>
        <p class="ticket-name">${esc(name)}${!CLOUD?' <span class="sample-tag">Example</span>':""}</p>
        <dl class="ticket-meta">
          <div><dt>Member since</dt><dd>${esc(ticketSince())}</dd></div>
          <div><dt>Valid through</dt><dd>${esc(ticketUntil())}</dd></div>
          <div><dt>Member ID</dt><dd>${esc(ticketId())}</dd></div>
        </dl>
        <p class="ticket-fine">Present this ticket at the museum. Open by appointment. Location: Schaumburg, Illinois.</p>
      </div>
    </div>
  </div>
  ${needName?`<div class="pad"><p class="legend">Add the name you want on the ticket so staff can match it at the door.</p><form class="form" id="tnamef"><label>Name on ticket<input name="display_name" maxlength="80" placeholder="Your name" value="${esc((CLOUD.displayName&&CLOUD.displayName())||"")}"></label><button class="btn pine" type="submit">Save name</button></form></div>`:`<p class="legend">Show this screen at the door. ${CLOUD?"":"This is a demo ticket for the mockup."} No street address is printed — only Schaumburg.</p>${CLOUD?`<p class="legend"><a href="#/account">Update the name on your ticket</a></p>`:""}`}
  <div class="pad" style="padding-top:0"><a class="btn" href="https://rosebudsledmuseum.com/" target="_blank" rel="noopener">Rosebud Sled Museum website ↗</a></div>`;
};

R.photos=()=>{bar("Community photos",{back:true,sub:premium()?"Members' photo posts":"Members only",act:premium()?'<a class="act" href="#/addphoto" aria-label="Post photos">＋</a>':""});tab("home");
  if(!premium())return gate(lapsed()?"Membership lapsed":"Community photos are for members",lapsed()?lapsedText(userPhotos().length)+" Renew to post and see community photos again.":"Paid members can post photos with a caption, and comment on others' posts. Free and lapsed members can join or renew to take part.");
  const posts=allPhotoPosts().slice().sort((a,b)=>(b.created||b.updatedAt||0)-(a.created||a.updatedAt||0));
  return `<div class="pad" style="padding-bottom:4px"><a class="btn solid" href="#/addphoto">＋ Post photos</a></div>
  <p class="legend">Share photos from your collection with a caption. Other members can comment, and can add photos to a comment too. JPEG, PNG or WebP, about 2 MB each.</p>
  <div class="feed">${posts.map(p=>`<article class="card post"><a href="#/photopost/${p.id}"><div class="ph" style="background-image:url('${p.img}')">${p.imgs&&p.imgs.length>1?`<span class="pcount">▣ ${p.imgs.length}</span>`:""}</div></a>
    <div class="meta"><div class="who"><span class="av">${initials(p.user||"")}</span>@${esc(p.user||"member")}${sampleTag(p)}</div>
    <a href="#/photopost/${p.id}" style="text-decoration:none"><div class="t">${esc((p.caption||"Photo post").slice(0,80))}</div></a>
    <div class="m">${commentsOn("photo_post",p.id).length} comment${commentsOn("photo_post",p.id).length===1?"":"s"}</div></div></article>`).join("")||'<p class="legend">No photo posts yet. Be the first.</p>'}</div>`;
};
R.addphoto=()=>{if(!premium()){bar("Post photos",{sub:"Members only"});tab("home");return gate(lapsed()?"Membership lapsed":"Posting photos is for members",lapsed()?lapsedText(userPhotos().length)+" Renew to post again.":"Paid members can post photos with a caption for the community gallery.")}
  bar("Post photos",{back:true,sub:"Community gallery"});tab("home");
  setTimeout(()=>{const getPics=picker("phpk",[],["images/ff-flexy-racer-200.jpg","images/collection-pictorial-deck-photos-p31.jpg","images/collection-red-swirl-deck-photos-p28.jpg","images/sherwood-bros-sled-top-owner-horizontal.jpg"]);
    $("#phf").onsubmit=async e=>{e.preventDefault();const btn=e.target.querySelector("button[type=submit]");if(btn.disabled)return;btn.disabled=true;try{const pics=getPics();if(!pics.length){toast("Please add at least one photo");return}const caption=String(new FormData(e.target).get("caption")||"").trim();
      const imgs=await storePics(pics);const x={id:"ph"+Date.now(),user:me(),userAdded:true,mine:true,caption,imgs,img:imgs[0],created:Date.now()};await lsSave(()=>addPhoto(x));toast("Photo post published");location.hash="#/photopost/"+x.id}catch(err){saveErr(err)}finally{btn.disabled=false}}});
  return `<form class="form" id="phf">${pickerHTML("phpk",true)}
  <label>Caption / comment<textarea name="caption" rows="4" maxlength="2000" placeholder="What's in these photos?"></textarea></label>
  <p class="legend" style="margin:0;padding:0">JPEG, PNG or WebP. Keep each photo under 2 MB. The first photo is the cover.</p>
  ${ackHTML()}
  <button class="btn solid" type="submit">Post to the gallery</button></form>`;
};
R.photopost=id=>{const p=allPhotoPosts().find(x=>String(x.id)===String(id));if(!p)return R.photos();
  if(!premium()&&!isOwn(p)){bar("Community photos",{back:true});tab("home");return gate("Community photos are for members","Paid members can view and comment on community photo posts.")}
  if(!premium()&&isOwn(p)&&lapsed()){bar("Community photos",{back:true});tab("home");return gate("Membership lapsed",lapsedText(userPhotos().length))}
  bar("Photo post",{back:true,sub:"@"+(p.user||"member")});tab("home");
  return `${gallery(p.imgs,false)}
  <div class="title-block"><h1>${esc(p.caption||"Photo post")}</h1><div class="small muted" style="margin-top:4px">@${esc(p.user||"member")}${sampleTag(p)}</div>${editedNote(p)}${modBar("photo",p)}</div>
  <div style="padding:16px">${canEdit(p)?`<div class="row2"><button class="btn" data-del="${p.id}" data-kind="photo" style="color:var(--red);border-color:var(--red)">Delete</button></div>`:""}</div>
  ${commentBlock("photo_post",p.id)}`;
};

R.events=()=>{bar("Upcoming Events",{back:true,sub:"Rosebud Sled Museum"});tab("events");
  const src=window.EVENTS_SOURCE||"https://rosebudsledmuseum.com/#upcoming";
  setTimeout(()=>{const url=window.EVENTS_JSON;if(!url)return;fetch(url,{mode:"cors"}).then(r=>r.ok?r.json():null).then(j=>{if(!j||!Array.isArray(j.events)||!j.events.length)return;window.MUSEUM_EVENTS=j.events;if(j.lede)window.EVENTS_LEDE=j.lede;if(/^#\/events/.test(location.hash||""))route()}).catch(()=>{})},0);
  const ev=window.MUSEUM_EVENTS||[], lede=window.EVENTS_LEDE||"";
  return `<p class="legend">These are the upcoming talks and displays listed on the Rosebud Sled Museum website. Each event links back to that page. This list is a copy of the site's Upcoming Talks &amp; Displays section and should stay in sync with it.</p>
  ${lede?`<p class="legend" style="margin-top:0">${esc(lede)}</p>`:""}
  <div class="event-list">${ev.map(e=>`<article class="card event-card-app">
    <p class="eyebrow">${esc(e.kicker||"Event")}</p>
    <h3>${esc(e.title)}</h3>
    <p class="event-place">${esc(e.place||"")}</p>
    <p>${esc(e.detail||"")}</p>
    <a class="btn pine" href="${esc(e.url||src)}" target="_blank" rel="noopener">View on rosebudsledmuseum.com ↗</a>
  </article>`).join("")||'<p class="legend">No upcoming events are listed right now. See the museum website for the latest.</p>'}</div>
  <div class="pad"><a class="btn" href="${esc(src)}" target="_blank" rel="noopener">All upcoming events on the website ↗</a></div>`;
};

function restoreChrome(force){
  const focused=document.activeElement&&/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
  if(!focused||force){
    try{window.scrollTo(0,0)}catch(e){}
    const r=document.documentElement,b=document.body;
    if(r){r.scrollLeft=0;r.style.overflow=""}
    if(b){b.scrollLeft=0;b.style.overflow="";b.style.position="";b.style.top="";b.style.left="";b.style.width="";b.style.height=""}
  }
  const tb=document.getElementById("tabbar");
  if(tb){tb.hidden=false;tb.style.display="";tb.style.visibility="";tb.style.pointerEvents=""}
  const v=document.getElementById("view");
  if(v){if(!v.style.overflowY||v.style.overflowY==="hidden")v.style.overflowY="auto";v.style.overflowX="hidden"}
  const phone=document.querySelector(".phone");
  if(phone&&window.matchMedia("(max-width:760px)").matches&&window.visualViewport){
    phone.style.height=Math.max(1,Math.round(window.visualViewport.height))+"px";
  }else if(phone){phone.style.height=""}
}
window.SF_restoreChrome=restoreChrome;
function route(){
  closeSheet();
  const h=(location.hash||"#/home").slice(2).split("/");if(isIosApp()&&IOS_HIDDEN_ROUTES.includes(h[0])){location.replace("#/database");return}const fn=R[h[0]]||R.home;
  $("#view").innerHTML=iosSafe(fn(h.length>2?h.slice(1).join(","):h[1]));$("#view").scrollTop=0;bindLikes();bindGalleries();bindComments();bindModeration();restoreChrome(true);
  const c=$("#cancelP");if(c)c.onclick=()=>{setRole("free");toast("Back to Free");route()};
  const rs=$("#roleSel");if(rs){rs.value=role();rs.onchange=()=>{setRole(rs.value);toast("Demo role: "+ROLES[rs.value]);route()}}
  const tn=$("#tnamef");if(tn)tn.onsubmit=async e=>{e.preventDefault();try{await CLOUD.setDisplayName(new FormData(tn).get("display_name"));toast("Name saved");route()}catch(err){toast(err.message,5000)}};
  document.querySelectorAll("[data-del]").forEach(b=>b.onclick=()=>{const kind=b.dataset.kind;const it=kind==="listing"?allListings().find(x=>x.id==b.dataset.del):kind==="photo"?allPhotoPosts().find(x=>x.id==b.dataset.del):allSleds().find(x=>x.id==b.dataset.del);if(!(kind==="listing"?canEditListing(it):canEdit(it)))return;if(!confirm("Delete this "+kind+"?"))return;
    if(kind==="listing"){deleteListing(b.dataset.del);toast("Listing deleted");location.hash="#/sale"}
    else if(kind==="photo"){deletePhoto(b.dataset.del);toast("Photo post deleted");location.hash="#/photos"}
    else{deleteSled(b.dataset.del);toast("Sled deleted");location.hash=isOwn(it)?"#/collection":"#/home"}});
}
window.addEventListener("hashchange",route);
if(window.visualViewport){
  const onVV=()=>restoreChrome(false);
  window.visualViewport.addEventListener("resize",onVV);
  window.visualViewport.addEventListener("scroll",onVV);
}
window.addEventListener("focusout",()=>setTimeout(()=>restoreChrome(true),300));
window.addEventListener("orientationchange",()=>setTimeout(()=>restoreChrome(true),300));
document.addEventListener("click",e=>{const t=e.target.closest("[data-soon]");if(t){e.preventDefault();toast("Coming in the real app")}});
const TOUR=[
 {h:"#/home",t:"Welcome to Sled Finder",b:"A quick look around. Tap “Viewing as” at the top any time to see the app as Free, Premium, Lapsed or Admin."},
 {h:"#/identify",t:"Photo ID (Preview)",b:"Snap or upload a sled photo. This preview is still in development; results are sample matches, not an analysis of your photo. Tap “Use a sample photo”, then Identify."},
 {h:"#/maker/1",t:"Maker pages",b:"Each of the ${MAKERS.length} makers has a page: where and when they worked, models, photos and history. Some makers are free; the rest are Premium."},
 {h:"#/map",t:"Sled Picker Map",b:"Where sleds were found, coloured by maker, across the US, Canada, the UK and Ireland. Town level only, never an address. Members can pan, zoom and filter."},
 {h:"#/sale",t:"Sleds for Sale",b:"Signed-in members, including free members, can browse sleds for sale and post their own listings. You need to sign in first."},
 {h:"#/events",t:"Upcoming Events",b:"Talks and displays from the Rosebud Sled Museum website, with a link back to that page."},
 {h:"#/ticket",t:"Museum ticket",b:"Paid members can show a museum admission ticket at the door. It lists your name, member since, valid-through date and member ID."}];
let tourI=-1;
function tourShow(){let o=$("#tour");if(tourI<0||tourI>=TOUR.length){if(o)o.remove();tourI=-1;return}
  if(!o){o=document.createElement("div");o.id="tour";o.className="tour";document.querySelector(".screen").appendChild(o)}
  const st=TOUR[tourI];o.innerHTML=`<div class="tour-card"><div class="small muted">Tour · ${tourI+1} of ${TOUR.length}</div><b>${esc(st.t)}</b><p>${esc(st.b)}</p><div class="row2"><button type="button" class="btn" id="tourSkip">Skip</button><button type="button" class="btn solid" id="tourNext">${tourI===TOUR.length-1?"Done":"Next"}</button></div></div>`;
  $("#tourSkip").onclick=()=>{tourI=-1;tourShow()};$("#tourNext").onclick=()=>{tourI++;if(tourI<TOUR.length)location.hash=TOUR[tourI].h;tourShow()};
  if(location.hash!==st.h)location.hash=st.h}
window.startTour=()=>{tourI=0;tourShow()};
document.addEventListener("invalid",e=>{const t=e.target,l=t.closest("label");toast(t.name==="ack"?"Please tick the agreement box to save.":"Please fill in: "+(l?(l.childNodes[0].textContent||"").replace("*","").trim()||t.name:t.name),4000)},true);
$("#resetDemo").onclick=()=>{["premium","role","sleds","liked","lastq","edits","deleted","listings","ledits","ldeleted","idDraft","photoPosts","pedits","pdeleted","comments","cdeleted"].forEach(k=>localStorage.removeItem("svc_"+k));location.hash="#/home";route();toast("Demo reset")};
window.SFApp={phURL};
// Live mode: re-draw when the account or synced data changes, but never while someone is typing in a form.
const NO_LIVE_REDRAW=["add","edit","sell","editlisting","suggest","identify","addphoto"];
if(CLOUD){CLOUD.onChange(()=>{const a=document.activeElement;if(a&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)&&a.closest("#view"))return;if(NO_LIVE_REDRAW.includes((location.hash||"#/home").slice(2).split("/")[0]))return;const rs1=$("#roleSel");if(rs1)rs1.closest("p").style.display=canViewAs()?"":"none";if(PH.ready)route()});
  const sn=document.querySelector(".side-note .eyebrow");if(sn)sn.textContent="From the Rosebud Sled Museum";
  const rd=$("#resetDemo");if(rd)rd.parentNode.style.display="none";
  const rs0=$("#roleSel");if(rs0&&!canViewAs())rs0.closest("p").style.display="none"}
Promise.race([phOpen(),new Promise(r=>setTimeout(()=>r(null),3000))]).then(async db=>{PH.db=db;if(db)await phLoadAll(db);PH.ready=true;route();if(CLOUD)CLOUD.init().catch(e=>console.error("cloud init",e))});
})();
