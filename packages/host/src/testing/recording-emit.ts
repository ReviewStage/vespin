import assert from "node:assert/strict";
import type { GatewayEventKind } from "@repo/gateway";
import type { WireValue } from "@repo/wire";
import { Schema } from "effect";
import { type EmitGatewayEvent, GATEWAY_PAYLOAD } from "../gateway-payloads.js";

export function recordingEmit(
  told: (kind: GatewayEventKind, payload: WireValue) => void,
): EmitGatewayEvent {
  return (kind, payload) => {
    assert.ok(Schema.is(GATEWAY_PAYLOAD[kind])(payload), `${kind} is told as its payload declares`);
    // SAFETY: the payload stands by its kind's schema, whose values are JSON data a test reads back by field.
    told(kind, payload as WireValue);
  };
}
