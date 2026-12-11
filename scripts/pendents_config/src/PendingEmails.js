const PENDING_EMAIL_SHEET = 'pendents_email_deliveries';
const PENDING_EMAIL_HEADERS = ['batch_id', 'student_id', 'student_name', 'status', 'recipients_count', 'plan_file_id', 'created_by', 'created_at', 'sent_at', 'last_error'];
const PENDING_EMAIL_TEMPLATE_VERSION = 1;

function assertPendingEmailAdmin_() {
  assertAllowedUser_();
  if (!canManageStudentImports_()) throw new Error('Cal tenir permisos a admin_privileges per enviar correus.');
}

function pendingEmailAddress_(value) {
  const email = String(value || '').trim().toLowerCase();
  return /^[^\s<>,;@]+@[^\s<>,;@]+\.[^\s<>,;@]+$/.test(email) ? email : '';
}

function pendingEmailHtml_(text) {
  return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function buildPendingEmailMessage_(student) {
  const introduction = 'Després de les vacances començarà el procés d’avaluació de les matèries pendents de cursos anteriors. Per això, és molt important que cada alumne tingui clar quines matèries ha de recuperar i quins són els criteris de recuperació de cadascuna.';
  const ending = 'Cal seguir els criteris indicats per recuperar cada matèria. Si detecteu alguna errada en la relació de matèries pendents o teniu qualsevol dubte, l’alumne ha de posar-se en contacte amb el professor que actualment imparteix aquesta matèria.';
  const subject = 'Matèries pendents i criteris de recuperació — ' + student.name.replace(/[\r\n]/g, ' ');
  const body = ['Hola, ' + student.name + ',', 'Benvolguda família,', introduction,
    'Us demanem que reviseu amb atenció la informació següent:', ...student.subjects.map(item =>
      item.name + ' — ' + item.level + '\nCriteris de recuperació:\n' + item.criteria), ending, 'Atentament,\nL’equip docent'].join('\n\n');
  const p = text => '<p>' + pendingEmailHtml_(text).replace(/\n/g, '<br>') + '</p>';
  const htmlBody = '<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.6;color:#182b45">'
    + p('Hola, ' + student.name + ',\nBenvolguda família,') + p(introduction)
    + p('Us demanem que reviseu amb atenció la informació següent:')
    + student.subjects.map(item => '<section style="margin:20px 0"><h3 style="font-size:16px">'
      + pendingEmailHtml_(item.name + ' — ' + item.level) + '</h3><strong>Criteris de recuperació:</strong>'
      + p(item.criteria) + '</section>').join('') + p(ending) + p('Atentament,\nL’equip docent') + '</div>';
  return { subject, body, htmlBody };
}

function buildPendingEmailPlan_(assignments, config, contacts) {
  const bySubject = new Map(config.map(row => [row.id, row]));
  const byStudent = new Map();
  assignments.forEach(row => {
    if (!row.student_id || !String(row.student_name || '').trim()) throw new Error('Hi ha un alumne sense identificador o nom a la taula de pendents.');
    const subject = bySubject.get(row.subject_id);
    if (!subject || !subject.assignatura || !LEVELS.includes(subject.nivell)) {
      throw new Error('La matèria ' + row.subject_id + ' d’un alumne no existeix a Assignatures. Corregeix la taula abans d’enviar.');
    }
    if (!byStudent.has(row.student_id)) byStudent.set(row.student_id, {
      studentId: row.student_id, name: row.student_name, email: row.student_email, subjects: [], issues: []
    });
    const student = byStudent.get(row.student_id);
    if (student.name !== row.student_name || String(student.email).trim().toLowerCase() !== String(row.student_email).trim().toLowerCase()) {
      throw new Error('L’alumne ' + row.student_id + ' té noms o correus diferents a la taula de pendents. Revisa les dades abans d’enviar.');
    }
    if (!student.subjects.some(item => item.id === subject.id)) student.subjects.push({ id: subject.id,
      name: subject.assignatura, level: subject.nivell,
      criteria: subject.criteris_recuperacio && subject.criteris_recuperacio.trim() ? subject.criteris_recuperacio : 'Criteris de recuperació pendents de publicar.',
      missingCriteria: !String(subject.criteris_recuperacio || '').trim() });
  });
  const contactsByStudent = new Map();
  contacts.forEach(row => {
    const studentId = String(row.student_id || '').trim();
    if (!contactsByStudent.has(studentId)) contactsByStudent.set(studentId, []);
    contactsByStudent.get(studentId).push({ id: String(row.contact_id || '').trim(),
      name: String(row.contact_name || '').trim(), email: String(row.contact_email || '').trim(),
      source: String(row.contact_source || '').trim() });
  });
  const students = Array.from(byStudent.values()).sort((a, b) => a.name.localeCompare(b.name, 'ca') || a.studentId.localeCompare(b.studentId));
  students.forEach(student => {
    const ownEmail = pendingEmailAddress_(student.email);
    if (!ownEmail) student.issues.push('Correu de l’alumne absent o no vàlid.');
    const addresses = [ownEmail];
    const familyContacts = (contactsByStudent.get(student.studentId) || []).filter(contact =>
      contact.email || (contact.source !== 'authorization_emergency' && (contact.id || contact.name)));
    if (!familyContacts.length) student.issues.push('No hi ha contactes amb correu electrònic.');
    const contactsWithEmail = new Set(familyContacts.filter(contact => pendingEmailAddress_(contact.email))
      .map(contact => contact.id).filter(Boolean));
    familyContacts.forEach(contact => {
      const address = pendingEmailAddress_(contact.email);
      if (address) addresses.push(address);
      else if (contact.email) student.issues.push('Correu de contacte no vàlid: ' + contact.email);
      else if (!contactsWithEmail.has(contact.id)) student.issues.push('El contacte «' + (contact.name || 'ID ' + contact.id) + '» no té correu electrònic.');
    });
    student.issues = Array.from(new Set(student.issues));
    student.recipients = Array.from(new Set(addresses.filter(Boolean)));
    if (student.recipients.length > 50) throw new Error('L’alumne ' + student.name + ' supera el límit de 50 destinataris per missatge.');
    student.subjects.sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level) || a.name.localeCompare(b.name, 'ca'));
    Object.assign(student, buildPendingEmailMessage_(student));
    if (student.body.length > 180000 || student.htmlBody.length > 180000) throw new Error('El correu de ' + student.name + ' és massa llarg. Revisa els criteris de recuperació.');
  });
  return { version: PENDING_EMAIL_TEMPLATE_VERSION, students, revision: studentImportDigest_(students) };
}

