// sha256-hex.ts -- the one SHA-256 digest, as lower-case hex, that runs wherever the app does.
import { sha256 } from "@noble/hashes/sha2.js";

const HEX = 16;

/**
 * The lower-case hex SHA-256 of some bytes. Note that this is synchronous
 * pure JS, so the desktop, the service, the browser, and the iOS app's
 * Hermes all call the one function.
 */
export function sha256Hex(bytes: Uint8Array): string {
  return Array.from(sha256(bytes), (byte) => byte.toString(HEX).padStart(2, "0")).join("");
}
