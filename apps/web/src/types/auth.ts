export type Role = "REQUESTER" | "APPROVER" | "ADMIN";
export interface User {
  id: string;
  email: string;
  displayName: string;
  isActive?: boolean;
  roles: Role[];
}
export interface LoginResponse {
  accessToken: string;
  tokenType: "Bearer";
  expiresIn: number;
  user: User;
}
