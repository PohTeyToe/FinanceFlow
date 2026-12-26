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

// Request interceptor to add auth token
api.interceptors.request.use(
  (config: InternalAxiosRequestConfig) => {
    const token = localStorage.getItem('accessToken');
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
  localStorage.removeItem('accessToken');
  localStorage.removeItem('refreshToken');
  window.location.href = '/login';
}

// Response interceptor to handle token refresh
api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const originalRequest = error.config as InternalAxiosRequestConfig & { _retry?: boolean };

    // If error is 401 and we haven't tried to refresh yet
    if (
      error.response?.status === 401 &&
      !originalRequest._retry &&
      !SIGN_IN_PATHS.includes(originalRequest.url ?? '')
    ) {
      originalRequest._retry = true;

      const refreshToken = localStorage.getItem('refreshToken');
      if (!refreshToken) {
        signOut();
        return Promise.reject(error);
      }

      try {
        const response = await axios.post(
          `${API_BASE_URL}/auth/refresh`,
          { refreshToken },
          { timeout: TIMEOUT_MS }
        );

        const { accessToken, refreshToken: newRefreshToken } = response.data;
        localStorage.setItem('accessToken', accessToken);
        localStorage.setItem('refreshToken', newRefreshToken);
      } catch (refreshError) {
        // Only a refused refresh ends the session. A server that is down doesn't.
        if (axios.isAxiosError(refreshError) && refreshError.response?.status === 401) {
          signOut();
        }
        return Promise.reject(refreshError);
      }

      return api(originalRequest);
    }

    return Promise.reject(error);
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
