import {
  GATEWAY_CLIENT_ROLE,
  type GatewayHost,
  type GatewayMethodTable,
  gatewayHost,
} from "@repo/gateway";
import type { EmitGatewayEvent } from "./gateway-payloads.js";

const HOST_OPERATOR_CLIENT_ID = "operator";

export interface GatewayServiceDependencies {
  readonly methods: GatewayMethodTable;
}

export interface GatewayService {
  readonly gateway: GatewayHost;
  readonly emit: EmitGatewayEvent;
}

export function createGatewayService(dependencies: GatewayServiceDependencies): GatewayService {
  const gateway = gatewayHost({
    methods: dependencies.methods,
    client: { clientId: HOST_OPERATOR_CLIENT_ID, role: GATEWAY_CLIENT_ROLE.OPERATOR },
  });

  return { gateway, emit: gateway.emit };
}
