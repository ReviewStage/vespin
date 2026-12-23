import type { GatewayEventKind } from "@repo/gateway";
import type { WireValue } from "@repo/wire";
import { Schema } from "effect";
import { expect } from "vitest";
import { type EmitGatewayEvent, GATEWAY_PAYLOAD } from "../gateway-payloads.js";

export function recordingEmit(
  told: (kind: GatewayEventKind, payload: WireValue) => void,
): EmitGatewayEvent {
  return (kind, payload) => {
    expect(
      Schema.is(GATEWAY_PAYLOAD[kind])(payload),
      `${kind} is told as its payload declares`,
    ).toBe(true);
    // SAFETY: the payload stands by its kind's schema, whose values are JSON data a test reads back by field.
    told(kind, payload as WireValue);
  };
}
