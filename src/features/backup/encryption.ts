import { z } from "zod";
import { backupSchema, type FinancialBackup } from "./schema";
const envelopeSchema = z
  .object({
    format: z.literal("artha-encrypted-export"),
    version: z.literal(1),
    salt: z.array(z.number().int().min(0).max(255)).length(16),
    iv: z.array(z.number().int().min(0).max(255)).length(12),
    data: z.array(z.number().int().min(0).max(255)).max(20000000),
  })
  .strict();
async function key(passphrase: string, salt: Uint8Array) {
  if (passphrase.length < 12)
    throw new Error("Use an export passphrase of at least 12 characters.");
  const material = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(passphrase),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: new Uint8Array(salt), iterations: 600000, hash: "SHA-256" },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}
export async function encryptExport(value: FinancialBackup, passphrase: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16)),
    iv = crypto.getRandomValues(new Uint8Array(12)),
    derived = await key(passphrase, salt);
  const data = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: new TextEncoder().encode("artha-export-v1") },
    derived,
    new TextEncoder().encode(JSON.stringify(backupSchema.parse(value))),
  );
  return {
    format: "artha-encrypted-export",
    version: 1,
    salt: [...salt],
    iv: [...iv],
    data: [...new Uint8Array(data)],
  };
}
export async function decryptExport(value: unknown, passphrase: string) {
  const envelope = envelopeSchema.parse(value),
    derived = await key(passphrase, new Uint8Array(envelope.salt));
  try {
    const raw = await crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: new Uint8Array(envelope.iv),
        additionalData: new TextEncoder().encode("artha-export-v1"),
      },
      derived,
      new Uint8Array(envelope.data),
    );
    return backupSchema.parse(JSON.parse(new TextDecoder().decode(raw)));
  } catch {
    throw new Error(
      "This passphrase did not open a valid Artha backup. Nothing has been restored.",
    );
  }
}
