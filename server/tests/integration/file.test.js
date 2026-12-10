const test = require('node:test');
const assert = require('node:assert/strict');
const fileStorage = require('../../src/utils/fileStorage');
const { startApp, ID } = require('./helpers');

const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');

function uploadForm({ bytes = PDF, type = 'application/pdf', name = 'notes.pdf', fields = {} } = {}) {
  const form = new FormData();
  form.set('title', 'Fractions worksheet');
  form.set('kind', 'MATERIAL');
  form.set('classId', ID.classId);
  Object.entries(fields).forEach(([key, value]) => form.set(key, value));
  form.set('file', new Blob([bytes], { type }), name);
  return form;
}

const teacherScope = {
  'teacherAssignment.findFirst': async () => ({ id: 'assignment' }),
  'schoolClass.findUnique': async () => ({ id: ID.classId }),
};

test('only roles with FILES write access can upload', async () => {
  const app = await startApp();
  try {
    assert.equal((await app.request('POST', '/files', { form: uploadForm() })).status, 401);
    const student = await app.request('POST', '/files', { as: 'STUDENT', form: uploadForm() });
    assert.equal(student.status, 403);
    const principal = await app.request('POST', '/files', { as: 'PRINCIPAL', form: uploadForm() });
    assert.equal(principal.status, 403, 'the principal can view files but not upload them');
  } finally { await app.close(); }
});

test('uploads are limited to PDF and image types, and the bytes must match the declared type', async () => {
  const app = await startApp(teacherScope);
  try {
    const wrongType = await app.request('POST', '/files', {
      as: 'TEACHER', form: uploadForm({ type: 'application/zip', name: 'x.zip' }),
    });
    assert.equal(wrongType.status, 400);
    assert.match(wrongType.body.error.message, /PDF, JPEG, PNG, and WebP/);

    const spoofed = await app.request('POST', '/files', {
      as: 'TEACHER', form: uploadForm({ bytes: Buffer.from('MZ not really a pdf') }),
    });
    assert.equal(spoofed.status, 400);
    assert.match(spoofed.body.error.message, /do not match/);

    const empty = await app.request('POST', '/files', { as: 'TEACHER', form: uploadForm({ bytes: Buffer.alloc(0) }) });
    assert.equal(empty.status, 400);
    assert.match(empty.body.error.message, /empty/);
  } finally { await app.close(); }
});

test('a valid PDF is stored once and recorded against the chosen class', async () => {
  const saved = [];
  const originalSave = fileStorage.save;
  fileStorage.save = async (key, buffer) => { saved.push({ key, size: buffer.length }); };
  const app = await startApp({
    ...teacherScope,
    'learningFile.create': async ({ data }) => ({ id: 'new-file', ...data, uploader: { id: ID.teacher, name: 'Tess Teacher' } }),
  });
  try {
    const response = await app.request('POST', '/files', { as: 'TEACHER', form: uploadForm() });
    assert.equal(response.status, 201);
    assert.equal(response.body.data.file.classId, ID.classId);
    assert.equal(response.body.data.file.mimeType, 'application/pdf');
    assert.equal(saved.length, 1);
    assert.match(saved[0].key, /^[0-9a-f-]{36}\.pdf$/);
    assert.equal(saved[0].size, PDF.length);
  } finally {
    fileStorage.save = originalSave;
    await app.close();
  }
});

test('a teacher cannot upload to a class they are not assigned to', async () => {
  const app = await startApp({
    'schoolClass.findUnique': async () => ({ id: ID.classId }),
    'teacherAssignment.findFirst': async () => null,
    'section.findFirst': async () => null,
  });
  try {
    const response = await app.request('POST', '/files', { as: 'TEACHER', form: uploadForm() });
    assert.equal(response.status, 403);
    assert.match(response.body.error.message, /assigned classes/);
  } finally { await app.close(); }
});

test('students only find files shared with their own class and section', async () => {
  let visibility;
  const app = await startApp({
    'user.findUnique': async ({ where }) => (where.id === ID.student
      ? { id: ID.student, role: 'STUDENT', status: 'ACTIVE', name: 'Sam', email: 's@x.test', institutionalId: 'STU-1', sectionId: ID.sectionId, section: { classId: ID.classId } }
      : null),
    'learningFile.findFirst': async ({ where }) => { visibility = where; return null; },
  });
  try {
    const response = await app.request('GET', `/files/${ID.classId}/download`, { as: 'STUDENT' });
    assert.equal(response.status, 404);
    assert.deepEqual(visibility.OR[1], { classId: ID.classId, OR: [{ sectionId: null }, { sectionId: ID.sectionId }] });
  } finally { await app.close(); }
});
