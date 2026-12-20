// Mirrored in apps/web/src/roam/wire.ts. Only this module handles compact JWE values.
import { base64url, EncryptJWT, importJWK, jwtDecrypt } from "jose";

export const connectorPort = 39548;
export type Identity = { id: string; key: CryptoKey };
export const secret = () => base64url.encode(crypto.getRandomValues(new Uint8Array(32)));
export async function importSecret(value: string) {
  if (!/^[\w-]{43}$/.test(value)) throw new Error("Invalid device key");
  return crypto.subtle.importKey("raw", new Uint8Array(base64url.decode(value)), "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
}
export async function seal(identity: Identity, audience: string, data: unknown, jti: string) {
  return new EncryptJWT({ data })
    .setProtectedHeader({ alg: "dir", enc: "A256GCM", kid: identity.id })
    .setIssuer("roam-chat-context-v2")
    .setAudience(audience)
    .setIssuedAt()
    .setExpirationTime("45s")
    .setJti(jti)
    .encrypt(identity.key);
}
export async function open(identity: Identity, audience: string, value: string) {
  const { payload, protectedHeader } = await jwtDecrypt(value, identity.key, {
    keyManagementAlgorithms: ["dir"],
    contentEncryptionAlgorithms: ["A256GCM"],
    issuer: "roam-chat-context-v2",
    audience,
    maxTokenAge: "45s",
    requiredClaims: ["exp", "jti"],
  });
  if (
    protectedHeader.kid !== identity.id ||
    typeof payload.jti !== "string" ||
    !payload.data ||
    typeof payload.data !== "object"
  )
    throw new Error("Untrusted connector");
  return { data: payload.data as Record<string, unknown>, id: payload.jti, expires: payload.exp! };
}

// T3 reads only this public key from the local account. The one-use reply
// key travels inside a standard encrypted JWT, never through T3 file RPC.
export const approvalAlgorithm = "RSA-OAEP-256";
export async function approvalRequest(descriptor: string, boot: string) {
  const { boot: expected, key } = JSON.parse(descriptor);
  if (expected !== boot || key?.kty !== "RSA" || key.d !== undefined) throw new Error("manual");
  const recipient = await importJWK(key, approvalAlgorithm);
  const reply = secret();
  const id = secret();
  const message = await new EncryptJWT({ reply })
    .setProtectedHeader({ alg: approvalAlgorithm, enc: "A256GCM" })
    .setIssuer("roam-chat-context-v2")
    .setAudience("approval/" + boot)
    .setIssuedAt()
    .setExpirationTime("45s")
    .setJti(id)
    .encrypt(recipient);
  return { message, id, identity: { id: "approval", key: await importSecret(reply) } };
}

// Compare the same encrypted request in the native dialog and Settings.
// The displayed fingerprint is public and cannot be used to enroll.
export async function approvalFingerprint(message: string) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(message));
  const hex = Array.from(new Uint8Array(hash, 0, 6), (b) => b.toString(16).padStart(2, "0")).join(
    "",
  );
  return [hex.slice(0, 4), hex.slice(4, 8), hex.slice(8)].join(" ").toUpperCase();
}
