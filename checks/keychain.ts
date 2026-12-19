// Run explicitly on macOS after building the bridge. This slot exists only for this check.
import { randomUUID } from "node:crypto";
import { desktopVault } from "../helper/catalog.ts";

if (process.platform !== "darwin") throw new Error("Requires macOS Keychain");
const entry = { name: "Fixture", slot: randomUUID() };
const token = randomUUID();
await desktopVault.put(entry, token);
try {
  if ((await desktopVault.get(entry)) !== token) throw new Error("Keychain read failed");
} finally {
  await desktopVault.clear(entry);
}
await desktopVault.clear(entry);
if (await desktopVault.get(entry).then(() => true, () => false))
  throw new Error("Keychain deletion failed");
console.log("PASS disposable Keychain round trip");
