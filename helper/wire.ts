// Mirrored in apps/web/src/roam/wire.ts. Only this module handles compact JWE values.
import { base64url, EncryptJWT, jwtDecrypt } from "jose";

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
