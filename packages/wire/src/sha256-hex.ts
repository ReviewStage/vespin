import { sha256 } from "@noble/hashes/sha2.js";

const HEX = 16;

export function sha256Hex(bytes: Uint8Array): string {
  return Array.from(sha256(bytes), (byte) => byte.toString(HEX).padStart(2, "0")).join("");
}