function readPendingEmailPlan_() {
  const grades = openLogicalTableSpreadsheet_('Grades');
  const contacts = getRequiredSheet_(openLogicalTableSpreadsheet_('Dinantia'), 'contacts_cache');
  const values = contacts.getDataRange().getValues();
  const headers = values[0].map(value => String(value).trim());
  if (!headers.includes('student_id') || !headers.includes('contact_email')) throw new Error('contacts_cache ha de contenir student_id i contact_email.');
  const source = values.slice(1).map(row => {
    const contact = {};
    ['student_id', 'contact_email', 'contact_id', 'contact_name', 'contact_source'].forEach(header => {
      contact[header] = headers.includes(header) ? row[headers.indexOf(header)] : '';
    });
    return contact;
  });
  return buildPendingEmailPlan_(readStudentPendingRows_(getOrCreateStudentPendingSheet_(grades)),
    readConfigurationRows_(getRequiredSheet_(grades, CONFIG_SHEET)), source);
}

function getPendingEmailLedger_() {
  const grades = openLogicalTableSpreadsheet_('Grades');
  let sheet = grades.getSheetByName(PENDING_EMAIL_SHEET);
  if (!sheet) sheet = grades.insertSheet(PENDING_EMAIL_SHEET);
  if (sheet.getMaxColumns() < PENDING_EMAIL_HEADERS.length) sheet.insertColumnsAfter(sheet.getMaxColumns(), PENDING_EMAIL_HEADERS.length - sheet.getMaxColumns());
  if (!sheet.getLastRow()) {
    sheet.getRange(1, 1, 1, PENDING_EMAIL_HEADERS.length).setValues([PENDING_EMAIL_HEADERS]); sheet.setFrozenRows(1);
  }
  const values = sheet.getDataRange().getValues();
  const headers = values[0].map(value => String(value).trim());
  if (headers.length !== PENDING_EMAIL_HEADERS.length || !PENDING_EMAIL_HEADERS.every((header, index) => headers[index] === header)) throw new Error('Columnes incorrectes a ' + PENDING_EMAIL_SHEET + '.');
  const rows = [];
  values.slice(1).forEach((value, index) => {
    if (!value.some(cell => cell !== '' && cell !== null)) return;
    const row = { _row: index + 2 };
    PENDING_EMAIL_HEADERS.forEach((header, column) => { row[header] = value[column]; });
    if (typeof row.student_id === 'number' && !Number.isSafeInteger(row.student_id)) {
      throw new Error('Un identificador d’alumne del registre ha perdut precisió numèrica. Revisa’l com a text abans de reprendre l’enviament.');
    }
    ['batch_id', 'student_id', 'status', 'plan_file_id', 'created_by'].forEach(header => {
      row[header] = String(row[header] == null ? '' : row[header]).trim();
    });
    if (!row.batch_id || !row.student_id || !['PENDING', 'SENDING', 'SENT', 'UNCERTAIN'].includes(row.status)) throw new Error('Registre d’enviament incorrecte. Revisa ' + PENDING_EMAIL_SHEET + '.');
    rows.push(row);
  });
  return { sheet, rows };
}

