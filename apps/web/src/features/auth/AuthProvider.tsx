import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { User } from "../../types/auth";
import { getProfile, signIn, signOut } from "../../services/auth";
import { registerUnauthorized, setAccessToken } from "../../services/api";

interface AuthState {
  user: User | null;
  notice: string;
  isRestoring: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  updateCurrentRoles: (roles: User["roles"]) => void;
}

interface StoredSession {
  accessToken: string;
  expiresAt: number;
}

const sessionKey = "aegiscore.auth.session";
const AuthContext = createContext<AuthState | null>(null);

function readStoredSession(): StoredSession | null {
  try {
    const stored = window.sessionStorage.getItem(sessionKey);
    if (!stored) return null;
    const parsed: unknown = JSON.parse(stored);
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      !("accessToken" in parsed) ||
      typeof parsed.accessToken !== "string" ||
      !parsed.accessToken ||
      !("expiresAt" in parsed) ||
      typeof parsed.expiresAt !== "number" ||
      !Number.isFinite(parsed.expiresAt)
    ) {
      window.sessionStorage.removeItem(sessionKey);
      return null;
    }
    return { accessToken: parsed.accessToken, expiresAt: parsed.expiresAt };
  } catch {
    return null;
  }
}

function writeStoredSession(session: StoredSession) {
  window.sessionStorage.setItem(sessionKey, JSON.stringify(session));
}

function removeStoredSession() {
  try {
    window.sessionStorage.removeItem(sessionKey);
  } catch {
    // Storage can be unavailable in restricted browser contexts.
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [notice, setNotice] = useState("");
  const [isRestoring, setIsRestoring] = useState(
    () => readStoredSession() !== null,
  );
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clear = () => {
    setAccessToken(null);
    removeStoredSession();
    setUser(null);
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };

  const scheduleExpiry = (expiresAt: number) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(
      () => {
        clear();
        setNotice("Your session has expired. Please sign in again.");
      },
      Math.max(0, expiresAt - Date.now()),
    );
  };

  useEffect(() => {
    let cancelled = false;
    const unregister = registerUnauthorized(() => {
      clear();
      setNotice("Your session has ended. Please sign in again.");
      setIsRestoring(false);
    });
    const stored = readStoredSession();
    if (!stored) {
      setIsRestoring(false);
      return () => {
        cancelled = true;
        unregister();
      };
    }
    if (stored.expiresAt <= Date.now()) {
      clear();
      setNotice("Your session has expired. Please sign in again.");
      setIsRestoring(false);
      return () => {
        cancelled = true;
        unregister();
      };
    }

    setAccessToken(stored.accessToken);
    void getProfile()
      .then((profile) => {
        if (cancelled) return;
        setUser(profile.user);
        setNotice("");
        scheduleExpiry(stored.expiresAt);
      })
      .catch(() => {
        if (cancelled) return;
        clear();
        setNotice("Your session has ended. Please sign in again.");
      })
      .finally(() => {
        if (!cancelled) setIsRestoring(false);
      });

    return () => {
      cancelled = true;
      unregister();
      setAccessToken(null);
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
    };
  }, []);

  async function login(email: string, password: string) {
    clear();
    const result = await signIn(email, password);
    const expiresAt = Date.now() + result.expiresIn * 1000;
    setAccessToken(result.accessToken);
    try {
      writeStoredSession({ accessToken: result.accessToken, expiresAt });
      const profile = await getProfile();
      setUser(profile.user);
      setNotice("");
      scheduleExpiry(expiresAt);
    } catch (error) {
      clear();
      throw error;
    }
  }

  async function logout() {
    await signOut();
    clear();
    setNotice("You have signed out securely.");
  }

  const updateCurrentRoles = (roles: User["roles"]) => {
    setUser((current) => (current ? { ...current, roles } : current));
  };

  return (
    <AuthContext.Provider
      value={{ user, notice, isRestoring, login, logout, updateCurrentRoles }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("AuthProvider is required");
  return value;
}
