import { accessKey, refreshKey, ownerKey } from './storageKeys';
import axios, { AxiosError, InternalAxiosRequestConfig } from 'axios';

const API_BASE_URL = import.meta.env.VITE_API_URL || '/api';

// The gateway gives up on a service after 10 seconds, so past 15 no answer is coming.
const TIMEOUT_MS = 15_000;

// A 401 from these means the details were wrong, not that the session ran out.
const SIGN_IN_PATHS = ['/auth/login', '/auth/register', '/auth/refresh'];

export const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: TIMEOUT_MS,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Storage is shared across tabs. Bind requests to the person whose data this tab is showing,
// even in the gap before a storage event arrives.
let tabOwner: string | undefined;
export function bindSession(userId?: string) {
  tabOwner = userId;
}

api.interceptors.request.use(
  (config: InternalAxiosRequestConfig & { moneyOwner?: string }) => {
    const token = localStorage.getItem(accessKey);
    if (SIGN_IN_PATHS.includes(config.url ?? '')) return config;
    const owner = config.moneyOwner ?? tabOwner;
    if (owner && owner !== localStorage.getItem(ownerKey)) {
      throw new Error('The signed-in person changed');
    }
    if (token && config.headers) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

function signOut() {
  localStorage.removeItem(ownerKey);
  localStorage.removeItem(accessKey);
  localStorage.removeItem(refreshKey);
  window.location.href = import.meta.env.MODE === 'demo' ? '#/login' : '/login';
}

// A gateway 401 on an original payment means it never reached the bank. A 401 on
// a later status check says nothing about the original, so keep that key open.
export class PaymentSignInError extends Error {}

// A stale account read and a payment can both meet a 401. The server consumes
// a refresh token once. Share its result here and recheck storage across tabs.
const renewals = new Map<string, Promise<void>>();
function renewSession(refreshToken: string) {
  const existing = renewals.get(refreshToken);
  if (existing) return existing;

  const replaced = () => refreshToken !== localStorage.getItem(refreshKey);
  const renew = async () => {
    if (replaced()) return;
    try {
      const { data } = await axios.post(`${API_BASE_URL}/auth/refresh`, { refreshToken }, { timeout: TIMEOUT_MS });
      if (replaced()) return;
      localStorage.setItem(accessKey, data.accessToken);
      localStorage.setItem(refreshKey, data.refreshToken);
    } catch (error) {
      // Without Web Locks another tab can use the token first. Give it time to save the new one.
      const usedElsewhere = !navigator.locks && axios.isAxiosError(error) && error.response?.status === 401;
      for (let i = 0; i < 20 && usedElsewhere && !replaced(); i++) {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      if (!replaced()) throw error;
    }
  };
  const rotation = navigator.locks ? navigator.locks.request('financeflow-renew', renew) : renew();
  const pending = Promise.resolve(rotation).finally(() => renewals.delete(refreshToken));
  renewals.set(refreshToken, pending);
  return pending;
}

// Response interceptor to handle token refresh
api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const originalRequest = error.config as InternalAxiosRequestConfig & { _retry?: boolean };

    if (error.response?.status !== 401 || !originalRequest || SIGN_IN_PATHS.includes(originalRequest.url ?? '')) {
      throw error;
    }

    const payment = /^\/transactions\/(deposit|withdraw|transfer)$/.test(originalRequest.url ?? '');
    const current = () => originalRequest.headers.Authorization === `Bearer ${localStorage.getItem(accessKey)}`;
    const refreshToken = localStorage.getItem(refreshKey);
    if (originalRequest._retry || !refreshToken) {
      if (payment) throw new PaymentSignInError();
      if (current()) signOut();
      throw error;
    }
    originalRequest._retry = true;

    // Another tab may already have renewed this session. The request interceptor
    // checks the owner again before using the new token.
    if (current()) {
      try {
        await renewSession(refreshToken);
      } catch (refreshError) {
        if (payment) throw new PaymentSignInError();
        if (refreshToken === localStorage.getItem(refreshKey) && axios.isAxiosError(refreshError)
          && refreshError.response?.status === 401) signOut();
        throw refreshError;
      }
    }
    if (originalRequest.url === '/auth/logout') {
      originalRequest.data = { refreshToken: localStorage.getItem(refreshKey) };
    }
    // Preserve the original body and Idempotency-Key on the one allowed retry.
    return api(originalRequest);
  }
);

/** True when no usable answer came back, so the request may or may not have been carried out. */
export function gotNoAnswer(error: unknown): boolean {
  return !axios.isAxiosError(error) || !error.response || error.response.status >= 500;
}

/** What went wrong, in words for the person. `fallback` covers a refusal that came without a reason. */
export function describeError(error: unknown, fallback: string): string {
  if (axios.isAxiosError(error)) {
    if (error.code === AxiosError.ECONNABORTED) {
      return 'The server is taking too long to answer. Please try again in a minute.';
    }
    if (gotNoAnswer(error)) {
      return "We can't reach the server right now. Please try again in a minute.";
    }
    const message = error.response?.data?.message;
    if (typeof message === 'string' && message) {
      return message;
    }
  }
  return fallback;
}

export default api;
