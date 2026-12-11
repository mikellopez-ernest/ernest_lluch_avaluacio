const {test}=require('node:test');const assert=require('node:assert/strict');const vm=require('node:vm');const fs=require('node:fs');const path=require('node:path');const crypto=require('node:crypto');
const plain=x=>JSON.parse(JSON.stringify(x));
function service(email='admindomini@iernestlluch.cat') {
  const sent=[],files=new Map(),data=[],formats=[];let quota=1000,admin='admindomini@iernestlluch.cat';let serial=0;
  const sheet={getMaxColumns:()=>26,getMaxRows:()=>1000,getLastRow:()=>data.length,setFrozenRows(){},getDataRange:()=>({getValues:()=>data}),
    getRange:(r,c,nr=1,nc=1)=>({setNumberFormat(value){formats.push({r,c,nr,nc,value});return this;},setValues(values){values.forEach((row,i)=>{data[r-1+i]||=[];row.forEach((value,j)=>{data[r-1+i][c-1+j]=value;});});}})};
  const ctx=vm.createContext({Date,console,Session:{getActiveUser:()=>({getEmail:()=>email})},
    PropertiesService:{getScriptProperties:()=>({getProperty:()=>admin})},LockService:{getScriptLock:()=>({waitLock(){},releaseLock(){}})},
    SpreadsheetApp:{flush(){}},Utilities:{getUuid:()=> 'batch-'+(++serial),DigestAlgorithm:{SHA_256:'sha256'},computeDigest:(_,value)=>crypto.createHash('sha256').update(value).digest(),base64EncodeWebSafe:value=>Buffer.from(value).toString('base64url')},
    DriveApp:{createFile(name,content){const id='file-'+files.size;files.set(id,content);return {getId:()=>id,setTrashed(){files.delete(id);}};},getFileById:id=>({getBlob:()=>({getDataAsString:()=>files.get(id)})})},
    MailApp:{getRemainingDailyQuota:()=>quota,sendEmail(message){assert.ok(data.some(row=>row[3]==='SENDING'));sent.push(message);quota-=message.to.split(',').length+(message.bcc?message.bcc.split(',').length:0);}}});
  for(const name of ['Code.js','Students.js','PendingEmails.js'])vm.runInContext(fs.readFileSync(path.join(__dirname,'../src',name),'utf8'),ctx);
  ctx.openLogicalTableSpreadsheet_=()=>({getSheetByName:name=>name==='pendents_email_deliveries'&&data.length?sheet:null,insertSheet:()=>sheet});
  const assignments=[{student_id:'s1',student_name:'Anna Prova',student_email:'ANNA@school.test',subject_id:'1'},
    {student_id:'s1',student_name:'Anna Prova',student_email:'anna@school.test',subject_id:'2'},
    {student_id:'s2',student_name:'Marc Prova',student_email:'',subject_id:'1'}];
  const config=[{id:'1',assignatura:'Matemàtiques',nivell:'2n ESO',criteris_recuperacio:'Dossier\nExamen'},
    {id:'2',assignatura:'Català',nivell:'1r ESO',criteris_recuperacio:''}];
  const contacts=[{student_id:'s1',contact_email:'one@family.test'},{student_id:'s1',contact_email:'two@family.test'},
    {student_id:'s1',contact_email:'three@family.test'},{student_id:'s1',contact_email:'ONE@family.test'},
    {student_id:'s2',contact_email:'one@family.test'}];
  const readPlan=ctx.readPendingEmailPlan_;
  ctx.readPendingEmailPlan_=()=>ctx.buildPendingEmailPlan_(assignments,config,contacts);
  return {ctx,sent,files,data,sheet,formats,assignments,config,contacts,readPlan,setQuota:value=>{quota=value;},setAdmin:value=>{admin=value;}};
}
function start(s){const p=s.ctx.getPendentsEmailPreview();return s.ctx.startPendentsEmailBatch({revision:p.revision,confirmed:true});}
test('email plan groups every pending subject by stable student ID and includes all contacts with deduplicated addresses',()=>{
  const s=service();s.contacts.push({student_id:'other',contact_email:'unrelated@test.invalid'});
  const plan=s.ctx.readPendingEmailPlan_();assert.equal(plan.students.length,2);
  const anna=plan.students.find(x=>x.studentId==='s1');assert.equal(anna.subjects.length,2);
  assert.deepEqual(plain(anna.recipients),['anna@school.test','one@family.test','two@family.test','three@family.test']);
  assert.match(anna.body,/Després de les vacances/);assert.match(anna.body,/Matemàtiques — 2n ESO/);assert.match(anna.body,/Dossier\nExamen/);
  assert.match(anna.body,/Criteris de recuperació pendents de publicar/);assert.match(anna.body,/l’alumne ha de posar-se en contacte amb el professor que actualment imparteix aquesta matèria/);
  assert.ok(!anna.body.includes('unrelated'));assert.equal(plan.students.find(x=>x.studentId==='s2').recipients[0],'one@family.test');
});
test('subject HTML and names are escaped, missing addresses are reported, and students with no recipient are skipped',()=>{
  const s=service();s.config[0].criteris_recuperacio='<script>alert(1)</script>';s.assignments[0].student_name=s.assignments[1].student_name='<Anna>';
  s.contacts.push({student_id:'s1',contact_email:'bad\nInjected: value'});// Source array remains shared with the plan loader.
  s.assignments.push({student_id:'s3',student_name:'No Mail',student_email:'invalid',subject_id:'1'});
  const preview=s.ctx.getPendentsEmailPreview();assert.equal(preview.skippedStudents,1);assert.equal(preview.readyStudents,2);
  const html=s.ctx.readPendingEmailPlan_().students.find(x=>x.studentId==='s1').htmlBody;assert.ok(!html.includes('<script>'));assert.match(html,/&lt;script&gt;/);assert.match(html,/&lt;Anna&gt;/);
  assert.ok(preview.students.find(x=>x.studentId==='s1').issues.length);assert.equal(s.sent.length,0);
});
test('preview and queue creation never send; confirmed processing sends one message per student and never repeats sent items',()=>{
  const s=service();const job=start(s);assert.equal(s.sent.length,0);assert.equal(s.files.size,1);
  const result=s.ctx.processPendentsEmailBatch({batchId:job.batchId,confirmed:true});assert.equal(result.sent,2);assert.equal(result.pending,0);assert.equal(s.sent.length,2);
  assert.equal(s.sent[0].to,'anna@school.test');assert.equal(s.sent[0].bcc,'one@family.test,two@family.test,three@family.test');assert.equal(s.sent[1].to,'one@family.test');
  s.ctx.processPendentsEmailBatch({batchId:job.batchId,confirmed:true});assert.equal(s.sent.length,2);
});
test('authorization, explicit confirmation, stale data and insufficient quota all block before sending',()=>{
  for(const email of ['teacher@iernestlluch.cat','outsider@test.invalid','']){
    const s=service(email);for(const name of ['getPendentsEmailPreview','startPendentsEmailBatch','processPendentsEmailBatch'])assert.throws(()=>s.ctx[name]({}),/permisos|Accés restringit/);
    assert.equal(s.data.length,0);assert.equal(s.files.size,0);assert.equal(s.sent.length,0);
  }
  const s=service();const p=s.ctx.getPendentsEmailPreview();assert.throws(()=>s.ctx.startPendentsEmailBatch({revision:p.revision}),/confirmar/);
  s.config[0].criteris_recuperacio='Changed';assert.throws(()=>s.ctx.startPendentsEmailBatch({revision:p.revision,confirmed:true}),/han canviat/);
  s.setQuota(0);assert.throws(()=>start(s),/Quota diària/);assert.equal(s.files.size,0);assert.equal(s.sent.length,0);
});
test('a pending batch can be resumed with its original snapshot and prevents concurrent campaign creation',()=>{
  const s=service();const job=start(s);s.config[0].criteris_recuperacio='New criteria';
  const p=s.ctx.getPendentsEmailPreview();assert.equal(p.progress.batchId,job.batchId);assert.match(p.sampleBody,/Dossier/);assert.ok(!p.sampleBody.includes('New criteria'));
  assert.throws(()=>s.ctx.startPendentsEmailBatch({revision:p.revision,confirmed:true}),/Ja hi ha/);
  s.ctx.processPendentsEmailBatch({batchId:job.batchId,confirmed:true});assert.match(s.sent[0].body,/Dossier/);
});
test('interrupted SENDING and mail errors are marked uncertain and are never automatically resent',()=>{
  const s=service();const job=start(s);s.data[1][3]='SENDING';
  s.ctx.MailApp.sendEmail=()=>{throw Error('Unknown transport result');};
  const result=s.ctx.processPendentsEmailBatch({batchId:job.batchId,confirmed:true});assert.equal(result.uncertain,2);assert.equal(result.sent,0);assert.equal(result.pending,0);
  s.ctx.MailApp.sendEmail=()=>{throw Error('must not retry');};s.ctx.processPendentsEmailBatch({batchId:job.batchId,confirmed:true});assert.equal(s.sent.length,0);
});
test('quota exhaustion pauses pending deliveries and revocation prevents further processing',()=>{
  const s=service();const job=start(s);s.setQuota(0);
  const result=s.ctx.processPendentsEmailBatch({batchId:job.batchId,confirmed:true});assert.equal(result.waitingQuota,true);assert.equal(result.pending,2);assert.equal(s.sent.length,0);
  s.setAdmin('');assert.throws(()=>s.ctx.processPendentsEmailBatch({batchId:job.batchId,confirmed:true}),/admin_privileges/);assert.equal(s.sent.length,0);
});
test('deleted subjects and conflicting student identities block preparing misleading messages',()=>{
  const s=service();s.config.pop();assert.throws(()=>s.ctx.readPendingEmailPlan_(),/no existeix/);
  const conflict=service();conflict.assignments[1].student_email='different@school.test';assert.throws(()=>conflict.ctx.readPendingEmailPlan_(),/noms o correus diferents/);
});
test('owner authorization probe checks quota without sending any email',()=>{
  const s=service();assert.equal(s.ctx.authorizePendentsEmailServices().ok,true);assert.equal(s.sent.length,0);assert.equal(s.files.size,0);
});
test('processing uses bounded chunks and resumes remaining students without resending the first chunk',()=>{
  const s=service();s.assignments.length=0;s.contacts.length=0;
  for(let i=0;i<13;i++)s.assignments.push({student_id:'s'+i,student_name:'Student '+i,student_email:'student'+i+'@school.test',subject_id:'1'});
  const job=start(s);const first=s.ctx.processPendentsEmailBatch({batchId:job.batchId,confirmed:true});assert.equal(first.sent,10);assert.equal(first.pending,3);
  const second=s.ctx.processPendentsEmailBatch({batchId:job.batchId,confirmed:true});assert.equal(second.sent,13);assert.equal(second.pending,0);assert.equal(new Set(s.sent.map(x=>x.to)).size,13);
});
test('a successful mail followed by a failed ledger write is never resent when the campaign resumes',()=>{
  const s=service();const job=start(s);const original=s.sheet.getRange;let failed=false;
  s.sheet.getRange=(...args)=>{const range=original(...args);return {setNumberFormat(value){range.setNumberFormat(value);return this;},setValues(values){if(values[0][3]==='SENT'&&!failed){failed=true;throw Error('write after send');}return range.setValues(values);}};};
  assert.throws(()=>s.ctx.processPendentsEmailBatch({batchId:job.batchId,confirmed:true}),/write after send/);assert.equal(s.sent.length,1);
  const resumed=s.ctx.processPendentsEmailBatch({batchId:job.batchId,confirmed:true});assert.equal(s.sent.length,2);assert.equal(resumed.uncertain,1);assert.equal(resumed.uncertainStudents[0].name,'Anna Prova');assert.equal(resumed.sent,1);
});
test('phone-only emergency contacts and empty placeholders do not warn when student and family emails are valid',()=>{
  const s=service();s.contacts.push({student_id:'s1',contact_id:'AUTH-EMERGENCY-1',contact_name:'Emergency Contact',contact_email:'',contact_source:'authorization_emergency'},
    {student_id:'s1',contact_email:''});
  const student=s.ctx.readPendingEmailPlan_().students.find(x=>x.studentId==='s1');assert.equal(student.recipients.length,4);assert.deepEqual(plain(student.issues),[]);
});
test('real contacts missing email are named; duplicated blank records with an existing valid email do not warn',()=>{
  const s=service();s.contacts[0].contact_id='c1';s.contacts.push({student_id:'s1',contact_id:'c1',contact_name:'Known Parent',contact_email:''},
    {student_id:'s1',contact_id:'c2',contact_name:'Other Parent',contact_email:''});
  const student=s.ctx.readPendingEmailPlan_().students.find(x=>x.studentId==='s1');assert.equal(student.recipients.length,4);assert.deepEqual(plain(student.issues),['El contacte «Other Parent» no té correu electrònic.']);
});
test('contact source and identity metadata are retained when reading contacts_cache',()=>{
  const s=service();const contactSheet={getDataRange:()=>({getValues:()=>[
    ['student_id','contact_email','contact_id','contact_name','contact_source'],
    ['s1','one@family.test','c1','Parent','dinantia'],['s1','','emergency1','Emergency','authorization_emergency']]})};
  s.ctx.getRequiredSheet_=(_,name)=>name==='contacts_cache'?contactSheet:{};
  s.ctx.getOrCreateStudentPendingSheet_=()=>({});s.ctx.readStudentPendingRows_=()=>s.assignments;s.ctx.readConfigurationRows_=()=>s.config;
  const student=s.readPlan().students.find(x=>x.studentId==='s1');assert.deepEqual(plain(student.issues),[]);assert.deepEqual(plain(student.recipients),['anna@school.test','one@family.test']);
});
test('legacy numeric ledger student IDs match string IDs in the frozen plan without restarting sent deliveries',()=>{
  const s=service();s.assignments.forEach(row=>{row.student_id=row.student_id==='s1'?'12345':'67890';});
  s.contacts.forEach(row=>{row.student_id=row.student_id==='s1'?'12345':'67890';});
  const job=start(s);s.data[1][1]=12345;s.data[2][1]=67890;s.data[1][3]='SENT';
  const preview=s.ctx.getPendentsEmailPreview();assert.equal(preview.progress.batchId,job.batchId);assert.equal(preview.progress.sent,1);assert.equal(preview.progress.pending,1);
  assert.equal(s.ctx.getPendingEmailLedger_().rows[0].student_id,'12345');
  const result=s.ctx.processPendentsEmailBatch({batchId:job.batchId,confirmed:true});assert.equal(result.sent,2);assert.equal(s.sent.length,1);assert.equal(s.sent[0].to,'one@family.test');
});
test('new and updated delivery IDs are formatted as text, preserving leading zeros while counts stay numeric',()=>{
  const s=service();s.assignments.forEach(row=>{if(row.student_id==='s1')row.student_id='00123';});s.contacts.forEach(row=>{if(row.student_id==='s1')row.student_id='00123';});
  const job=start(s);assert.equal(s.data[1][1],'00123');assert.equal(typeof s.data[1][4],'number');
  assert.ok(s.formats.some(value=>value.c===1&&value.nc===4&&value.nr===2&&value.value==='@'));
  s.ctx.processPendentsEmailBatch({batchId:job.batchId,confirmed:true});assert.equal(s.data[1][1],'00123');assert.ok(s.formats.some(value=>value.c===1&&value.nc===4&&value.nr===1&&value.value==='@'));
});
test('genuine ID, recipient-count, and unsafe numeric identity mismatches still block before any mail is sent',()=>{
  for(const kind of ['id','count','precision']){
    const s=service();const job=start(s);
    if(kind==='id')s.data[1][1]='different-student';
    if(kind==='count')s.data[1][4]=99;
    if(kind==='precision')s.data[1][1]=Number.MAX_SAFE_INTEGER+1;
    assert.throws(()=>s.ctx.processPendentsEmailBatch({batchId:job.batchId,confirmed:true}),/no coincideix|precisió/);assert.equal(s.sent.length,0);
  }
});
