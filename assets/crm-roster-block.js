/* Roster links block.
   The six division links are added to a package only when the switch under the
   email preview is turned on. The sign-off stays where it is either way. */
(function(){
'use strict';
const DIVISIONS=[
  ['Standard','qotixws4g0xzcy2'],
  ['Commercial','roe42u4m15ykmz1'],
  ['Classic','wcqk69xohlz0j7i'],
  ['Alternative','6dkl45q4x83m1ou'],
  ['New Faces','wnblda107s1pdj1'],
  ['Celebrity','no4za3cv5ew9fng']
];
// A line made up only of the old one-link roster wording or the block's own sentences.
const ROSTER_LINE=/^(?:\s*(?:(?:again,\s*)?you can (?:see|find) (?:the rest of our|more) models(?: here)?\s*\.?|click here to see the rest of our models\s*\.?|let me know if you(?: want| would like|['’]d like) to see any of them(?: for a casting or fitting)?\s*[.!]?))+\s*$/i;
const SIGN_OFF=/^(thankyou|thanks|best|bestregards|kindregards)[,!.]?(justin(neal)?)?$/i;
const INLINE=/^(A|B|I|U|EM|STRONG|SPAN|FONT)$/;
const KEEP='img,[data-clm-model-id],[data-clm-model-extra],.saved-model-text';

const norm=s=>String(s||'').replace(/[\s​]+/g,' ').trim();
const protectedNode=el=>!!(el.querySelector?.(KEEP)||el.closest?.('[data-clm-model-id],[data-clm-model-extra],.saved-model-text'));
// Loose text only needs to be outside a model block; its parent may well contain one.
const inModel=el=>!!el.closest?.('[data-clm-model-id],[data-clm-model-extra],.saved-model-text');
const isBlank=n=>!!n&&n.nodeType===1&&(n.tagName==='BR'||(!norm(n.textContent)&&!n.matches(KEEP)&&!n.querySelector(KEEP)));
const outermost=list=>list.filter(el=>!list.some(other=>other!==el&&other.contains(el)));
const divisionLinks=root=>[...root.querySelectorAll('a')].filter(a=>!protectedNode(a)&&DIVISIONS.some(([,code])=>(a.getAttribute('href')||'').includes(code)));

function has(root){
  if(root.querySelector('[data-clm-roster-block]'))return true;
  const hrefs=divisionLinks(root).map(a=>a.getAttribute('href'));
  return DIVISIONS.every(([,code])=>hrefs.some(h=>h.includes(code)));
}
function drop(node){
  const prev=node.previousSibling,next=node.nextSibling;
  node.remove();
  if(isBlank(next)&&(!prev||isBlank(prev)))next.remove();
}
function stripLines(root){
  const matches=[...root.querySelectorAll('div,p,i,em,b,strong,span')].filter(el=>!protectedNode(el)&&ROSTER_LINE.test(norm(el.textContent)));
  outermost(matches).forEach(drop);
  // Pasted text can sit loose between line breaks instead of in its own element.
  const walker=root.ownerDocument.createTreeWalker(root,4),loose=[];
  while(walker.nextNode()){
    const t=walker.currentNode;
    if(!INLINE.test(t.parentNode.nodeName)&&!inModel(t.parentNode)&&ROSTER_LINE.test(norm(t.nodeValue))
      &&[t.previousSibling,t.nextSibling].every(s=>!s||s.nodeName==='BR'||s.nodeName==='DIV'||s.nodeName==='P'))loose.push(t);
  }
  loose.forEach(drop);
  root.querySelectorAll('[data-clm-comm-footer],[data-clm-bridal-followup-cta]').forEach(el=>{if(isBlank(el))el.remove();});
}
/* String form, used when a new email is generated from a saved closing. */
function stripLegacy(html){
  if(!html)return html;
  const t=document.createElement('template');t.innerHTML=html;
  const box=document.createElement('div');box.appendChild(t.content);
  stripLines(box);
  return box.innerHTML;
}
function remove(root){
  root.querySelectorAll('[data-clm-roster-block]').forEach(el=>el.remove());
  // A block that was typed or pasted by hand has no marker: remove it link by link.
  if(!has(root))return;
  for(const a of divisionLinks(root)){
    let node=a;
    while(node.parentNode!==root&&norm(node.parentNode.textContent)===norm(a.textContent))node=node.parentNode;
    drop(node);
  }
  stripLines(root);
}
function findSignOff(root){
  const blocks=[...root.querySelectorAll('div,p')].filter(el=>!protectedNode(el)&&SIGN_OFF.test(norm(el.textContent).replace(/ /g,'')));
  const last=outermost(blocks).pop();
  if(last)return last;
  const walker=root.ownerDocument.createTreeWalker(root,4);
  let found=null;
  while(walker.nextNode()){
    const t=walker.currentNode;
    if(!inModel(t.parentNode)&&SIGN_OFF.test(norm(t.nodeValue).replace(/ /g,'')))found=t;
  }
  while(found&&found.parentNode!==root&&INLINE.test(found.parentNode.nodeName))found=found.parentNode;
  return found;
}
function add(root){
  if(has(root))return;
  stripLines(root); // replaces any one-link roster line so the email never has both
  const block=root.ownerDocument.createElement('div');
  block.setAttribute('data-clm-roster-block','1');
  const links=DIVISIONS.map(([name,code])=>'<div><b><a href="https://canva.link/'+code+'" target="_blank">'+name+'</a></b></div>').join('');
  block.innerHTML='<div><b>You can see the rest of our models here.</b></div><div><br></div>'+links+
    '<div><br></div><div>Let me know if you want to see any of them!</div><div><br></div>';
  const signOff=findSignOff(root);
  const only=root.children.length===1&&root.firstElementChild.tagName==='DIV'&&!root.firstElementChild.matches(KEEP)?root.firstElementChild:null;
  let parent=signOff?signOff.parentNode:(only||root);
  const before=signOff||null;
  const prev=before?before.previousSibling:parent.lastChild;
  if(prev&&!isBlank(prev))block.insertAdjacentHTML('afterbegin','<div><br></div>');
  parent.insertBefore(block,before);
}

function mount(){
  const preview=document.getElementById('emailPreview');
  if(!preview||document.getElementById('rosterBlockToggle'))return;
  const label=document.createElement('label');
  label.className='roster-toggle';
  label.title='Add or remove the six division links above your sign-off';
  label.innerHTML='<input type="checkbox" role="switch" id="rosterBlockToggle" aria-controls="emailPreview"><span>Roster links</span>';
  preview.insertAdjacentElement('afterend',label);
  const box=label.querySelector('input');
  const sync=()=>{box.checked=has(preview);};
  box.addEventListener('change',()=>{
    const on=box.checked;
    if(preview.dataset.manualRefreshInitialized!=='1')window.renderEmail();
    (on?add:remove)(preview);
    window.storeEmailPreviewEdit(false);
    sync();
    window.setStatus(on?'Roster links added.':'Roster links removed.');
  });
  new MutationObserver(sync).observe(preview,{childList:true,subtree:true,attributes:true,attributeFilter:['href']});
  sync();
}

window.CLMRosterBlock={DIVISIONS,has,add,remove,stripLegacy,mount};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount);else mount();
})();
