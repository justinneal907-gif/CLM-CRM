const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');
const html=fs.readFileSync('index.html','utf8');
const dom=new JSDOM(html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,''),{url:'https://justinneal907-gif.github.io/CLM-CRM/',runScripts:'outside-only'});
const ctx=dom.getInternalVMContext();ctx.structuredClone=structuredClone;ctx.console=console;
vm.runInContext(fs.readFileSync('assets/crm-bridal-materials.js','utf8'),ctx);
const script=html.match(/<script>([\s\S]*?)<\/script>/)[1];
vm.runInContext(script.slice(0,script.indexOf('bootstrapWorkspace();')),ctx);
const run=s=>vm.runInContext(s,ctx);
// A closing the user deleted from a saved preview stays deleted.
ctx.mine='<div><p>My edit</p><div>Thank you,</div><div>Justin</div></div>';
run('db={draft:{previewHtml:mine,followupCtaHtml:"<div>You can see the rest of our models HERE.</div>"},drafts:[],models:[]}');
assert.equal(run('emailHtml()'),ctx.mine);
assert.doesNotMatch(script,/ensureFollowupCtaInHtml|repairRepeatedFollowupClosings/);
console.log('PASS: saved previews are never given roster lines automatically.');dom.window.close();
