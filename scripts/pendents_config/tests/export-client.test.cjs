const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');
class Element {
  constructor(){this.value='';this.children=[];this.attrs={};this.handlers={};this.classList={toggle(){}};this.isConnected=true;}
  addEventListener(name,fn){(this.handlers[name]||=[]).push(fn);}
  fire(name){for(const fn of this.handlers[name]||[])fn({preventDefault(){}});}
  setAttribute(name,value){this.attrs[name]=value;}
  getAttribute(name){return this.attrs[name];}
  append(...children){this.children.push(...children);}
  add(child){this.append(child);}
  replaceChildren(...children){this.children=children;}
  focus(){} scrollIntoView(){} click(){this.clicked=true;} remove(){}
}
function app(){
  const elements=new Map(),requests=[],links=[];let success,failure;
  const get=id=>{if(!elements.has(id))elements.set(id,new Element());return elements.get(id);};
  get('subjectsTab').attrs['aria-selected']='true';get('studentsTab').attrs['aria-selected']='false';
  get('studentImport').attrs['data-can-import']='false';
  const subjects=[{id:'1',nivell:'1r ESO',assignatura:'Matemàtiques',departament:'Matemàtiques',criteris_recuperacio:'Dossier\nExamen'},
    {id:'2',nivell:'2n ESO',assignatura:'Socials',departament:'Socials',criteris_recuperacio:''}];
  const students=[{id:'1',student_id:'001',student_name:'Anna Prova',student_email:'anna@example.test',student_group:'2n ESO A',subject_id:'1',subject_name:'Matemàtiques'},
    {id:'2',student_id:'002',student_name:'Marc Prova',student_email:'marc@example.test',student_group:'3r ESO B',subject_id:'2',subject_name:'Socials'}];
  const run={withSuccessHandler(fn){success=fn;return run;},withFailureHandler(fn){failure=fn;return run;},
    getPendentsConfigurationData(){success({rows:subjects,levels:['1r ESO','2n ESO'],departments:['Matemàtiques','Socials'],revision:'config',canImport:false});},
    getPendentsStudentsData(){success({rows:students,subjectLevels:{'1':'1r ESO','2':'2n ESO'},canImport:false});},
    createPendentsXlsx(payload){requests.push(payload);run.exportSuccess=success;run.exportFailure=failure;}};
  const ctx=vm.createContext({window:{addEventListener(){}},document:{getElementById:get,createElement:tag=>{const el=new Element();if(tag==='a')links.push(el);return el;},createDocumentFragment:()=>new Element(),body:new Element()},
    google:{script:{run}},Option:class extends Element{constructor(text,value){super();this.textContent=text;this.value=value;}},
    Uint8Array,Blob,atob,URL:{createObjectURL:()=> 'blob:test',revokeObjectURL(){}},setTimeout(fn){fn();}});
  for(const name of ['Index','StudentsClient','ExportClient']){
    const html=fs.readFileSync(path.join(__dirname,'../src',name+'.html'),'utf8');const script=html.match(/<script>([\s\S]*?)<\/script>/)[1];vm.runInContext(script,ctx);
  }
  return {get,requests,run,links,ctx};
}
test('export uses the active filtered subjects and unsaved edits, including criteria, without hidden IDs',()=>{
  const {get,requests,run,links}=app();get('levelFilter').value='1r ESO';get('levelFilter').fire('change');
  const subjectInput=get('rows').children[0].children[3].children[0];subjectInput.value='Matemàtiques editades';subjectInput.fire('input');
  get('xlsxExport').fire('click');assert.equal(requests.length,1);assert.equal(requests[0].kind,'subjects');assert.equal(requests[0].rows.length,1);
  assert.equal(requests[0].rows[0].assignatura,'Matemàtiques editades');assert.equal(requests[0].rows[0].criteris_recuperacio,'Dossier\nExamen');assert.equal(requests[0].rows[0].id,undefined);
  assert.equal(get('overlay').hidden,false);assert.equal(get('xlsxExport').disabled,true);
  run.exportSuccess({fileName:'subjects.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',base64:'UEsDBA=='});
  assert.equal(links[0].clicked,true);assert.equal(links[0].download,'subjects.xlsx');assert.equal(get('overlay').hidden,true);
  assert.match(get('status').textContent,/1 files exportades/);
});
test('students export is available to non-admin viewers and includes only current filtered rows with configured subject level',()=>{
  const {get,requests}=app();get('studentsTab').fire('click');
  assert.equal(get('studentImport').hidden,true);assert.match(get('xlsxExport').getAttribute('aria-label'),/alumnes/);
  get('studentNameFilter').value='marc';get('studentNameFilter').fire('input');get('xlsxExport').fire('click');
  assert.equal(requests[0].kind,'students');assert.equal(requests[0].rows.length,1);assert.equal(requests[0].rows[0].student_id,'002');
  assert.equal(requests[0].rows[0].subject_level,'2n ESO');assert.equal(requests[0].rows[0].subject_id,undefined);
});
test('export stops on empty results and restores the page on server or missing-file failures',()=>{
  const {get,requests,run}=app();get('levelFilter').value='1r ESO';get('departmentFilter').value='Socials';get('departmentFilter').fire('change');get('xlsxExport').fire('click');
  assert.equal(requests.length,0);assert.match(get('status').textContent,/No hi ha dades/);
  get('departmentFilter').value='';get('departmentFilter').fire('change');get('xlsxExport').fire('click');
  run.exportFailure({message:'Autorització pendent'});assert.equal(get('overlay').hidden,true);assert.equal(get('xlsxExport').disabled,false);assert.match(get('status').textContent,/Autorització/);
  get('xlsxExport').fire('click');run.exportSuccess({});assert.equal(get('overlay').hidden,true);assert.match(get('status').textContent,/XLSX vàlid/);
});
