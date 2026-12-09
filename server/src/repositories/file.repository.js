const DatabaseConnection = require('../core/singletons/DatabaseConnection');

const db = () => DatabaseConnection.getInstance().getClient();

/** The fields every file/task response exposes (never the storage key). */
const FILE_DETAILS = {
  id: true,
  title: true,
  description: true,
  kind: true,
  originalName: true,
  mimeType: true,
  sizeBytes: true,
  dueAt: true,
  points: true,
  topic: true,
  allowLate: true,
  updatedAt: true,
  classId: true,
  sectionId: true,
  uploaderId: true,
  createdAt: true,
  uploader: { select: { id: true, name: true } },
  schoolClass: { select: { id: true, name: true, academicYear: true } },
  section: { select: { id: true, name: true } },
};

const findMany = (where) => db().learningFile.findMany({ where, select: FILE_DETAILS, orderBy: [{ createdAt: 'desc' }] });
const findFirstVisible = (id, visibleWhere) => db().learningFile.findFirst({
  where: { id, ...visibleWhere },
  select: { ...FILE_DETAILS, storageKey: true },
});
const findRaw = (id) => db().learningFile.findUnique({ where: { id } });
const findDetails = (id) => db().learningFile.findUnique({ where: { id }, select: FILE_DETAILS });
const create = (data) => db().learningFile.create({ data, select: FILE_DETAILS });
const update = (id, data) => db().learningFile.update({ where: { id }, data, select: FILE_DETAILS });
const remove = (id) => db().learningFile.delete({ where: { id } });
const submissionStorageKeys = (fileId) => db().taskSubmission.findMany({ where: { fileId }, select: { storageKey: true } });

module.exports = {
  FILE_DETAILS, findMany, findFirstVisible, findRaw, findDetails, create, update, remove, submissionStorageKeys,
};
