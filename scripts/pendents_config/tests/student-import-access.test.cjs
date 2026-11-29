const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
function ui(canImport) {
  const elements = new Map(); let failure; let refreshes = 0;
  function element(id) {
    if (!elements.has(id)) elements.set(id, { value: '', handlers: {}, hidden: false,
      getAttribute(name) { return name === 'data-can-import' ? String(canImport) : null; },
      setAttribute() {}, click() { this.clicked = true; }, addEventListener(name, fn) { this.handlers[name] = fn; }, classList: { toggle() {} } });
    return elements.get(id);
  }
  const run = { withSuccessHandler() { return run; }, withFailureHandler(fn) { failure = fn; return run; },
    getPendentsStudentsData() { failure({ message: 'Test load failure' }); },
    refreshPendentsStudentsData() { refreshes++; failure({ message: 'Test load failure' }); } };
  const ctx = vm.createContext({ document: { getElementById: element }, window: { addEventListener() {} },
    setBusy() {}, dirty: false, google: { script: { run } } });
  const source = fs.readFileSync(path.join(__dirname, '../src/StudentsClient.html'), 'utf8').match(/<script>([\s\S]*)<\/script>/)[1];
  vm.runInContext(source, ctx);
  return { element, refreshes: () => refreshes };
}

test('listed admins keep both controls visible and enabled after a student load failure', () => {
  const { element } = ui(true);
  assert.equal(element('studentReload').hidden, false);
  assert.equal(element('studentReload').disabled, false);
  assert.equal(element('studentImport').hidden, false);
  assert.equal(element('studentImport').disabled, false);
  element('studentsTab').handlers.click();
  assert.equal(element('studentReload').hidden, false);
  assert.equal(element('studentReload').disabled, false);
  assert.equal(element('studentImport').hidden, false);
  assert.equal(element('studentImport').disabled, false);
  assert.equal(element('studentStatus').textContent, 'Test load failure');
});

test('unlisted accounts cannot see or invoke either student control, including after initial load failure', () => {
  const { element } = ui(false);
  for (const id of ['studentImport','studentReload']) {
    assert.equal(element(id).hidden,true);assert.equal(element(id).disabled,true);
    element(id).handlers.click();
  }
  assert.notEqual(element('studentFile').clicked,true);
  assert.match(element('studentImport').title,/admin_privileges/);
  element('studentsTab').handlers.click();
  assert.equal(element('studentStatus').textContent,'Test load failure');
  for (const id of ['studentImport','studentReload']) {
    assert.equal(element(id).hidden,true);assert.equal(element(id).disabled,true);
  }
});

test('clicking Importar XLSX opens the computer file selector for a listed administrator', () => {
  const { element } = ui(true);
  element('studentImport').handlers.click();
  assert.equal(element('studentFile').clicked, true);
});


test('manual refresh invokes the administrator endpoint only for a listed administrator', () => {
  const admin=ui(true);admin.element('studentReload').handlers.click();assert.equal(admin.refreshes(),1);
  const teacher=ui(false);teacher.element('studentReload').handlers.click();assert.equal(teacher.refreshes(),0);
});
