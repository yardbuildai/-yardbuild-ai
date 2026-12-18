const encoder = new TextEncoder();
const MAX_FILE_SIZE = 10 * 1024 * 1024;

export function safeFileName(value) {
  const name = String(value || "attachment").replace(/[\\/\\\\]/g, "_").replace(/[\\r\\n\\0-\\x1f\\x7f]/g, "").trim();
  return (name || "attachment").slice(0, 180);
}

export async function deriveDocumentKey(secret) {
  if (!secret || String(secret).length < 32) throw new Error("Document encryption is not configured");
  const material = await crypto.subtle.importKey("raw", encoder.encode(secret), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: encoder.encode("yardbuildai-customer-documents-v1"), info: encoder.encode("private-r2-aes-gcm") },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

export async function encryptDocument(bytes, secret) {
  const key = await deriveDocumentKey(secret);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, bytes));
  const output = new Uint8Array(iv.length + encrypted.length);
  output.set(iv, 0);
  output.set(encrypted, iv.length);
  return output;
}

export async function decryptDocument(bytes, secret) {
  if (bytes.length < 29) throw new Error("Encrypted document is invalid");
  const key = await deriveDocumentKey(secret);
  const iv = bytes.slice(0, 12);
  return crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, bytes.slice(12));
}

export function detectAllowedType(bytes, declaredType) {
  const b = new Uint8Array(bytes);
  const starts = (...values) => values.every((v, i) => b[i] === v);
  if (starts(0x25,0x50,0x44,0x46,0x2d)) return "application/pdf";
  if (starts(0xff,0xd8,0xff)) return "image/jpeg";
  if (starts(0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a)) return "image/png";
  if (b.length >= 12 && String.fromCharCode(...b.slice(0,4)) === "RIFF" && String.fromCharCode(...b.slice(8,12)) === "WEBP") return "image/webp";
  return null;
}

export { MAX_FILE_SIZE };
