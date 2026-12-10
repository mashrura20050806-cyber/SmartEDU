import ApiClient from './ApiClient.js';

const ClassApi = {
  list: (includeArchived = false) => ApiClient.get(`/classes${includeArchived ? '?archived=true' : ''}`),
  setArchived: (id, archived) => ApiClient.post(`/classes/${encodeURIComponent(id)}/archive`, { archived }),
  create: (schoolClass) => ApiClient.post('/classes', schoolClass),
  setupStandard: (academicYear) => ApiClient.post('/classes/standard-setup', { academicYear }),
  update: (id, changes) => ApiClient.patch(`/classes/${encodeURIComponent(id)}`, changes),
};

export default ClassApi;