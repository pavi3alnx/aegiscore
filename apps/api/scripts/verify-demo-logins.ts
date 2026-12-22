import "dotenv/config";
import request from "supertest";
import { createApp } from "../src/app.js";
import { readAuthConfig } from "../src/lib/config.js";
import {
  demoUsers,
  parseDemoCredentials,
  demoCredentialsPath,
} from "../src/lib/demo-users.js";
import { prisma } from "../src/lib/prisma.js";
import { readFile } from "node:fs/promises";

async function main() {
  const credentials = parseDemoCredentials(
    await readFile(demoCredentialsPath, "utf8").catch(() => {
      throw new Error("Local demo credential file is unavailable");
    }),
  );
  const app = createApp(prisma, readAuthConfig(process.env));
  for (const profile of demoUsers) {
    const response = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: profile.email, password: credentials.get(profile.email) });
    if (
      response.status !== 200 ||
      response.body.user?.email !== profile.email ||
      !response.body.accessToken
    )
      throw new Error("A demo account could not authenticate through the API");
  }
  console.log(`Verified API login for ${demoUsers.length} demo accounts.`);
}

main()
  .catch(() => {
    console.error(
      "Demo login verification failed; check the isolated database and local configuration.",
    );
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
