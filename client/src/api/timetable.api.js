import ApiClient from './ApiClient.js';

const qs = (params) => {
  const clean = Object.fromEntries(Object.entries(params).filter(([, value]) => value != null && value !== ''));
  const text = new URLSearchParams(clean).toString();
  return text ? `?${text}` : '';
};

const TimetableApi = {
  periods: () => ApiClient.get('/timetable/periods'),
  savePeriods: (periods) => ApiClient.put('/timetable/periods', { periods }),
  mine: (date) => ApiClient.get(`/timetable/me${qs({ date })}`),
  section: (sectionId, date) => ApiClient.get(`/timetable/section/${encodeURIComponent(sectionId)}${qs({ date })}`),
  saveSection: (sectionId, entries) => ApiClient.put(`/timetable/section/${encodeURIComponent(sectionId)}`, { entries }),
  availableTeachers: (date, period) => ApiClient.get(`/timetable/available-teachers${qs({ date, period })}`),
  substitutions: (from, to) => ApiClient.get(`/timetable/substitutions${qs({ from, to })}`),
  uncovered: (from, to) => ApiClient.get(`/timetable/uncovered${qs({ from, to })}`),
  createSubstitution: (body) => ApiClient.post('/timetable/substitutions', body),
  deleteSubstitution: (id) => ApiClient.delete(`/timetable/substitutions/${encodeURIComponent(id)}`),
  leaves: (status) => ApiClient.get(`/timetable/leaves${qs({ status })}`),
  applyLeave: (body) => ApiClient.post('/timetable/leaves', body),
  decideLeave: (id, body) => ApiClient.patch(`/timetable/leaves/${encodeURIComponent(id)}/decision`, body),
  cancelLeave: (id) => ApiClient.post(`/timetable/leaves/${encodeURIComponent(id)}/cancel`, {}),
};

export default TimetableApi;
