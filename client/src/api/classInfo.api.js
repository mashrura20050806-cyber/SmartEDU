import ApiClient from './ApiClient.js';

const id = (value) => encodeURIComponent(value);

const ClassInfoApi = {
  sections: () => ApiClient.get('/class-info/sections'),
  mine: () => ApiClient.get('/class-info/me'),
  overview: (sectionId) => ApiClient.get(`/class-info/sections/${id(sectionId)}`),
  update: (sectionId, changes) => ApiClient.put(`/class-info/sections/${id(sectionId)}`, changes),
  progress: (sectionId, { page = 1, limit, search = '', sort = 'roll' } = {}) => {
    const query = new URLSearchParams({ page: String(page), sort });
    if (limit) query.set('limit', String(limit));
    if (search) query.set('search', search);
    return ApiClient.get(`/class-info/sections/${id(sectionId)}/progress?${query}`);
  },
};

export default ClassInfoApi;
