const { z } = require('zod');
const { submitTaskSchema, gradeSubmissionSchema, commentSchema, bulkGradeSchema } = require('../validators/submission.schema');
const submissionService = require('../services/submission.service');
const fileStorage = require('../utils/fileStorage');
const AppError = require('../utils/AppError');

const uuid = (value, message) => {
  const result = z.string().uuid().safeParse(value);
  if (!result.success) throw new AppError(message, 400);
  return result.data;
};

async function submit(req, res, next) {
  try {
    const fileId = uuid(req.params.fileId, 'Invalid task ID.');
    const parsed = submitTaskSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0].message, 400);
    const submission = await submissionService.submitTask(fileId, parsed.data, req.file, req.user);
    res.status(201).json({ data: { submission }, error: null });
  } catch (error) {
    next(error);
  }
}

async function unsubmit(req, res, next) {
  try {
    const fileId = uuid(req.params.fileId, 'Invalid task ID.');
    const submission = await submissionService.unsubmitTask(fileId, req.user);
    res.json({ data: { submission }, error: null });
  } catch (error) {
    next(error);
  }
}

async function listForTask(req, res, next) {
  try {
    const fileId = uuid(req.params.fileId, 'Invalid task ID.');
    const result = await submissionService.listSubmissionsForTask(fileId, req.user);
    res.json({ data: result, error: null });
  } catch (error) {
    next(error);
  }
}

async function mine(req, res, next) {
  try {
    const fileId = uuid(req.params.fileId, 'Invalid task ID.');
    const submission = await submissionService.getMySubmission(fileId, req.user);
    res.json({ data: { submission }, error: null });
  } catch (error) {
    next(error);
  }
}

async function myAll(req, res, next) {
  try {
    const submissions = await submissionService.listMySubmissions(req.user);
    res.json({ data: { submissions }, error: null });
  } catch (error) {
    next(error);
  }
}

async function download(req, res, next) {
  try {
    const id = uuid(req.params.id, 'Invalid submission ID.');
    const submission = await submissionService.downloadSubmission(id, req.user);
    res.setHeader('Content-Type', submission.mimeType);
    res.setHeader('Content-Length', String(submission.sizeBytes));
    res.attachment(submission.originalName);
    const stream = fileStorage.open(submission.storageKey);
    stream.on('error', (error) => {
      if (res.headersSent) {
        res.destroy(error);
        return;
      }
      next(error);
    });
    stream.pipe(res);
  } catch (error) {
    next(error);
  }
}

async function grade(req, res, next) {
  try {
    const id = uuid(req.params.id, 'Invalid submission ID.');
    const parsed = gradeSubmissionSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0].message, 400);
    const submission = await submissionService.gradeSubmission(id, parsed.data, req.user);
    res.json({ data: { submission }, error: null });
  } catch (error) {
    next(error);
  }
}

async function listComments(req, res, next) {
  try {
    const id = uuid(req.params.id, 'Invalid submission ID.');
    const comments = await submissionService.listComments(id, req.user);
    res.json({ data: { comments }, error: null });
  } catch (error) {
    next(error);
  }
}

async function addComment(req, res, next) {
  try {
    const id = uuid(req.params.id, 'Invalid submission ID.');
    const parsed = commentSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0].message, 400);
    const comment = await submissionService.addComment(id, parsed.data.body, req.user);
    res.status(201).json({ data: { comment }, error: null });
  } catch (error) {
    next(error);
  }
}

async function bulkGrade(req, res, next) {
  try {
    const fileId = uuid(req.params.fileId, 'Invalid task ID.');
    const parsed = bulkGradeSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0].message, 400);
    const result = await submissionService.bulkGrade(fileId, parsed.data, req.user);
    res.json({ data: result, error: null });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  submit, unsubmit, listForTask, mine, myAll, download, grade, listComments, addComment, bulkGrade,
};
