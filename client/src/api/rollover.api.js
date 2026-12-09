import ApiClient from './ApiClient.js';

const qs = (params) => `?${new URLSearchParams(params).toString()}`;

const RolloverApi = {
  years: () => ApiClient.get('/rollover/years'),
  preview: (fromYear, toYear) => ApiClient.get(`/rollover/preview${qs({ fromYear, toYear })}`),
  prepare: (fromYear, toYear) => ApiClient.post('/rollover/prepare', { fromYear, toYear }),
  apply: (fromYear, toYear, decisions) => ApiClient.post('/rollover/apply', { fromYear, toYear, decisions }),
};

export default RolloverApi;