function pendingEmailProgress_(batchId, rows) {
  const items = rows.filter(row => row.batch_id === batchId);
  if (!items.length) throw new Error('No s’ha trobat l’enviament.');
  return { batchId, total: items.length, sent: items.filter(row => row.status === 'SENT').length,
    uncertain: items.filter(row => row.status === 'UNCERTAIN').length,
    uncertainStudents: items.filter(row => row.status === 'UNCERTAIN').map(row => ({ studentId: row.student_id, name: row.student_name, error: row.last_error })),
    pending: items.filter(row => ['PENDING', 'SENDING'].includes(row.status)).length };
}

function readStoredPendingEmailPlan_(rows, batchId) {
  const items = rows.filter(row => row.batch_id === batchId);
  if (!items.length || new Set(items.map(row => row.plan_file_id)).size !== 1) throw new Error('Pla d’enviament incorrecte.');
  const plan = JSON.parse(DriveApp.getFileById(String(items[0].plan_file_id)).getBlob().getDataAsString('UTF-8'));
  if (plan.batchId !== batchId || plan.version !== PENDING_EMAIL_TEMPLATE_VERSION || !Array.isArray(plan.students)) throw new Error('Pla d’enviament incompatible.');
  const ids = new Set();
  plan.students.forEach(student => {
    if (!student.studentId || ids.has(student.studentId) || !Array.isArray(student.recipients) || student.recipients.length > 50
      || student.recipients.some(email => pendingEmailAddress_(email) !== email) || !student.subject || !student.body || !student.htmlBody) throw new Error('Contingut del pla d’enviament incorrecte.');
    ids.add(student.studentId);
  });
  if (new Set(items.map(row => String(row.student_id))).size !== items.length) throw new Error('Hi ha alumnes duplicats al registre d’enviament.');
  if (items.some(row => !plan.students.some(student => student.studentId === row.student_id && student.recipients.length === Number(row.recipients_count)))) throw new Error('El registre no coincideix amb el pla d’enviament.');
  return plan;
}

function getPendentsEmailPreview() {
  assertPendingEmailAdmin_();
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    const ledger = getPendingEmailLedger_();
    const active = ledger.rows.find(row => ['PENDING', 'SENDING'].includes(row.status));
    const plan = active ? readStoredPendingEmailPlan_(ledger.rows, active.batch_id) : readPendingEmailPlan_();
    const ready = plan.students.filter(student => student.recipients.length);
    const progress = active ? pendingEmailProgress_(active.batch_id, ledger.rows) : null;
    const recipients = active ? ledger.rows.filter(row => row.batch_id === active.batch_id && ['PENDING', 'SENDING'].includes(row.status))
      .reduce((sum, row) => sum + Number(row.recipients_count), 0) : ready.reduce((sum, student) => sum + student.recipients.length, 0);
    return { revision: plan.revision, totalStudents: plan.students.length, readyStudents: ready.length,
      skippedStudents: plan.students.length - ready.length, recipients, quota: MailApp.getRemainingDailyQuota(),
      missingCriteria: plan.students.reduce((sum, student) => sum + student.subjects.filter(subject => subject.missingCriteria).length, 0),
      students: plan.students.map(student => ({ studentId: student.studentId, name: student.name, recipients: student.recipients,
        subjects: student.subjects.map(subject => subject.name + ' — ' + subject.level), issues: student.issues })),
      sampleSubject: ready.length ? ready[0].subject : '', sampleBody: ready.length ? ready[0].body : '', progress };
  } finally { lock.releaseLock(); }
}

