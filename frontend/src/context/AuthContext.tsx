import { storage } from '../services/storageKeys';
import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { AuthResponse, User, LoginRequest, RegisterRequest } from '../types';
import { bindSession } from '../services/api';
import authService from '../services/authService';
import { withdrawWaiting } from '../services/unansweredTransactions';

interface AuthContextType {
  user: User | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  sessionUnavailable: boolean;
  retrySession: () => void;
  login: (credentials: LoginRequest) => Promise<void>;
  register: (data: RegisterRequest) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [sessionUnavailable, setSessionUnavailable] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const retrySession = useCallback(() => setAttempt((value) => value + 1), []);
  const queryClient = useQueryClient();
  const localStorage = storage();

  const isAuthenticated = !!user;

  // A late /me must not bring back the person who just left this tab.
  useEffect(() => {
    let active = true;
    const checkAuth = async () => {
      const token = localStorage.getItem('accessToken');
      if (token) {
        try {
          const userData = await authService.getCurrentUser();
          const owner = localStorage.getItem('sessionUser');
          if (active && localStorage.getItem('accessToken') && (owner === userData.id ||
              (!owner && token === localStorage.getItem('accessToken')))) {
            localStorage.setItem('sessionUser', userData.id);
            bindSession(userData.id);
            setSessionUnavailable(false);
            setUser(userData);
          }
        } catch {
          // A refused session is cleared by the interceptor. A temporary outage
          // must preserve the current route without revealing cached balances.
          if (active) setSessionUnavailable(!!localStorage.getItem('accessToken'));
        }
      } else if (active) {
        setSessionUnavailable(false);
      }
      if (active) setIsLoading(false);
    };

    checkAuth();
    return () => { active = false; };
  }, [attempt, localStorage]);

  useEffect(() => {
    const checkOwner = () => {
      if (user && (!localStorage.getItem('accessToken') || localStorage.getItem('sessionUser') !== user.id)) {
        setUser(null);
        queryClient.clear();
      }
    };
    window.addEventListener('storage', checkOwner);
    window.addEventListener('pageshow', checkOwner);
    document.addEventListener('visibilitychange', checkOwner);
    return () => {
      window.removeEventListener('storage', checkOwner);
      window.removeEventListener('pageshow', checkOwner);
      document.removeEventListener('visibilitychange', checkOwner);
    };
  }, [user, queryClient, localStorage]);

  const startSession = useCallback((response: AuthResponse) => {
    // Someone else may have used this tab, so forget their balances
    queryClient.clear();
    localStorage.removeItem('sessionUser');
    localStorage.setItem('accessToken', response.accessToken);
    localStorage.setItem('refreshToken', response.refreshToken);
    localStorage.setItem('sessionUser', response.user.id);
    bindSession(response.user.id);
    setSessionUnavailable(false);
    setUser(response.user);
  }, [queryClient, localStorage]);

  const login = useCallback(async (credentials: LoginRequest) => {
    startSession(await authService.login(credentials));
  }, [startSession]);

  const register = useCallback(async (data: RegisterRequest) => {
    startSession(await authService.register(data));
  }, [startSession]);

  const logout = useCallback(async () => {
    withdrawWaiting(); // Before the request, which can take a while.
    const owner = user?.id ?? localStorage.getItem('sessionUser');
    try {
      if (localStorage.getItem('sessionUser') === owner) await authService.logout();
    } catch (error) {
      // Ignore logout errors
    } finally {
      // The logout request itself can rotate the token. Protect a later sign-in
      // by comparing the person, even if another tab changed during the request.
      if (localStorage.getItem('sessionUser') === owner) {
        localStorage.removeItem('sessionUser');
        localStorage.removeItem('accessToken');
        localStorage.removeItem('refreshToken');
      }
      setUser(null);
      queryClient.clear();
    }
  }, [user, queryClient, localStorage]);

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading,
        isAuthenticated,
        sessionUnavailable,
        retrySession,
        login,
        register,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}

export default AuthContext;
