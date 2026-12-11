"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import type { AquaQuotaUser } from "@/types";
import { ApiError, getCurrentUser } from "@/services/api";

type AuthStatus = "loading" | "anonymous" | "checking" | "connected" | "invalid" | "unavailable";

interface AuthContextValue {
  token: string | null;
  user: AquaQuotaUser | null;
  status: AuthStatus;
  ready: boolean;
  setToken: (token: string) => void;
  clearToken: () => void;
  retry: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [token, setTokenState] = useState<string | null>(null);
  const [user, setUser] = useState<AquaQuotaUser | null>(null);
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [ready, setReady] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    setTokenState(sessionStorage.getItem("dzagri.api-token"));
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    if (!token) {
      setUser(null);
      setStatus("anonymous");
      return;
    }

    let active = true;
    setStatus("checking");
    getCurrentUser(token)
      .then(({ data }) => {
        if (!active) return;
        setUser(data);
        setStatus("connected");
      })
      .catch((error: unknown) => {
        if (!active) return;
        setUser(null);
        setStatus(
          error instanceof ApiError && error.status === 401
            ? "invalid"
            : "unavailable",
        );
      });

    return () => {
      active = false;
    };
  }, [attempt, ready, token]);

  const setToken = useCallback((value: string) => {
    const normalized = value.trim();
    if (!normalized) return;
    sessionStorage.setItem("dzagri.api-token", normalized);
    setTokenState(normalized);
  }, []);

  const clearToken = useCallback(() => {
    sessionStorage.removeItem("dzagri.api-token");
    setTokenState(null);
    setUser(null);
  }, []);

  const retry = useCallback(() => setAttempt((value) => value + 1), []);
  const value = useMemo(
    () => ({ token, user, status, ready, setToken, clearToken, retry }),
    [token, user, status, ready, setToken, clearToken, retry],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within AuthProvider.");
  }
  return context;
}
