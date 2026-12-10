import ApiClient from './ApiClient.js';

const AiApi = {
  status: () => ApiClient.get('/ai/status'),
  chat: (messages, taskId) => ApiClient.post('/ai/chat', { messages, ...(taskId ? { taskId } : {}) }),
  draftTask: (body) => ApiClient.post('/ai/task-draft', body),
  draftNotice: (body) => ApiClient.post('/ai/notice-draft', body),
  improve: (text, goal) => ApiClient.post('/ai/improve', { text, ...(goal ? { goal } : {}) }),
  feedback: (submissionId) => ApiClient.post('/ai/feedback', { submissionId }),
  search: (query, candidates) => ApiClient.post('/ai/search', { query, candidates }),
};

export default AiApi;
