import "dotenv/config";
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import configHandler from "./api/config.js";
import cronHandler from "./api/cron.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolvePort(): number {
  const portFlagIdx = process.argv.indexOf("--port");
  if (portFlagIdx !== -1 && process.argv[portFlagIdx + 1]) {
    const argPort = Number(process.argv[portFlagIdx + 1]);
    if (Number.isFinite(argPort) && argPort > 0) {
      return argPort;
    }
  }
  const envPort = Number(process.env.PORT);
  if (process.env.NODE_ENV !== "production" && envPort === 8080) {
    return 3000;
  }
  return Number.isFinite(envPort) && envPort > 0 ? envPort : 3000;
}

function resolveHost(): string {
  const hostFlagIdx = process.argv.indexOf("--host");
  if (hostFlagIdx !== -1 && process.argv[hostFlagIdx + 1]) {
    return process.argv[hostFlagIdx + 1];
  }
  return "0.0.0.0";
}

async function startServer() {
  const app = express();
  const PORT = resolvePort();
  const HOST = resolveHost();

  app.set("trust proxy", true);
  app.use(express.json({ limit: "8mb" }));

  app.all("/api/config", (req, res) => configHandler(req, res));
  app.all("/api/config.js", (req, res) => configHandler(req, res));
  app.all("/api/cron", (req, res) => cronHandler(req, res));
  app.all("/api/cron.js", (req, res) => cronHandler(req, res));

  if (process.env.NODE_ENV !== "production") {
    const vitePromise = import("vite").then(({ createServer }) =>
      createServer({
        server: {
          middlewareMode: true,
          hmr: process.env.DISABLE_HMR !== "true"
        },
        appType: "spa"
      })
    );

    app.use(async (req, res, next) => {
      try {
        const vite = await vitePromise;
        vite.middlewares(req, res, next);
      } catch (err) {
        next(err);
      }
    });
  } else {
    const distPath = path.resolve(__dirname, "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, HOST, () => {
    console.log(`Server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
