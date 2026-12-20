import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { exportJWK, generateKeyPair, jwtDecrypt } from "jose";
import { atomic } from "./catalog.ts";
import type { Identity } from "./wire.ts";
import { approvalAlgorithm, approvalFingerprint, importSecret, seal, secret } from "./wire.ts";

export type Approve = (fingerprint: string, signal: AbortSignal) => Promise<boolean>;

// Only the locally computed, fixed-format fingerprint is shown. Closing the
// dialog, a missing graphical session, or a timeout always rejects the request.
export const nativeApproval: Approve = (fingerprint, signal) =>
  new Promise((resolve) => {
    if (!/^[0-9A-F]{4} [0-9A-F]{4} [0-9A-F]{4}$/.test(fingerprint)) return resolve(false);
    const text =
      "Allow this T3 profile to manage Roam connections and search permitted graphs?\n\n" +
      "Only allow if you clicked Connect this device and Settings shows the same fingerprint.\n\n" +
      fingerprint;
    const mac = process.platform === "darwin";
    const args = mac
      ? ["-"]
      : [
          "--question",
          "--default-cancel",
          "--no-markup",
          "--title=Roam Chat Context",
          "--ok-label=Allow",
          "--cancel-label=Cancel",
          "--text=" + text,
        ];
    const child = execFile(
      mac ? "/usr/bin/osascript" : "/usr/bin/zenity",
      args,
      { signal, timeout: 60000, encoding: "utf8", maxBuffer: 1024 },
      (error, stdout) => resolve(!error && !signal.aborted && (!mac || stdout.trim() === "Allow")),
    );
    child.stdin?.on("error", () => resolve(false));
    child.stdin?.end(
      mac
        ? `set answer to display dialog ${JSON.stringify(text)} with title "Roam Chat Context" buttons {"Cancel", "Allow"} default button "Cancel" cancel button "Cancel" giving up after 59
if gave up of answer then return "Cancel"
return button returned of answer`
        : "",
    );
  });

type Candidate = { identity: Identity; info: { id: string; secret: string } };

export async function createApproval(dir: string, boot: string, approve: Approve) {
  const keys = await generateKeyPair(approvalAlgorithm);
  // A fresh key per helper start makes earlier requests unusable after restart.
  const descriptor = { boot, key: await exportJWK(keys.publicKey) };
  const publish = () => atomic(join(dir, "approval.json"), descriptor);
  let pending: Candidate | undefined;
  let active: AbortController | undefined;
  let timer: NodeJS.Timeout | undefined;
  let nextPrompt = 0;
  const seen = new Set<string>();

  function cancel() {
    active?.abort();
    clearTimeout(timer);
    pending = undefined;
  }

  async function request(message: string, closed: AbortSignal, available: () => boolean) {
    if (active || pending || Date.now() < nextPrompt || !available()) return;
    const controller = new AbortController();
    active = controller;
    const signal = AbortSignal.any([closed, controller.signal, AbortSignal.timeout(61000)]);
    try {
      const { payload } = await jwtDecrypt(message, keys.privateKey, {
        keyManagementAlgorithms: [approvalAlgorithm],
        contentEncryptionAlgorithms: ["A256GCM"],
        issuer: "roam-chat-context-v2",
        audience: "approval/" + boot,
        maxTokenAge: "45s",
        requiredClaims: ["exp", "jti"],
      });
      if (
        typeof payload.reply !== "string" ||
        typeof payload.jti !== "string" ||
        !/^[\w-]{43}$/.test(payload.jti) ||
        seen.has(payload.jti)
      )
        return;
      const key = await importSecret(payload.reply);
      const fingerprint = await approvalFingerprint(message);
      if (signal.aborted || !available()) return;
      seen.add(payload.jti);
      const id = payload.jti;
      setTimeout(() => seen.delete(id), 47000).unref();
      nextPrompt = Date.now() + 3000;
      const yes = await approve(fingerprint, signal);
      const info = { id: randomUUID(), secret: secret() };
      const identity = { id: info.id, key: await importSecret(info.secret) };
      const response = await seal(
        { id: "approval", key },
        "response/" + id,
        yes ? info : { denied: true },
        randomUUID(),
      );
      if (signal.aborted || !available()) return;
      if (yes) {
        pending = { identity, info };
        timer = setTimeout(cancel, 15000);
        timer.unref();
      }
      return response;
    } finally {
      active = undefined;
    }
  }
  return {
    publish,
    request,
    cancel,
    get candidate() {
      return pending;
    },
  };
}
