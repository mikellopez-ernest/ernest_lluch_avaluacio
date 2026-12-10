const PENDENTS_XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const PENDENTS_EXPORT_COLUMNS = {
  subjects: [
    { key: 'nivell', label: 'Nivell' }, { key: 'assignatura', label: 'Assignatura' },
    { key: 'departament', label: 'Departament' }, { key: 'criteris_recuperacio', label: 'Criteris de recuperació' },
    { key: 'updated_by_name', label: 'Últim canvi per' }, { key: 'updated_at', label: 'Últim canvi el', date: true }
  ],
  students: [
    { key: 'student_id', label: 'ID alumne' }, { key: 'student_name', label: 'Alumne/a' },
    { key: 'student_email', label: 'Correu' }, { key: 'student_group', label: 'Grup' },
    { key: 'subject_name', label: 'Assignatura' }, { key: 'subject_level', label: 'Curs' }
  ]
};

function createPendentsXlsx(payload) {
  assertAllowedUser_();
  const data = validatePendentsExport_(payload);
  return buildPendentsXlsx_(data);
}

function validatePendentsExport_(payload) {
  const kind = payload && payload.kind;
  if (!Object.prototype.hasOwnProperty.call(PENDENTS_EXPORT_COLUMNS, kind)) throw new Error('Pestanya d’exportació incorrecta.');
  if (!Array.isArray(payload.rows) || !payload.rows.length) throw new Error('No hi ha dades visibles per exportar.');
  if (payload.rows.length > 50000) throw new Error('L’exportació admet com a màxim 50.000 files.');
  const columns = PENDENTS_EXPORT_COLUMNS[kind];
  let characters = 0;
  const rows = payload.rows.map(row => {
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error('Fila d’exportació incorrecta.');
    const record = {};
    columns.forEach(column => {
      const input = row[column.key] == null ? '' : row[column.key];
      if (!['string', 'number', 'boolean'].includes(typeof input) || (typeof input === 'number' && !Number.isFinite(input))) {
        throw new Error('Valor d’exportació incorrecte.');
      }
      const value = String(input);
      if (value.length > 50000) throw new Error('Valor d’exportació massa llarg.');
      characters += value.length;
      if (characters > 8000000) throw new Error('Les dades són massa grans. Redueix-les amb els filtres abans d’exportar.');
      if (column.date && value && !/^\d{4}-\d{2}-\d{2}T/.test(value)) throw new Error('Data d’exportació incorrecta.');
      if (column.date && value && !Number.isFinite(new Date(value).getTime())) throw new Error('Data d’exportació incorrecta.');
      record[column.key] = value;
    });
    return record;
  });
  // Fixed schemas whitelist the fields this domain user can already view/edit.
  // Hidden IDs, arbitrary properties, client labels and filenames are never exported.
  return { columns, rows, sheetName: kind === 'subjects' ? 'Assignatures' : 'Alumnes',
    fileName: kind === 'subjects' ? 'pendents_assignatures_visibles.xlsx' : 'pendents_alumnes_visibles.xlsx' };
}

function buildPendentsXlsx_(data) {
  let spreadsheet; let result;
  try {
    spreadsheet = SpreadsheetApp.create(data.fileName.replace(/\.xlsx$/i, ''));
    spreadsheet.setSpreadsheetTimeZone('Europe/Madrid');
    const sheet = spreadsheet.getSheets()[0];
    sheet.setName(data.sheetName);
    const values = [data.columns.map(column => column.label)].concat(data.rows.map(row => data.columns.map(column =>
      column.date && row[column.key] ? new Date(row[column.key]) : sheetText_(row[column.key]))));
    if (sheet.getMaxRows() < values.length) sheet.insertRowsAfter(sheet.getMaxRows(), values.length - sheet.getMaxRows());
    // Plain-text formatting preserves IDs and leading zeros; dates retain real datetime cells.
    const range = sheet.getRange(1, 1, values.length, data.columns.length);
    range.setNumberFormat('@');
    range.setValues(values).setFontFamily('Arial').setFontSize(10).setVerticalAlignment('top').setWrap(true);
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, data.columns.length).setFontWeight('bold').setBackground('#e7f3f1')
      .setFontColor('#102027').setWrap(true);
    data.columns.forEach((column, index) => {
      const longest = Math.max(column.label.length, ...data.rows.slice(0, 1000).map(row => row[column.key].split('\n').reduce((n, line) => Math.max(n, line.length), 0)));
      sheet.setColumnWidth(index + 1, Math.max(90, Math.min(360, longest * 7 + 24)));
      if (column.date) sheet.getRange(2, index + 1, data.rows.length, 1).setNumberFormat('dd/MM/yyyy HH:mm:ss');
    });
    SpreadsheetApp.flush();
    const response = UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(spreadsheet.getId())
      + '/export?mimeType=' + encodeURIComponent(PENDENTS_XLSX_MIME), {
      headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true
    });
    if (response.getResponseCode() !== 200) throw new Error('No s’ha pogut generar el fitxer XLSX (' + response.getResponseCode() + ').');
    const bytes = response.getBlob().getBytes();
    if (!bytes.length) throw new Error('El fitxer XLSX generat és buit.');
    return result = { fileName: data.fileName, mimeType: PENDENTS_XLSX_MIME, base64: Utilities.base64Encode(bytes) };
  } finally {
    if (spreadsheet) {
      try { DriveApp.getFileById(spreadsheet.getId()).setTrashed(true); }
      catch (error) {
        if (result) result.cleanupWarning = 'El fitxer s’ha exportat, però no s’ha pogut enviar el full temporal a la paperera.';
        console.error('No s’ha pogut enviar a la paperera el full temporal d’exportació.');
      }
    }
  }
}

function authorizePendentsXlsxExportServices() {
  assertAllowedUser_();
  if (!canImport_()) throw new Error('Executa aquesta autorització amb el compte propietari admindomini.');
  const result = createPendentsXlsx({ kind: 'students', rows: [{ student_id: '001', student_name: 'Prova XLSX',
    student_email: '', student_group: '2n ESO A', subject_name: 'Matemàtiques', subject_level: '1r ESO' }] });
  if (result.cleanupWarning) throw new Error(result.cleanupWarning);
  return { ok: true, fileName: result.fileName, message: 'Creació, exportació XLSX i neteja del full temporal verificades.' };
}
