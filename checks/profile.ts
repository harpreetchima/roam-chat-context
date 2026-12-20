import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync, globSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { demo } from "../helper/roam.ts";
import { openCatalog, type Vault } from "../helper/catalog.ts";
import { listenV2 } from "../helper/listener.ts";
const checkout = process.env.T3_CHECKOUT;
if (!checkout) throw new Error("Missing disposable checkout");
const mac = process.platform === "darwin";
const electron = join(checkout, "apps/desktop/node_modules/electron/dist",
  mac ? "Electron.app/Contents/MacOS/Electron" : "electron");
const dir = mkdtempSync(join(tmpdir(), "roam-chat-context-test-"));
try {
  const script = join(dir, "transport.js");
  const [esbuild] = globSync(join(checkout, "node_modules/.pnpm/esbuild@*/node_modules/esbuild/bin/esbuild"));
  if (!esbuild) throw new Error("Missing esbuild for profile fixture");
  const bundle = spawnSync(
    esbuild,
    [
      join(checkout, "apps/web/src/roam/transport.ts"),
      "--bundle",
      "--platform=browser",
      "--global-name=connector",
      "--outfile=" + script,
    ],
    { stdio: "inherit" },
  );
  if (bundle.status !== 0) throw new Error("Fixture bundling failed");
  const keys = new Map<string, string>();
  const vault: Vault = {
    get: async (e) => keys.get(e.slot)!,
    put: async (e, k) => {
      keys.set(e.slot, k);
    },
    clear: async (e) => {
      keys.delete(e.slot);
    },
  };
  const catalog = openCatalog(dir, vault, (name) => demo(name as "Demo" | "Other"));
  for (const scheme of ["t3code", "t3code-dev"]) {
    const phases = scheme === "t3code" ? ["storage", "enroll", "restore"] : ["enroll", "restore"];
    for (const phase of phases) {
      const server = await listenV2(catalog, dir, {
        port: 0,
        development: scheme === "t3code-dev",
        approve: scheme === "t3code" ? async (fingerprint) => {
          writeFileSync(join(dir, "fingerprint"), fingerprint, { mode: 0o600 });
          return true;
        } : undefined,
        onCode: (value) => {
          if (value) writeFileSync(join(dir, "code"), value, { mode: 0o600 });
        },
      });
      try {
        if (phase === "enroll" && scheme === "t3code-dev") await server.issue();
        const env = { ...process.env };
        delete env.ELECTRON_RUN_AS_NODE;
        const child = spawn(
          electron,
          [...(mac ? ["--no-sandbox", "--use-mock-keychain", "--disable-background-networking"] : []),
           resolve(import.meta.dirname, "profile.cjs"), dir, scheme, phase, String(server.port)],
          { stdio: "inherit", env, timeout: 25000 },
        );
        const [status, signal] = await once(child, "exit");
        if (status !== 0) throw new Error("Profile check failed " + (signal ?? status));
        if (phase === "storage" && existsSync(join(dir, "profile.json"))) {
          throw new Error("Failed local storage must not pair a device");
        }
      } finally {
        await server.close();
      }
    }
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
