import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { AuthResponse, User, LoginRequest, RegisterRequest } from '../types';
import { bindSession } from '../services/api';
import authService from '../services/authService';

interface AuthContextType {
  user: User | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  login: (credentials: LoginRequest) => Promise<void>;
  register: (data: RegisterRequest) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const queryClient = useQueryClient();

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
            setUser(userData);
          }
        } catch (error) {
          // api.ts clears a session the server refuses. If the server is only down, keep it.
        }
      }
      if (active) setIsLoading(false);
    };

    checkAuth();
    return () => { active = false; };
  }, []);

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
  }, [user, queryClient]);

  const startSession = useCallback((response: AuthResponse) => {
    // Someone else may have used this tab, so forget their balances
    queryClient.clear();
    localStorage.removeItem('sessionUser');
    localStorage.setItem('accessToken', response.accessToken);
    localStorage.setItem('refreshToken', response.refreshToken);
    localStorage.setItem('sessionUser', response.user.id);
    bindSession(response.user.id);
    setUser(response.user);
  }, [queryClient]);

  const login = useCallback(async (credentials: LoginRequest) => {
    startSession(await authService.login(credentials));
  }, [startSession]);

  const register = useCallback(async (data: RegisterRequest) => {
    startSession(await authService.register(data));
  }, [startSession]);

  const logout = useCallback(async () => {
    const token = localStorage.getItem('accessToken');
    try {
      if (!user || localStorage.getItem('sessionUser') === user.id) await authService.logout();
    } catch (error) {
      // Ignore logout errors
    } finally {
      if (localStorage.getItem('accessToken') === token && (!user || localStorage.getItem('sessionUser') === user.id)) {
        localStorage.removeItem('sessionUser');
        localStorage.removeItem('accessToken');
        localStorage.removeItem('refreshToken');
      }
      setUser(null);
      queryClient.clear();
    }
  }, [user, queryClient]);

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading,
        isAuthenticated,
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
