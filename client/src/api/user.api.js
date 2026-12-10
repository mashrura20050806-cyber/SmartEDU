import ApiClient from './ApiClient.js';

const UserApi = {
  list: () => ApiClient.get('/users'),
  create: (user) => ApiClient.post('/users', user),
  importAccounts: (rows) => ApiClient.post('/users/import', { rows }),
  update: (id, changes) => ApiClient.patch(`/users/${encodeURIComponent(id)}`, changes),
  approve: (id, status) => ApiClient.patch(`/users/${encodeURIComponent(id)}/approval`, { status }),
};

export default UserApi;