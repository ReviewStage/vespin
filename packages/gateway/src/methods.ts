import type { WireRecord } from "@repo/wire";
import type { Effect } from "effect";
import type { GatewayMethod, GatewayRefusal } from "./protocol.js";

export type GatewayMethodHandler = (params: WireRecord) => Effect.Effect<unknown, GatewayRefusal>;

export type GatewayMethodTable = Partial<Record<GatewayMethod, GatewayMethodHandler>>;
