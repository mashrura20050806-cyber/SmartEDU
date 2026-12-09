import ApiClient from './ApiClient.js';

const qs = (params) => {
  const query = new URLSearchParams(Object.entries(params).filter(([, value]) => value)).toString();
  return query ? `?${query}` : '';
};

const AttendanceApi = {
  mine: (range = {}) => ApiClient.get(`/attendance/me${qs(range)}`),
  sections: () => ApiClient.get('/attendance/sections'),
  sheet: (sectionId, date, period = 0) => ApiClient.get(`/attendance/section/${encodeURIComponent(sectionId)}${qs({ date, period: period ? String(period) : '' })}`),
  mark: (sectionId, body) => ApiClient.put(`/attendance/section/${encodeURIComponent(sectionId)}`, body),
  report: (sectionId, range = {}) => ApiClient.get(`/attendance/section/${encodeURIComponent(sectionId)}/report${qs(range)}`),
  staffMine: (range = {}) => ApiClient.get(`/attendance/staff/me${qs(range)}`),
  checkIn: () => ApiClient.post('/attendance/staff/check-in', {}),
  checkOut: () => ApiClient.post('/attendance/staff/check-out', {}),
  staffSheet: (date) => ApiClient.get(`/attendance/staff${qs({ date })}`),
  markStaff: (body) => ApiClient.put('/attendance/staff', body),
  staffReport: (range = {}) => ApiClient.get(`/attendance/staff/report${qs(range)}`),
};

export default AttendanceApi;
