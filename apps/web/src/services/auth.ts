import { api } from "./api";
import type { LoginResponse, User } from "../types/auth";
export const signIn = (email: string, password: string) =>
  api<LoginResponse>("/auth/login", {
    method: "POST",
    body: { email, password },
    authenticated: false,
  });
export const getProfile = () => api<{ user: User }>("/users/me");
export const signOut = () => api<void>("/auth/logout", { method: "POST" });
