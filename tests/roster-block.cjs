const fs=require('node:fs'),assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');
const dom=new JSDOM('<div id="emailPreview"></div>',{runScripts:'outside-only'});
const {window}=dom,document=window.document;
window.eval(fs.readFileSync('assets/crm-roster-block.js','utf8'));
const R=window.CLMRosterBlock,preview=document.getElementById('emailPreview'),box={get el(){return document.getElementById("rosterBlockToggle")}};
const text=()=>preview.textContent.replace(/\s+/g,' ');
const count=re=>(preview.innerHTML.match(re)||[]).length;
const model='<div data-clm-model-id="m"><b>Model</b><img src="a.jpg"></div>';
const old='<div data-clm-comm-footer="1"><div>You can see the rest of our models <a href="https://canva.link/x"><b>HERE</b></a>.</div><br><div>Let me know if you want to see any of them.</div><br></div>';
R.mount();window.renderEmail=()=>{};window.setStatus=()=>{};let saves=0;window.storeEmailPreviewEdit=()=>{saves++;};
preview.dataset.manualRefreshInitialized='1';

for(const signOff of ['<div>Thank you,</div><br><div>Justin</div>','<div>Thank you,<br>Justin</div>','<div><div>Thank you,</div><div>Justin</div></div>','Thank you,<br>Justin','<p>Best,</p><p>Justin</p>']){
  const start='<div><div>Hi,</div><br>'+model+signOff+'</div>';
  preview.innerHTML=start;assert.equal(R.has(preview),false);
  box.el.checked=true;box.el.dispatchEvent(new window.Event('change'));
  assert.equal(R.has(preview),true,signOff);assert.equal(box.el.checked,true);
  assert.equal(count(/canva\.link/g),6);
  assert.ok(text().indexOf('Celebrity')<text().search(/Thank you|Best/),signOff);
  assert.ok(text().indexOf('Model')<text().indexOf('Standard'));
  R.add(preview);assert.equal(count(/data-clm-roster-block/g),1);
  box.el.checked=false;box.el.dispatchEvent(new window.Event('change'));
  assert.equal(preview.innerHTML,start,'off restores the email: '+signOff);
}
assert.equal(saves,10);
// The reported case: old one-link lines left below the name are replaced, not duplicated.
preview.innerHTML='<div>'+model+'<div>Thank you,</div><div>Justin</div>'+old+'</div>';
R.add(preview);
assert.doesNotMatch(text(),/HERE/);assert.equal((text().match(/Let me know/g)||[]).length,1);assert.match(text(),/Justin$/);
// A hand-pasted block is detected and can be switched off; the thank you stays.
const pasted=R.DIVISIONS.map(([n,c])=>'<div><b><a href="https://canva.link/'+c+'">'+n+'</a></b></div>').join('');
preview.innerHTML='<div>Intro</div><div><b>You can see the rest of our models here.</b></div><br>'+pasted+'<br><div>Let me know if you want to see any of them!</div><br><div>Thank you,</div><div>Justin</div>';
assert.equal(R.has(preview),true);R.remove(preview);
assert.equal(text().trim(),'IntroThank you,Justin');
// Unrelated closings and model blocks are never touched.
assert.match(R.stripLegacy('<div>You can also view the rest of our Bridal Week package <a href="u">HERE</a>.</div>'),/Bridal Week package/);
assert.equal(R.stripLegacy(old),'');
console.log('PASS: roster switch adds six links above the sign-off, removes them cleanly and keeps the thank you.');
