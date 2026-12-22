import "dotenv/config";
import { readAuthConfig } from "./lib/config.js";
import { createApp } from "./app.js";
try {
  const config = readAuthConfig();
  const port = Number(process.env.PORT ?? "3000");
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error("Invalid PORT");
  const { prisma } = await import("./lib/prisma.js");
  const server = createApp(prisma, config).listen(port, () =>
    console.log(`AegisCore API listening on port ${port}`),
  );
  server.on("error", () => {
    console.error("API server failed to start");
    process.exitCode = 1;
  });
  for (const signal of ["SIGINT", "SIGTERM"] as const)
    process.on(signal, () => {
      server.close(() => {
        void prisma.$disconnect();
      });
    });
} catch {
  console.error("API startup failed; verify environment configuration");
  process.exitCode = 1;
}
