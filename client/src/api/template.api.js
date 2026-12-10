import ApiClient from './ApiClient.js';

const TemplateApi = {
  list: (all = false) => ApiClient.get(`/task-templates${all ? '?all=true' : ''}`),
  update: (id, changes) => ApiClient.patch(`/task-templates/${encodeURIComponent(id)}`, changes),
  create: (template) => ApiClient.post('/task-templates', template),
  remove: (id) => ApiClient.delete(`/task-templates/${encodeURIComponent(id)}`),
  apply: (id, target) => ApiClient.post(`/task-templates/${encodeURIComponent(id)}/apply`, target),
};

export default TemplateApi;
