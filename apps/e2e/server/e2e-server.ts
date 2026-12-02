import { memorySandbox } from "@repo/sandbox/testing";
import { overrideLocalRuntime } from "@repo/service/local/local-runtime-override";
import { fakeModelCatalogLayer } from "@repo/service/testing/model-catalog-fake";
import {
  E2E_AGENT_SCRIPTS,
  scriptedAgentSessionsLayer,
} from "@repo/service/testing/scripted-agent-sessions";
import { refuseOutboundNetwork } from "./no-network.js";

const LOCAL_SERVER = new URL("../../web/scripts/local-server.ts", import.meta.url);

refuseOutboundNetwork();

overrideLocalRuntime({
  sandbox: memorySandbox().layer,
  nativeAgentSessions: scriptedAgentSessionsLayer(E2E_AGENT_SCRIPTS),
  modelCatalog: fakeModelCatalogLayer,
});

await import(LOCAL_SERVER.href);
