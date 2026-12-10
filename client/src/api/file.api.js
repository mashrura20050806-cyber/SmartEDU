import ApiClient from './ApiClient.js';

const FileApi = {
  list: (kind) => ApiClient.get(`/files${kind ? `?kind=${encodeURIComponent(kind)}` : ''}`),
  get: (id) => ApiClient.get(`/files/${encodeURIComponent(id)}`),
  upload: (formData) => ApiClient.postForm('/files', formData),
  download: (id) => ApiClient.download(`/files/${encodeURIComponent(id)}/download`),
  /** `changes` may be a plain object (JSON) or FormData (when swapping the attachment). */
  update: (id, changes) => (changes instanceof FormData
    ? ApiClient.patchForm(`/files/${encodeURIComponent(id)}`, changes)
    : ApiClient.patch(`/files/${encodeURIComponent(id)}`, changes)),
  duplicate: (id) => ApiClient.post(`/files/${encodeURIComponent(id)}/duplicate`, {}),
  remove: (id) => ApiClient.delete(`/files/${encodeURIComponent(id)}`),
};

export default FileApi;
