import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const demoUsers = [
  { email: "admin1@example.com", displayName: "Demo Admin 1", role: "ADMIN" },
  { email: "admin2@example.com", displayName: "Demo Admin 2", role: "ADMIN" },
  {
    email: "requester1@example.com",
    displayName: "Demo Requester 1",
    role: "REQUESTER",
  },
  {
    email: "requester2@example.com",
    displayName: "Demo Requester 2",
    role: "REQUESTER",
  },
  {
    email: "requester3@example.com",
    displayName: "Demo Requester 3",
    role: "REQUESTER",
  },
  {
    email: "approver1@example.com",
    displayName: "Demo Approver 1",
    role: "APPROVER",
  },
  {
    email: "approver2@example.com",
    displayName: "Demo Approver 2",
    role: "APPROVER",
  },
  {
    email: "approver3@example.com",
    displayName: "Demo Approver 3",
    role: "APPROVER",
  },
  {
    email: "approver4@example.com",
    displayName: "Demo Approver 4",
    role: "APPROVER",
  },
  {
    email: "approver5@example.com",
    displayName: "Demo Approver 5",
    role: "APPROVER",
  },
] as const;

export type DemoUser = (typeof demoUsers)[number];
export type DemoCredentials = Map<string, string>;

export const demoCredentialsPath = resolve(
  fileURLToPath(new URL("../../.demo-credentials.txt", import.meta.url)),
);

export function parseDemoCredentials(contents: string): DemoCredentials {
  const credentials = new Map<string, string>();
  for (const line of contents.split(/\r?\n/)) {
    if (!line.trim() || line.trimStart().startsWith("#")) continue;
    const fields = line.trim().split(/\s+/);
    const role = fields.length === 3 ? fields[0] : undefined;
    const email = (
      fields.length === 3 ? fields[1] : fields[0]?.split("=", 1)[0]
    )
      ?.trim()
      .toLowerCase();
    const password =
      fields.length === 3
        ? fields[2]
        : fields[0]?.slice(fields[0].indexOf("=") + 1).trim();
    const profile = demoUsers.find((user) => user.email === email);
    if (
      !email ||
      !profile ||
      (role !== undefined && role !== profile.role) ||
      !password ||
      Buffer.byteLength(password, "utf8") > 72 ||
      credentials.has(email)
    )
      throw new Error(
        "Demo credential file does not match the demo account list",
      );
    credentials.set(email, password);
  }
  const passwords = [...credentials.values()];
  if (
    credentials.size !== demoUsers.length ||
    new Set(passwords).size !== demoUsers.length
  )
    throw new Error(
      "Demo credential file must contain ten unique accounts and passwords",
    );
  return credentials;
}
