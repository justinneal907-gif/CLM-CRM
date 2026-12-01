/* CLM CRM: open a model's photo folder from the Model Photo Gallery folder on this computer.
 *
 * Browsers cannot open a typed path such as C:\Users\...\Model Photo Gallery. Instead the
 * user connects that folder once (Chrome or Edge, File System Access API). The handle is
 * remembered in this browser, and any photo upload button marked with data-clm-folder opens
 * a picker showing the photos from the matching model subfolder. Folder names can be a first
 * name or a full name; matching is described in scoreFolder().
 *
 * Nothing leaves the computer here. Chosen photos are handed to the existing upload handlers
 * by filling the original <input type="file"> and firing its change event.
 */
(function(){
'use strict';
if(window.CLMFolderGallery)return;

const HANDLE_DB='clm-folder-access',HANDLE_STORE='handles',ROOT_KEY='model-photo-gallery';
const CHOICE_KEY='clm.galleryFolderChoice.v1';
const IMAGE_RE=/\.(jpe?g|png|webp|gif|avif|bmp)$/i;
const NOISE=new Set(['photos','photo','gallery','pictures','images','portfolio','pics','folder']);
const supported=()=>typeof window.showDirectoryPicker==='function';

/* ---------- name matching ---------- */
function norm(s){return String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim()}
function folderTokens(name){const t=norm(name).split(' ').filter(Boolean);const kept=t.filter(x=>!NOISE.has(x));return kept.length?kept:t}
function modelNames(m){
  const names=new Set([m.name]);
  let aliases={};try{aliases=typeof MODEL_NAME_ALIASES!=='undefined'?MODEL_NAME_ALIASES:{}}catch{}
  if(aliases[m.name])names.add(aliases[m.name]);
  for(const [full,short] of Object.entries(aliases))if(short===m.name||full===m.name){names.add(full);names.add(short)}
  return [...names].filter(Boolean).map(n=>norm(n).split(' ').filter(Boolean));
}
function idTail(m,k){const t=String(m.id||'').toLowerCase().split('-').filter(Boolean);return t.length>k?t.slice(-k):[]}
function sameSet(a,b){return a.length===b.length&&a.every(x=>b.includes(x))}
function contains(a,b){if(!b.length||b.length>a.length)return false;for(let i=0;i+b.length<=a.length;i++)if(b.every((x,j)=>a[i+j]===x))return true;return false}
/* 100 exact, 95 full name from the model id, 90 same words in another order,
   80 folder has extra words around the name, 70 folder is only part of the name (first name,
   or the name without a title such as Dr.). */
function scoreFolder(folderName,m){
  const F=folderTokens(folderName);if(!F.length)return 0;
  let best=0;
  for(const N of modelNames(m)){
    if(!N.length)continue;
    if(N.join(' ')===F.join(' '))best=Math.max(best,100);
    else if(sameSet(N,F))best=Math.max(best,90);
    else if(contains(F,N))best=Math.max(best,80);
    else if(contains(N,F))best=Math.max(best,70);
  }
  const tail=idTail(m,F.length);
  if(tail.length&&tail.join(' ')===F.join(' ')&&F.length>=1)best=Math.max(best,F.length>1?95:75);
  return best;
}
function allModels(){try{return Array.isArray(db?.models)?db.models:[]}catch{return[]}}
function matchFolders(folderNames,model){
  const scored=folderNames.map(name=>({name,score:scoreFolder(name,model)})).filter(x=>x.score>0);
  const others=allModels().filter(o=>o.id!==model.id);
  // A partial match (first name only, or extra words) belongs to this model only when no other
  // model matches that folder as well or better; otherwise the user is asked.
  const mine=scored.filter(x=>x.score>=90||!others.some(o=>scoreFolder(x.name,o)>=x.score));
  mine.sort((a,b)=>b.score-a.score||a.name.localeCompare(b.name));
  return mine;
}
function pickAuto(matches){
  if(!matches.length)return null;
  const top=matches[0].score,tied=matches.filter(x=>x.score===top);
  return tied.length===1?tied[0].name:null;
}

/* ---------- handle storage ---------- */
function openHandleDb(){return new Promise((res,rej)=>{const r=indexedDB.open(HANDLE_DB,1);r.onupgradeneeded=()=>r.result.createObjectStore(HANDLE_STORE);r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)})}
async function loadRoot(){try{const d=await openHandleDb();return await new Promise((res,rej)=>{const q=d.transaction(HANDLE_STORE).objectStore(HANDLE_STORE).get(ROOT_KEY);q.onsuccess=()=>{d.close();res(q.result||null)};q.onerror=()=>{d.close();rej(q.error)}})}catch{return null}}
async function saveRoot(handle){const d=await openHandleDb();await new Promise((res,rej)=>{const tx=d.transaction(HANDLE_STORE,'readwrite');tx.objectStore(HANDLE_STORE).put(handle,ROOT_KEY);tx.oncomplete=()=>{d.close();res()};tx.onerror=tx.onabort=()=>{d.close();rej(tx.error)}})}
function readChoices(){try{return JSON.parse(localStorage.getItem(CHOICE_KEY)||'{}')||{}}catch{return{}}}
function writeChoice(modelId,folder){try{const c=readChoices();if(folder)c[modelId]=folder;else delete c[modelId];localStorage.setItem(CHOICE_KEY,JSON.stringify(c))}catch{}}

/* ---------- folder reading ---------- */
async function listSubfolders(root){const out=[];for await(const [name,h] of root.entries())if(h.kind==='directory')out.push(name);return out.sort((a,b)=>a.localeCompare(b,undefined,{numeric:true,sensitivity:'base'}))}
async function listPhotos(dir){
  const out=[];
  async function walk(d,prefix,depth){
    for await(const [name,h] of d.entries()){
      if(h.kind==='file'&&IMAGE_RE.test(name))out.push({label:prefix+name,handle:h});
      else if(h.kind==='directory'&&depth<1&&!name.startsWith('.'))await walk(h,prefix+name+'/',depth+1);
    }
  }
  await walk(dir,'',0);
  return out.sort((a,b)=>a.label.localeCompare(b.label,undefined,{numeric:true,sensitivity:'base'}));
}

/* ---------- dialog ---------- */
let dialog,urls=[];
function esc(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function ensureDialog(){
  if(dialog)return dialog;
  const style=document.createElement('style');
  style.textContent='#clmFolderGalleryDialog{width:min(940px,96vw);max-height:92vh;border:1px solid #d8d8d8;border-radius:10px;padding:16px;overflow:auto}#clmFolderGalleryDialog::backdrop{background:rgba(0,0,0,.4)}.clm-fg-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:10px;margin:12px 0}.clm-fg-card{border:2px solid #ddd;border-radius:8px;padding:4px;cursor:pointer;background:#fff;text-align:left}.clm-fg-card.on{border-color:#111;background:#f2f2f2}.clm-fg-card img{display:block;width:100%;height:150px;object-fit:cover;border-radius:5px;background:#eee}.clm-fg-card span{display:block;font-size:11px;margin-top:4px;word-break:break-all}.clm-fg-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:10px}';
  document.head.appendChild(style);
  dialog=document.createElement('dialog');dialog.id='clmFolderGalleryDialog';
  dialog.addEventListener('close',()=>{urls.forEach(u=>URL.revokeObjectURL(u));urls=[]});
  document.body.appendChild(dialog);return dialog;
}
function closeDialog(){if(dialog?.open)dialog.close()}

async function open(input){
  const model=allModels().find(m=>m.id===(input.dataset.clmModelId||document.querySelector('#galleryModel')?.value));
  const d=ensureDialog();
  const ctx={input,model,multiple:input.multiple,root:null};
  d.innerHTML='<p>Opening folder…</p>';
  if(!d.open)d.showModal();
  ctx.root=await loadRoot();
  await showFolder(ctx);
}

function nativeBrowse(ctx){closeDialog();ctx.input.dataset.clmNative='1';ctx.input.click()}

async function showFolder(ctx){
  const d=dialog,{model}=ctx;
  const title=model?esc(model.name):'this model';
  if(!ctx.root){
    d.innerHTML='<h3 style="margin-top:0">Connect your Model Photo Gallery folder</h3><p>One time only. In the window that opens, choose the <b>Model Photo Gallery</b> folder (inside Downloads). Each model\'s photos should be in a subfolder named after her. Photos stay on this computer until you add them.</p><div class="clm-fg-row"><button class="btn primary" type="button" id="clmFgConnect">Select Model Photo Gallery folder</button><button class="btn" type="button" id="clmFgNative">Browse files instead</button><button class="btn" type="button" id="clmFgCancel">Cancel</button></div><div id="clmFgMsg" class="muted tiny" style="margin-top:8px"></div>';
    d.querySelector('#clmFgConnect').onclick=()=>connectFolder(ctx);
    d.querySelector('#clmFgNative').onclick=()=>nativeBrowse(ctx);
    d.querySelector('#clmFgCancel').onclick=closeDialog;
    return;
  }
  let perm='prompt';try{perm=await ctx.root.queryPermission({mode:'read'})}catch{}
  if(perm!=='granted'){
    d.innerHTML='<h3 style="margin-top:0">Allow access to Model Photo Gallery</h3><p>Chrome needs your OK to read <b>'+esc(ctx.root.name)+'</b> again. Choose "Allow on every visit" if Chrome offers it.</p><div class="clm-fg-row"><button class="btn primary" type="button" id="clmFgAllow">Allow access</button><button class="btn" type="button" id="clmFgChange">Choose a different folder</button><button class="btn" type="button" id="clmFgNative">Browse files instead</button><button class="btn" type="button" id="clmFgCancel">Cancel</button></div><div id="clmFgMsg" class="muted tiny" style="margin-top:8px"></div>';
    d.querySelector('#clmFgAllow').onclick=async()=>{try{const r=await ctx.root.requestPermission({mode:'read'});if(r==='granted')return showFolder(ctx);d.querySelector('#clmFgMsg').textContent='Access was not allowed.'}catch(err){d.querySelector('#clmFgMsg').textContent='Could not get access: '+(err.message||err)}};
    d.querySelector('#clmFgChange').onclick=()=>connectFolder(ctx);
    d.querySelector('#clmFgNative').onclick=()=>nativeBrowse(ctx);
    d.querySelector('#clmFgCancel').onclick=closeDialog;
    return;
  }
  let folders;
  try{folders=await listSubfolders(ctx.root)}
  catch(err){
    d.innerHTML='<p>Could not read the folder ('+esc(err.message||err)+'). It may have been moved or renamed.</p><div class="clm-fg-row"><button class="btn primary" type="button" id="clmFgChange">Choose the folder again</button><button class="btn" type="button" id="clmFgNative">Browse files instead</button></div>';
    d.querySelector('#clmFgChange').onclick=()=>connectFolder(ctx);d.querySelector('#clmFgNative').onclick=()=>nativeBrowse(ctx);return;
  }
  const saved=model?readChoices()[model.id]:'';
  const matches=model?matchFolders(folders,model):[];
  let chosen=saved&&folders.includes(saved)?saved:pickAuto(matches);
  if(!chosen){return showChooser(ctx,folders,matches)}
  return showPhotos(ctx,folders,matches,chosen);
}

async function connectFolder(ctx){
  try{
    const handle=await window.showDirectoryPicker({id:'clm-model-gallery',mode:'read',startIn:'downloads'});
    await saveRoot(handle);ctx.root=handle;await showFolder(ctx);
  }catch(err){
    if(err&&err.name==='AbortError')return;
    const m=dialog.querySelector('#clmFgMsg');if(m)m.textContent='Could not open that folder: '+(err.message||err)+'. Pick the Model Photo Gallery folder itself, not Downloads.';
  }
}

function showChooser(ctx,folders,matches){
  const d=dialog,{model}=ctx;
  const suggested=matches.map(x=>x.name);
  const rest=folders.filter(f=>!suggested.includes(f));
  const opt=f=>'<option value="'+esc(f)+'">'+esc(f)+'</option>';
  d.innerHTML='<h3 style="margin-top:0">Which folder is '+esc(model?model.name:'this model')+'?</h3><p class="muted">'+(matches.length>1?'More than one folder looks right. Pick the one you want; the CRM will remember it.':'No folder matched this name exactly. Pick it from the list; the CRM will remember it.')+'</p><select id="clmFgSelect" style="width:100%;max-width:420px">'+(suggested.length?'<optgroup label="Likely matches">'+suggested.map(opt).join('')+'</optgroup>':'')+'<optgroup label="All folders">'+rest.map(opt).join('')+'</optgroup></select><div class="clm-fg-row"><button class="btn primary" type="button" id="clmFgUse">Open folder</button><button class="btn" type="button" id="clmFgChange">Change Model Photo Gallery folder</button><button class="btn" type="button" id="clmFgNative">Browse files instead</button><button class="btn" type="button" id="clmFgCancel">Cancel</button></div>';
  d.querySelector('#clmFgUse').onclick=()=>{const f=d.querySelector('#clmFgSelect').value;if(!f)return;if(model)writeChoice(model.id,f);showPhotos(ctx,folders,matches,f)};
  d.querySelector('#clmFgChange').onclick=()=>connectFolder(ctx);
  d.querySelector('#clmFgNative').onclick=()=>nativeBrowse(ctx);
  d.querySelector('#clmFgCancel').onclick=closeDialog;
}

async function showPhotos(ctx,folders,matches,folderName){
  const d=dialog,{model}=ctx;
  d.innerHTML='<p>Loading photos from <b>'+esc(folderName)+'</b>…</p>';
  let photos=[];
  try{const dir=await ctx.root.getDirectoryHandle(folderName);photos=await listPhotos(dir)}
  catch(err){d.innerHTML='<p>Could not read "'+esc(folderName)+'" ('+esc(err.message||err)+').</p><div class="clm-fg-row"><button class="btn" type="button" id="clmFgOther">Choose another folder</button></div>';d.querySelector('#clmFgOther').onclick=()=>showChooser(ctx,folders,matches);return}
  urls.forEach(u=>URL.revokeObjectURL(u));urls=[];
  const selected=new Set();
  d.innerHTML='<h3 style="margin-top:0">'+esc(model?model.name:'Photos')+'<span class="muted" style="font-weight:400;font-size:13px"> · folder: '+esc(folderName)+' · '+photos.length+' photo'+(photos.length===1?'':'s')+'</span></h3><div class="clm-fg-row"><button class="btn" type="button" id="clmFgAll"'+(ctx.multiple?'':' hidden')+'>Select all</button><button class="btn" type="button" id="clmFgNone"'+(ctx.multiple?'':' hidden')+'>Clear</button><button class="btn" type="button" id="clmFgOther">Wrong folder?</button><span id="clmFgCount" class="muted"></span></div><div class="clm-fg-grid" id="clmFgGrid"></div><div class="clm-fg-row"><button class="btn primary" type="button" id="clmFgUse" disabled>Use selected photos</button><button class="btn" type="button" id="clmFgNative">Browse files instead</button><button class="btn" type="button" id="clmFgCancel">Cancel</button></div><div id="clmFgMsg" class="muted tiny" style="margin-top:8px"></div>';
  const grid=d.querySelector('#clmFgGrid'),count=d.querySelector('#clmFgCount'),use=d.querySelector('#clmFgUse');
  const refresh=()=>{count.textContent=selected.size?selected.size+' selected':'';use.disabled=!selected.size;use.textContent=selected.size?'Use '+selected.size+' selected photo'+(selected.size===1?'':'s'):'Use selected photos';grid.querySelectorAll('.clm-fg-card').forEach(c=>c.classList.toggle('on',selected.has(Number(c.dataset.i))))};
  if(!photos.length)grid.innerHTML='<p class="muted">No photos found in this folder.</p>';
  photos.forEach((p,i)=>{
    const card=document.createElement('button');card.type='button';card.className='clm-fg-card';card.dataset.i=i;
    const img=document.createElement('img');img.loading='lazy';img.decoding='async';img.alt=p.label;
    p.handle.getFile().then(f=>{const u=URL.createObjectURL(f);urls.push(u);img.src=u}).catch(()=>{});
    const cap=document.createElement('span');cap.textContent=p.label;
    card.append(img,cap);
    card.onclick=()=>{if(ctx.multiple){selected.has(i)?selected.delete(i):selected.add(i)}else{selected.clear();selected.add(i)}refresh()};
    grid.appendChild(card);
  });
  d.querySelector('#clmFgAll').onclick=()=>{photos.forEach((_,i)=>selected.add(i));refresh()};
  d.querySelector('#clmFgNone').onclick=()=>{selected.clear();refresh()};
  d.querySelector('#clmFgOther').onclick=()=>showChooser(ctx,folders,matches);
  d.querySelector('#clmFgNative').onclick=()=>nativeBrowse(ctx);
  d.querySelector('#clmFgCancel').onclick=closeDialog;
  use.onclick=async()=>{
    try{
      use.disabled=true;
      const files=[];
      for(const i of [...selected].sort((a,b)=>a-b)){
        const f=await photos[i].handle.getFile();
        // Files read from a directory handle keep their real names, which the gallery shows as labels.
        files.push(f.type?f:new File([f],f.name,{type:'image/'+(f.name.split('.').pop().toLowerCase().replace('jpg','jpeg'))}));
      }
      const dt=new DataTransfer();files.forEach(f=>dt.items.add(f));
      ctx.input.files=dt.files;
      closeDialog();
      ctx.input.dispatchEvent(new Event('change',{bubbles:true}));
    }catch(err){d.querySelector('#clmFgMsg').textContent='Could not read those photos: '+(err.message||err);use.disabled=false}
  };
  refresh();
}

/* ---------- hook the upload buttons ---------- */
document.addEventListener('click',e=>{
  const input=e.target&&e.target.closest?e.target.closest('input[type=file][data-clm-folder]'):null;
  if(!input)return;
  if(input.dataset.clmNative==='1'){delete input.dataset.clmNative;return}
  if(!supported())return; // other browsers keep the normal file picker
  const modelId=input.dataset.clmModelId||document.querySelector('#galleryModel')?.value;
  if(!modelId||!allModels().some(m=>m.id===modelId))return;
  e.preventDefault();
  open(input);
},true);

window.CLMFolderGallery={scoreFolder,matchFolders,pickAuto,folderTokens,norm};
})();
