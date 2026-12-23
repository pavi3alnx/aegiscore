import { randomBytes } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { demoCredentialsPath, demoUsers } from "../src/lib/demo-users.js";

const rotate = process.argv.includes("--rotate");
const passwords = new Set<string>();
const lines = demoUsers.map(({ email, role }) => {
  let password = randomBytes(14).toString("base64url");
  while (passwords.has(password))
    password = randomBytes(14).toString("base64url");
  passwords.add(password);
  return `${role}\t${email}\t${password}`;
});

try {
  await writeFile(demoCredentialsPath, `${lines.join("\n")}\n`, {
    encoding: "utf8",
    mode: 0o600,
    flag: rotate ? "w" : "wx",
  });
  console.log(
    `Generated role, email and unique password entries for ${demoUsers.length} demo users in the ignored local credential file.`,
  );
} catch {
  console.error(
    rotate
      ? "Credential file could not be written."
      : "Credential file already exists or could not be written. Use --rotate only when intentionally replacing all demo passwords.",
  );
  process.exitCode = 1;
}
