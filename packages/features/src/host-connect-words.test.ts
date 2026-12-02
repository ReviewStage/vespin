import { describe, expect, it } from "vitest";
import { DEVICE_ARCH, DEVICE_PLATFORM } from "./device-agent-wire.js";
import { hostConnectQuestion } from "./host-connect-words.js";

describe("a pairing's question", () => {
  it("names the box on one line, with no control or format character", () => {
    const box = {
      name: "Dean's MacBook Pro\nmacOS · arm64 · 192.168.1.23‮",
      platform: DEVICE_PLATFORM.LINUX,
      arch: DEVICE_ARCH.X64,
      ip: "203.0.113.9",
      expiresAt: 0,
    };

    expect(hostConnectQuestion(box)).toBe(
      "Connect Dean's MacBook Pro macOS · arm64 · 192.168.1.23?",
    );
  });
});
