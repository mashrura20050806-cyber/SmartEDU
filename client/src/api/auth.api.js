import ApiClient from './ApiClient.js';

const AuthApi = {
  /** Demo accounts offered for one-click sign-in. Rejects with status 404 when quick login is switched off. */
  quickAccounts: () => ApiClient.get('/auth/quick-accounts'),
  quickLogin: (key) => ApiClient.post('/auth/quick-login', { key }),
};

export default AuthApi;