function startPendentsEmailBatch(payload) {
  assertPendingEmailAdmin_();
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    if (!payload || payload.confirmed !== true || typeof payload.revision !== 'string') throw new Error('Cal confirmar l’enviament.');
    const ledger = getPendingEmailLedger_();
    if (ledger.rows.some(row => ['PENDING', 'SENDING'].includes(row.status))) throw new Error('Ja hi ha un enviament pendent. Torna a obrir el botó de correu per reprendre’l.');
    const plan = readPendingEmailPlan_();
    if (plan.revision !== payload.revision) throw new Error('Les dades o els contactes han canviat. Torna a revisar l’enviament.');
    const ready = plan.students.filter(student => student.recipients.length);
    if (!ready.length) throw new Error('No hi ha alumnes amb destinataris vàlids.');
    const recipientCount = ready.reduce((sum, student) => sum + student.recipients.length, 0);
    if (MailApp.getRemainingDailyQuota() < recipientCount) throw new Error('Quota diària insuficient per a tots els destinataris. Torna-ho a provar quan es renovi la quota.');
    const batchId = Utilities.getUuid();
    plan.batchId = batchId;
    const file = DriveApp.createFile('pendents_email_' + batchId + '.json', JSON.stringify(plan), 'application/json');
    try {
      const createdBy = String(Session.getActiveUser().getEmail()).trim().toLowerCase();
      const values = ready.map(student => [batchId, student.studentId, sheetText_(student.name), 'PENDING', student.recipients.length, file.getId(), createdBy, new Date(), '', '']);
      const start = ledger.sheet.getLastRow() + 1;
      if (ledger.sheet.getMaxRows() < start + values.length - 1) ledger.sheet.insertRowsAfter(ledger.sheet.getMaxRows(), start + values.length - 1 - ledger.sheet.getMaxRows());
      writePendingEmailRows_(ledger.sheet, start, values);
      SpreadsheetApp.flush();
    } catch (error) {
      // A write may have reached Sheets despite a transport failure. Keep the plan
      // if any delivery row references it, so a later confirmed resume can recover.
      if (!getPendingEmailLedger_().rows.some(row => row.batch_id === batchId)) file.setTrashed(true);
      throw error;
    }
    return { batchId, total: ready.length, sent: 0, uncertain: 0, pending: ready.length };
  } finally { lock.releaseLock(); }
}

function writePendingEmailRows_(sheet, start, values) {
  // Sheets must not interpret canonical IDs as numbers (including leading zeros).
  sheet.getRange(start, 1, values.length, 4).setNumberFormat('@');
  sheet.getRange(start, 6, values.length, 2).setNumberFormat('@');
  sheet.getRange(start, 1, values.length, PENDING_EMAIL_HEADERS.length).setValues(values);
}

function writePendingEmailDelivery_(sheet, row) {
  writePendingEmailRows_(sheet, row._row, [PENDING_EMAIL_HEADERS.map(header =>
    typeof row[header] === 'string' ? sheetText_(row[header]) : row[header])]);
  SpreadsheetApp.flush();
}

function processPendentsEmailBatch(payload) {
  assertPendingEmailAdmin_();
  if (!payload || payload.confirmed !== true || typeof payload.batchId !== 'string') throw new Error('Cal confirmar l’enviament.');
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    const ledger = getPendingEmailLedger_();
    const progress = pendingEmailProgress_(payload.batchId, ledger.rows);
    const plan = readStoredPendingEmailPlan_(ledger.rows, payload.batchId);
    const items = ledger.rows.filter(row => row.batch_id === payload.batchId);
    // Any SENDING state left by an interrupted call is uncertain: never resend it automatically.
    items.filter(row => row.status === 'SENDING').forEach(row => {
      row.status = 'UNCERTAIN'; row.last_error = 'Enviament interromput: comprova el correu abans de repetir-lo.';
      writePendingEmailDelivery_(ledger.sheet, row);
    });
    const started = Date.now(); let processed = 0; let waitingQuota = false;
    for (const row of items.filter(item => item.status === 'PENDING')) {
      if (processed >= 10 || Date.now() - started > 45000) break;
      const student = plan.students.find(item => item.studentId === row.student_id);
      if (MailApp.getRemainingDailyQuota() < student.recipients.length) { waitingQuota = true; break; }
      row.status = 'SENDING'; row.last_error = '';
      writePendingEmailDelivery_(ledger.sheet, row);
      let delivered = false;
      try {
        const message = { to: student.recipients[0], subject: student.subject, body: student.body, htmlBody: student.htmlBody, name: 'L’equip docent' };
        if (student.recipients.length > 1) message.bcc = student.recipients.slice(1).join(',');
        MailApp.sendEmail(message);
        delivered = true;
      } catch (error) {
        row.last_error = String(error && error.message || error).slice(0, 2000);
      }
      row.status = delivered ? 'SENT' : 'UNCERTAIN'; row.sent_at = delivered ? new Date() : '';
      writePendingEmailDelivery_(ledger.sheet, row);
      processed++;
    }
    return Object.assign(pendingEmailProgress_(progress.batchId, ledger.rows), { waitingQuota });
  } finally { lock.releaseLock(); }
}

function authorizePendentsEmailServices() {
  assertAllowedUser_();
  if (!canImport_()) throw new Error('Executa aquesta autorització amb el compte propietari admindomini.');
  return { ok: true, remainingQuota: MailApp.getRemainingDailyQuota(), message: 'Permís de correu verificat. No s’ha enviat cap missatge.' };
}
