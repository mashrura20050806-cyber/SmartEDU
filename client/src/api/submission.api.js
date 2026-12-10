import ApiClient from './ApiClient.js';

const SubmissionApi = {
  submit: (fileId, formData) => ApiClient.postForm(`/files/${encodeURIComponent(fileId)}/submissions`, formData),
  unsubmit: (fileId) => ApiClient.post(`/files/${encodeURIComponent(fileId)}/submissions/unsubmit`, {}),
  listForTask: (fileId) => ApiClient.get(`/files/${encodeURIComponent(fileId)}/submissions`),
  mine: (fileId) => ApiClient.get(`/files/${encodeURIComponent(fileId)}/submissions/mine`),
  myAll: () => ApiClient.get('/submissions/mine'),
  download: (id) => ApiClient.download(`/submissions/${encodeURIComponent(id)}/download`),
  grade: (id, changes) => ApiClient.patch(`/submissions/${encodeURIComponent(id)}`, changes),
  bulkGrade: (fileId, payload) => ApiClient.patch(`/files/${encodeURIComponent(fileId)}/submissions/bulk-grade`, payload),
  listComments: (id) => ApiClient.get(`/submissions/${encodeURIComponent(id)}/comments`),
  addComment: (id, body) => ApiClient.post(`/submissions/${encodeURIComponent(id)}/comments`, { body }),
};

export default SubmissionApi;
