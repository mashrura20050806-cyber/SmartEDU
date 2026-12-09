import ApiClient, { API_PREFIX } from './ApiClient.js';

const NotificationApi = {
  list: (unreadOnly, before) => {
    const params = new URLSearchParams();
    if (unreadOnly) params.set('unread', 'true');
    if (before) params.set('before', before);
    const text = params.toString();
    return ApiClient.get(`/notifications${text ? `?${text}` : ''}`);
  },
  remove: (id) => ApiClient.delete(`/notifications/${encodeURIComponent(id)}`),
  clearRead: () => ApiClient.delete('/notifications/read'),
  unreadCount: () => ApiClient.get('/notifications/unread-count'),
  markRead: (id) => ApiClient.patch(`/notifications/${encodeURIComponent(id)}/read`, {}),
  markAllRead: () => ApiClient.post('/notifications/read-all', {}),
  /** Opens the live Server-Sent Events stream (cookies ride along, same as every other call). */
  openStream: () => new EventSource(`${API_PREFIX}/notifications/stream`, { withCredentials: true }),
};

export default NotificationApi;
