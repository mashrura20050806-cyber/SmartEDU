import ApiClient from './ApiClient.js';

const AuditApi = {
  /** Filters: take, cursor, action, search, from, to (YYYY-MM-DD). Empty ones are left out of the request. */
  list: (params = {}) => {
    const query = new URLSearchParams(
      Object.entries(params).filter(([, value]) => value !== undefined && value !== null && value !== ''),
    ).toString();
    return ApiClient.get(`/audit-logs${query ? `?${query}` : ''}`);
  },
};

export default AuditApi;
