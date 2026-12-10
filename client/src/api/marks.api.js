import ApiClient from './ApiClient.js';

const MarksApi = {
  listExams: () => ApiClient.get('/marks/exams'),
  createExam: (exam) => ApiClient.post('/marks/exams', exam),
  reportCard: (studentId, year) => ApiClient.get(`/marks/report-card/${encodeURIComponent(studentId)}${year ? `?year=${encodeURIComponent(year)}` : ''}`),
  sectionReportCards: (sectionId, year) => ApiClient.get(`/marks/report-card/section/${encodeURIComponent(sectionId)}${year ? `?year=${encodeURIComponent(year)}` : ''}`),
  updateExam: (examId, changes) => ApiClient.patch(`/marks/exams/${encodeURIComponent(examId)}`, changes),
  deleteExam: (examId) => ApiClient.delete(`/marks/exams/${encodeURIComponent(examId)}`),
  saveExamMarks: (examId, marks) => ApiClient.put(`/marks/exams/${encodeURIComponent(examId)}/marks`, { marks }),
  deleteMark: (markId) => ApiClient.delete(`/marks/${encodeURIComponent(markId)}`),
  examMarks: (examId) => ApiClient.get(`/marks/exams/${encodeURIComponent(examId)}/marks`),
  createMark: (examId, mark) => ApiClient.post(`/marks/exams/${encodeURIComponent(examId)}/marks`, mark),
  updateMark: (markId, changes) => ApiClient.patch(`/marks/${encodeURIComponent(markId)}`, changes),
  mine: () => ApiClient.get('/marks/me'),
  myTermMarks: () => ApiClient.get('/marks/terms/me'),
  mySummary: () => ApiClient.get('/marks/summary/me'),
  schoolSummary: ({ classId, sectionId } = {}) => {
    const query = new URLSearchParams(Object.entries({ classId, sectionId }).filter(([, value]) => value)).toString();
    return ApiClient.get(`/marks/summary${query ? `?${query}` : ''}`);
  },
  strugglingStudents: (threshold) => ApiClient.get(`/marks/struggling${threshold ? `?threshold=${threshold}` : ''}`),
};

export default MarksApi;