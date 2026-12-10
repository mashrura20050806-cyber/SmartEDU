import ApiClient from './ApiClient.js';

/** `filters` is { category, subject }; anything empty is left out of the request. */
const withFilters = (path, { category, subject } = {}) => {
  const query = new URLSearchParams();
  if (category) query.set('category', category);
  if (subject) query.set('subject', subject);
  const text = query.toString();
  return text ? `${path}?${text}` : path;
};

const PerformanceApi = {
  mine: (filters) => ApiClient.get(withFilters('/performance/me', filters)),
  forStudent: (studentId, filters) => ApiClient.get(withFilters(`/performance/students/${encodeURIComponent(studentId)}`, filters)),
};

export default PerformanceApi;
