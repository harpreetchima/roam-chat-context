import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { desktopVault, openCatalog } from "./catalog.ts";
import { nativeApproval } from "./approval.ts";
import { listenV2 } from "./listener.ts";
import { connectorPort } from "./wire.ts";
process.umask(0o077);
const dir = join(process.env.XDG_STATE_HOME || join(homedir(), ".local/state"), "roam-chat-context");
const code = join(process.env.XDG_RUNTIME_DIR!, "roam-chat-context", "authorize");
mkdirSync(dir, { recursive: true, mode: 0o700 });
const ready = join(process.env.XDG_RUNTIME_DIR!, "roam-chat-context", "ready");
rmSync(ready, { force: true });
rmSync(code, { force: true });
const catalog = openCatalog(dir, desktopVault);
const listener = await listenV2(catalog, dir, {
  port: connectorPort,
  approve: nativeApproval,
  async openRoam(uri, signal) {
    const mac = process.platform === "darwin";
    // T3's terminal can run Electron as Node. Roam needs its normal desktop runtime.
    await promisify(execFile)(mac ? "/usr/bin/open" : "/usr/bin/gio", mac ? [uri] : ["open", uri], {
      signal,
      timeout: 10000,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined, ELECTRON_NO_ASAR: undefined },
    });
  },
  onCode: (value) => {
    rmSync(code, { force: true });
    if (value) writeFileSync(code, value, { flag: "wx", mode: 0o600 });
  },
});
process.on("SIGUSR1", () => void listener.issue());
process.on("SIGTERM", () => {
  rmSync(ready, { force: true });
  void listener.close();
});
writeFileSync(ready, String(process.pid), { mode: 0o600, flag: "wx" });
