import ApiClient from './ApiClient.js';

const DashboardApi = {
  get: () => ApiClient.get('/dashboard'),
};

export default DashboardApi;
