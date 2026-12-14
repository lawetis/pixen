import { defineConfig, type Plugin } from "vite";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const resolve = (p: string) => fileURLToPath(new URL(p, import.meta.url));
function localEngine(): Plugin {
  return {
    name: "pixen-dev-bridge",
    configureServer(server) {
      const python =
        process.env.PIXEN_PYTHON ??
        resolve(
          process.platform === "win32"
            ? "../.venv/Scripts/python.exe"
            : "../.venv/bin/python",
        );
      const child = spawn(python, ["-m", "pixen.cli", "serve"], {
        windowsHide: true,
        stdio: ["pipe", "pipe", "inherit"],
      });
      const ready = new Promise<string>((done) => {
        createInterface({ input: child.stdout }).once("line", done);
        child.on("exit", () => done(""));
        child.on("error", () => done(""));
      });
      server.httpServer?.once("close", () => child.stdin.end());
      server.middlewares.use("/__pixen", async (req, res) => {
        res.setHeader("Cache-Control", "no-store");
        if (
          req.headers.host !== "127.0.0.1:1420" ||
          req.headers["x-pixen-ui"] !== "1" ||
          req.headers["sec-fetch-site"] !== "same-origin"
        ) {
          res.statusCode = 403;
          res.end();
          return;
        }
        const data = await ready;
        if (!data) res.statusCode = 503;
        res.end(data);
      });
    },
  };
}
export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss(), mode !== "native" && localEngine()],
  server: {
    watch: { ignored: ["**/src-tauri/**", "**/test-results/**"] },
    host: "127.0.0.1",
    port: 1420,
    strictPort: true,
    cors: false,
  },
  resolve: { alias: { "@": resolve("./src") } },
  clearScreen: false,
}));
