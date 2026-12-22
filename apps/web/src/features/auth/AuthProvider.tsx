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
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  updateCurrentRoles: (roles: User["roles"]) => void;
}
const AuthContext = createContext<AuthState | null>(null);
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [notice, setNotice] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clear = () => {
    setAccessToken(null);
    setUser(null);
    if (timer.current) clearTimeout(timer.current);
  };
  useEffect(() => {
    const unregister = registerUnauthorized(() => {
      clear();
      setNotice("Your session has ended. Please sign in again.");
    });
    return () => {
      unregister();
      setAccessToken(null);
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);
  async function login(email: string, password: string) {
    clear();
    const result = await signIn(email, password);
    setAccessToken(result.accessToken);
    try {
      const profile = await getProfile();
      setUser(profile.user);
      setNotice("");
      timer.current = setTimeout(() => {
        clear();
        setNotice("Your session has expired. Please sign in again.");
      }, result.expiresIn * 1000);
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
      value={{ user, notice, login, logout, updateCurrentRoles }}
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
