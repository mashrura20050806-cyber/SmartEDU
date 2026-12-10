const { z } = require('zod');
const {
  createExamSchema,
  createMarkSchema,
  updateMarkSchema,
  updateExamSchema,
  bulkMarksSchema,
} = require('../validators/marks.schema');
const marksService = require('../services/marks.service');
const reportCardService = require('../services/reportCard.service');
const AppError = require('../utils/AppError');

async function listExams(req, res, next) {
  try {
    const exams = await marksService.listExams(req.user);
    res.json({ data: { exams }, error: null });
  } catch (error) {
    next(error);
  }
}

async function createExam(req, res, next) {
  try {
    const parsed = createExamSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0].message, 400);
    const exam = await marksService.createExam(parsed.data, req.user);
    res.status(201).json({ data: { exam }, error: null });
  } catch (error) {
    next(error);
  }
}

async function getExamMarks(req, res, next) {
  try {
    const examId = z.string().uuid().safeParse(req.params.examId);
    if (!examId.success) throw new AppError('Invalid exam ID.', 400);
    const result = await marksService.getExamMarks(examId.data, req.user);
    res.json({ data: result, error: null });
  } catch (error) {
    next(error);
  }
}

async function createMark(req, res, next) {
  try {
    const examId = z.string().uuid().safeParse(req.params.examId);
    if (!examId.success) throw new AppError('Invalid exam ID.', 400);
    const parsed = createMarkSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0].message, 400);
    const mark = await marksService.createMark(examId.data, parsed.data, req.user);
    res.status(201).json({ data: { mark }, error: null });
  } catch (error) {
    next(error);
  }
}

async function updateMark(req, res, next) {
  try {
    const markId = z.string().uuid().safeParse(req.params.markId);
    if (!markId.success) throw new AppError('Invalid mark ID.', 400);
    const parsed = updateMarkSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0].message, 400);
    const mark = await marksService.updateMark(markId.data, parsed.data, req.user);
    res.json({ data: { mark }, error: null });
  } catch (error) {
    next(error);
  }
}

async function updateExam(req, res, next) {
  try {
    const examId = z.string().uuid().safeParse(req.params.examId);
    if (!examId.success) throw new AppError('Invalid exam ID.', 400);
    const parsed = updateExamSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0].message, 400);
    const exam = await marksService.updateExam(examId.data, parsed.data, req.user);
    res.json({ data: { exam }, error: null });
  } catch (error) {
    next(error);
  }
}

async function deleteExam(req, res, next) {
  try {
    const examId = z.string().uuid().safeParse(req.params.examId);
    if (!examId.success) throw new AppError('Invalid exam ID.', 400);
    const result = await marksService.deleteExam(examId.data, req.user);
    res.json({ data: result, error: null });
  } catch (error) {
    next(error);
  }
}

async function deleteMark(req, res, next) {
  try {
    const markId = z.string().uuid().safeParse(req.params.markId);
    if (!markId.success) throw new AppError('Invalid mark ID.', 400);
    const result = await marksService.deleteMark(markId.data, req.user);
    res.json({ data: result, error: null });
  } catch (error) {
    next(error);
  }
}

async function saveExamMarks(req, res, next) {
  try {
    const examId = z.string().uuid().safeParse(req.params.examId);
    if (!examId.success) throw new AppError('Invalid exam ID.', 400);
    const parsed = bulkMarksSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0].message, 400);
    const result = await marksService.saveExamMarks(examId.data, parsed.data, req.user);
    res.json({ data: result, error: null });
  } catch (error) {
    next(error);
  }
}

async function reportCard(req, res, next) {
  try {
    const year = typeof req.query.year === 'string' && req.query.year.length <= 20 ? req.query.year : undefined;
    let studentId = req.user.id;
    if (req.params.studentId !== 'me') {
      const parsed = z.string().uuid().safeParse(req.params.studentId);
      if (!parsed.success) throw new AppError('Invalid student ID.', 400);
      studentId = parsed.data;
    }
    const card = await reportCardService.getStudentCard(req.user, studentId, year);
    res.json({ data: { card }, error: null });
  } catch (error) {
    next(error);
  }
}

async function sectionReportCards(req, res, next) {
  try {
    const sectionId = z.string().uuid().safeParse(req.params.sectionId);
    if (!sectionId.success) throw new AppError('Invalid section ID.', 400);
    const year = typeof req.query.year === 'string' && req.query.year.length <= 20 ? req.query.year : undefined;
    res.json({ data: await reportCardService.getSectionCards(req.user, sectionId.data, year), error: null });
  } catch (error) {
    next(error);
  }
}

async function mine(req, res, next) {
  try {
    const marks = await marksService.getMyMarks(req.user);
    res.json({ data: { marks }, error: null });
  } catch (error) {
    next(error);
  }
}

async function myTermMarks(req, res, next) {
  try {
    const termMarks = await marksService.getMyTermMarks(req.user);
    res.json({ data: { termMarks }, error: null });
  } catch (error) {
    next(error);
  }
}

async function strugglingStudents(req, res, next) {
  try {
    const threshold = req.query.threshold ? Number(req.query.threshold) : undefined;
    const students = await marksService.getStrugglingStudents(req.user, { threshold });
    res.json({ data: { students }, error: null });
  } catch (error) {
    next(error);
  }
}

async function subjectSummaryMine(req, res, next) {
  try {
    const summary = await marksService.getMySubjectSummary(req.user);
    res.json({ data: { summary }, error: null });
  } catch (error) {
    next(error);
  }
}

async function subjectSummary(req, res, next) {
  try {
    const query = z.object({
      classId: z.string().uuid().optional(),
      sectionId: z.string().uuid().optional(),
    }).safeParse(Object.fromEntries(Object.entries(req.query).filter(([, value]) => value !== '')));
    if (!query.success) throw new AppError('Choose a valid class or section.', 400);
    const summary = await marksService.getSchoolSubjectSummary(req.user, query.data);
    res.json({ data: summary, error: null });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  listExams, createExam, updateExam, deleteExam, getExamMarks, createMark, updateMark, deleteMark, saveExamMarks, mine, myTermMarks, strugglingStudents,
  reportCard, sectionReportCards, subjectSummaryMine, subjectSummary,
};