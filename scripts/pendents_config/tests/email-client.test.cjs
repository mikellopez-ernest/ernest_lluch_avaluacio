const {test}=require('node:test');const assert=require('node:assert/strict');const vm=require('node:vm');const fs=require('node:fs');const path=require('node:path');
class Element{constructor(){this.handlers={};this.children=[];this.value='';}addEventListener(n,f){this.handlers[n]=f;}getAttribute(){return this.allowed?'true':'false';}append(...v){this.children.push(...v);}replaceChildren(...v){this.children=v;}focus(){}showModal(){this.open=true;}close(){this.open=false;}}
function ui(allowed=true,quota=100){
  const elements=new Map(),calls={preview:0,start:0,process:0};const get=id=>{if(!elements.has(id))elements.set(id,new Element());return elements.get(id);};get('studentEmail').allowed=allowed;
  const preview={revision:'r',totalStudents:2,readyStudents:1,skippedStudents:1,recipients:2,quota,missingCriteria:0,students:[{studentId:'s1',name:'Anna',recipients:['anna@example.test','family@example.test'],subjects:['Matemàtiques — 2n ESO'],issues:[]},{studentId:'s2',name:'Marc',recipients:[],subjects:['Socials — 1r ESO'],issues:['Sense correu']}],sampleSubject:'Matèries pendents',sampleBody:'Approved body',progress:null};
  let success,failure;const run={withSuccessHandler(fn){success=fn;return run;},withFailureHandler(fn){failure=fn;return run;},getPendentsEmailPreview(){calls.preview++;success(preview);},startPendentsEmailBatch(payload){calls.start++;calls.startPayload=payload;success({batchId:'b',total:1,sent:0,pending:1,uncertain:0});},processPendentsEmailBatch(payload){calls.process++;calls.processPayload=payload;success({batchId:'b',total:1,sent:1,pending:0,uncertain:0});}};
  const ctx=vm.createContext({document:{getElementById:get,createElement:()=>new Element()},window:{addEventListener(){},setStudentExportStatus(text){calls.message=text;}},busy:false,dirty:false,setBusy(value){ctx.busy=value;},google:{script:{run}}});
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../src/EmailClient.html'),'utf8').match(/<script>([\s\S]*)<\/script>/)[1],ctx);
  return {ctx,get,calls,preview,run};
}
test('envelope is hidden for non-admins and neither preview nor confirm can invoke sending',()=>{
  const {get,calls}=ui(false);assert.equal(get('studentEmail').hidden,true);get('studentEmail').handlers.click();get('pendingEmailConfirm').handlers.click();assert.equal(calls.preview,0);assert.equal(calls.start,0);assert.equal(calls.process,0);
});
test('preview lists all recipients and subjects; cancellation performs no sending',()=>{
  const {get,calls}=ui();get('studentEmail').handlers.click();assert.equal(get('pendingEmailDialog').open,true);assert.equal(calls.start,0);assert.equal(calls.process,0);
  assert.match(get('pendingEmailSummary').textContent,/independentment dels filtres/);assert.match(get('pendingEmailSummary').textContent,/1 sense cap adreça/);
  assert.match(get('pendingEmailRows').children[0].children[1].textContent,/family@example.test/);get('pendingEmailCancel').handlers.click();assert.equal(calls.start,0);assert.equal(get('pendingEmailDialog').open,false);
});
test('only explicit confirmation starts and processes a batch and shows the final result',()=>{
  const {get,calls}=ui();get('studentEmail').handlers.click();get('pendingEmailConfirm').handlers.click();assert.equal(calls.start,1);assert.equal(calls.process,1);assert.equal(calls.startPayload.confirmed,true);assert.equal(calls.processPayload.confirmed,true);assert.match(get('pendingEmailSummary').textContent,/1 de 1 correus enviats/);assert.equal(get('pendingEmailConfirm').hidden,true);
});
test('insufficient quota and unsaved Assignatures prevent starting a campaign',()=>{
  const q=ui(true,0);q.get('studentEmail').handlers.click();q.get('pendingEmailConfirm').handlers.click();assert.equal(q.calls.start,0);assert.match(q.get('pendingEmailError').textContent,/quota/);
  const draft=ui();draft.ctx.dirty=true;draft.get('studentEmail').handlers.click();assert.equal(draft.calls.preview,0);assert.match(draft.calls.message,/Desa primer/);
});
test('an existing batch is resumed only after confirmation and permission revocation hides the button',()=>{
  const s=ui();s.preview.progress={batchId:'existing',total:2,sent:1,pending:1,uncertain:0};s.get('studentEmail').handlers.click();s.get('pendingEmailConfirm').handlers.click();assert.equal(s.calls.start,0);assert.equal(s.calls.processPayload.batchId,'existing');
  s.ctx.window.updatePendentsEmailAccess(false);assert.equal(s.get('studentEmail').hidden,true);assert.equal(s.get('studentEmail').disabled,true);
});
test('legacy saved plans explain that a missing extra contact email does not invalidate listed recipients',()=>{
  const s=ui();s.preview.students[0].issues=['Contacte sense correu.'];s.get('studentEmail').handlers.click();
  assert.match(s.get('pendingEmailRows').children[0].children[3].textContent,/Les adreces indicades sí que rebran el missatge/);
});
