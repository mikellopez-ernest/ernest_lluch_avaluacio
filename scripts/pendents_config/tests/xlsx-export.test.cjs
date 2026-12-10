const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const plain=x=>JSON.parse(JSON.stringify(x));
function service(email='test@iernestlluch.cat',status=200) {
  const calls={formats:[],widths:[]};
  const range={setNumberFormat(value){calls.formats.push(value);return range;},setValues(value){calls.values=value;return range;},setFontFamily(){return range;},setFontSize(){return range;},setVerticalAlignment(){return range;},setWrap(){return range;},setFontWeight(){return range;},setBackground(){return range;},setFontColor(){return range;}};
  const sheet={setName(value){calls.sheetName=value;},getMaxRows:()=>1000,insertRowsAfter(...args){calls.insert=args;},getRange:()=>range,setFrozenRows(value){calls.frozen=value;},setColumnWidth(index,width){calls.widths.push(width);}};
  const ctx=vm.createContext({Date,console:{error(){}},Session:{getActiveUser:()=>({getEmail:()=>email})},
    SpreadsheetApp:{create(name){calls.created=name;return {setSpreadsheetTimeZone(value){calls.zone=value;},getSheets:()=>[sheet],getId:()=> 'temporary-id'};},flush(){calls.flushed=true;}},
    DriveApp:{getFileById(id){assert.equal(id,'temporary-id');return {setTrashed(value){calls.trashed=value;}};}},
    ScriptApp:{getOAuthToken:()=> 'server-only-token'},
    UrlFetchApp:{fetch(url,options){calls.fetch={url,options};return {getResponseCode:()=>status,getBlob:()=>({getBytes:()=>[80,75,3,4]})};}},
    Utilities:{base64Encode:bytes=>Buffer.from(bytes).toString('base64')}});
  for(const name of ['Code.js','XlsxExport.js'])vm.runInContext(fs.readFileSync(path.join(__dirname,'../src',name),'utf8'),ctx);
  return {ctx,calls};
}
const student={student_id:'0010',student_name:'=2+2',student_email:'',student_group:'2n ESO A',subject_name:'Matemàtiques',subject_level:'1r ESO',subject_id:'hidden',secret:'ignore me'};
test('export preserves visible field order, leading zero IDs and blank columns without exporting hidden properties',()=>{
  const {ctx,calls}=service();const result=ctx.createPendentsXlsx({kind:'students',rows:[student],fileName:'../../bad.xlsx',columns:['secret']});
  assert.deepEqual(plain(calls.values[0]),['ID alumne','Alumne/a','Correu','Grup','Assignatura','Curs']);
  assert.deepEqual(plain(calls.values[1]),['0010',"'=2+2",'','2n ESO A','Matemàtiques','1r ESO']);
  assert.equal(result.fileName,'pendents_alumnes_visibles.xlsx');assert.equal(calls.sheetName,'Alumnes');
  assert.equal(calls.frozen,1);assert.equal(calls.zone,'Europe/Madrid');assert.ok(calls.widths.every(width=>width>=90&&width<=360));
  assert.equal(calls.fetch.options.headers.Authorization,'Bearer server-only-token');assert.ok(calls.flushed);assert.equal(calls.trashed,true);
  assert.ok(!JSON.stringify(result).includes('server-only-token'));assert.equal(result.base64,'UEsDBA==');
});
test('subjects export multiline criteria and real audit datetimes, keeping zero and false as values',()=>{
  const {ctx,calls}=service();ctx.createPendentsXlsx({kind:'subjects',rows:[{nivell:'1r BAT',assignatura:'Física',criteris_recuperacio:'Dossier\nExamen',updated_at:'2026-12-01T10:00:00Z',updated_by_name:'Docent',departament:''}]});
  assert.equal(calls.values[1][3],'Dossier\nExamen');assert.equal(calls.values[1][5].toISOString(),'2026-12-01T10:00:00.000Z');assert.ok(calls.formats.includes('dd/MM/yyyy HH:mm:ss'));
  const normalized=ctx.validatePendentsExport_({kind:'students',rows:[{student_id:0,student_name:false}]});assert.equal(normalized.rows[0].student_id,'0');assert.equal(normalized.rows[0].student_name,'false');
});
test('export rejects unauthorized and malformed requests before creating any temporary files',()=>{
  const outside=service('outside@example.test');assert.throws(()=>outside.ctx.createPendentsXlsx({kind:'students',rows:[student]}),/Accés restringit/);assert.equal(outside.calls.created,undefined);
  for(const payload of [{kind:'unknown',rows:[student]},{kind:'students',rows:[]},{kind:'students',rows:[[]]},
    {kind:'students',rows:[{student_name:{formula:'bad'}}]},{kind:'subjects',rows:[{updated_at:'not a date'}]},
    {kind:'students',rows:[{student_name:'x'.repeat(50001)}]}]) {
    const {ctx,calls}=service();assert.throws(()=>ctx.createPendentsXlsx(payload));assert.equal(calls.created,undefined);
  }
});
test('temporary files are trashed on export and formatting failures',()=>{
  const failed=service(undefined,403);assert.throws(()=>failed.ctx.createPendentsXlsx({kind:'students',rows:[student]}),/403/);assert.equal(failed.calls.trashed,true);
  const formatting=service();formatting.ctx.SpreadsheetApp.create=()=>({setSpreadsheetTimeZone(){throw Error('format');},getId:()=> 'temporary-id'});
  assert.throws(()=>formatting.ctx.createPendentsXlsx({kind:'students',rows:[student]}),/format/);assert.equal(formatting.calls.trashed,true);
});
test('exports beyond the default spreadsheet row count extend the sheet and retain every row',()=>{
  const {ctx,calls}=service();ctx.createPendentsXlsx({kind:'students',rows:Array.from({length:1001},(_,i)=>({...student,student_id:String(i)}))});
  assert.deepEqual(plain(calls.insert),[1000,2]);assert.equal(calls.values.length,1002);assert.equal(calls.values.at(-1)[0],'1000');
});
test('cleanup failures produce a download warning and fail the owner authorization probe',()=>{
  const {ctx}=service('admindomini@iernestlluch.cat');ctx.DriveApp.getFileById=()=>{throw Error('cleanup');};
  const result=ctx.createPendentsXlsx({kind:'students',rows:[student]});assert.match(result.cleanupWarning,/paperera/);
  assert.throws(()=>ctx.authorizePendentsXlsxExportServices(),/paperera/);
});
