export const API_PREFIX = import.meta.env.VITE_API_URL || '/api/v1';

const sleep = (ms) => new Promise((resolve) => { window.setTimeout(resolve, ms); });

// Short rate-limit windows mean a quick wait usually clears the block, so safe GETs retry once on their own.
const MAX_AUTO_RETRY_SECONDS = 5;

async function request(path, options = {}, attempt = 0) {
  let response;
  try {
    response = await fetch(`${API_PREFIX}${path}`, {
      credentials: 'include',
      ...options,
      headers: {
        ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
        ...options.headers,
      },
    });
  } catch {
    throw new Error('Cannot reach the SmartEDU API. Start it with `npm run dev` from the project root, then try again.');
  }
  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error('The server returned an invalid response.');
  }

  if (!response.ok) {
    const retryAfter = Number(result?.error?.retryAfter || response.headers.get('Retry-After')) || 0;
    const isGet = !options.method || options.method === 'GET';
    if (response.status === 429 && isGet && attempt === 0 && retryAfter > 0 && retryAfter <= MAX_AUTO_RETRY_SECONDS) {
      await sleep(retryAfter * 1000 + 100);
      return request(path, options, attempt + 1);
    }
    const error = new Error(result?.error?.message || 'The request could not be completed.');
    error.status = response.status;
    // A 401 anywhere but the sign-in screens means the session ended (expired, suspended, password changed).
    if (response.status === 401 && !/^\/auth\/(login|me|quick|register|forgot|reset|generate)/.test(path)) {
      window.dispatchEvent(new CustomEvent('smartedu:session-ended'));
    }
    if (retryAfter) error.retryAfter = retryAfter;
    throw error;
  }

  return result?.data;
}

async function download(path) {
  let response;
  try {
    response = await fetch(`${API_PREFIX}${path}`, { credentials: 'include' });
  } catch {
    throw new Error('Cannot reach the SmartEDU API. Start it with `npm run dev` from the project root, then try again.');
  }
  if (!response.ok) {
    let message = 'The request could not be completed.';
    try {
      const result = await response.json();
      message = result?.error?.message || message;
    } catch {
      message = 'The server returned an invalid response.';
    }
    const error = new Error(message);
    error.status = response.status;
    throw error;
  }
  return response.blob();
}

const ApiClient = {
  get: (path) => request(path),
  post: (path, body) => request(path, { method: 'POST', body: JSON.stringify(body) }),
  postForm: (path, body) => request(path, { method: 'POST', body }),
  patchForm: (path, body) => request(path, { method: 'PATCH', body }),
  putForm: (path, body) => request(path, { method: 'PUT', body }),
  patch: (path, body) => request(path, { method: 'PATCH', body: JSON.stringify(body) }),
  put: (path, body) => request(path, { method: 'PUT', body: JSON.stringify(body) }),
  delete: (path) => request(path, { method: 'DELETE' }),
  download,
};

export default ApiClient;