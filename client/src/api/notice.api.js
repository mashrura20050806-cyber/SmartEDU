import ApiClient from './ApiClient.js';

const NoticeApi = {
  list: () => ApiClient.get('/notices'),
  create: (notice) => ApiClient.post('/notices', notice),
  update: (id, changes) => ApiClient.patch(`/notices/${encodeURIComponent(id)}`, changes),
  markRead: (ids) => ApiClient.post('/notices/read', { ids }),
  readers: (id) => ApiClient.get(`/notices/${encodeURIComponent(id)}/readers`),
  attach: (id, file) => {
    const body = new FormData();
    body.append('file', file);
    return ApiClient.putForm(`/notices/${encodeURIComponent(id)}/attachment`, body);
  },
  detach: (id) => ApiClient.delete(`/notices/${encodeURIComponent(id)}/attachment`),
  download: (id) => ApiClient.download(`/notices/${encodeURIComponent(id)}/attachment`),
  remove: (id) => ApiClient.delete(`/notices/${encodeURIComponent(id)}`),
};

export default NoticeApi;