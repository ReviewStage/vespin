export { bodyCap, getBodyCap } from "./body-cap.js";

export {
  OPERATION_PART,
  OperationMismatch,
  type OperationSent,
  type OperationTransport,
  operationCall,
  operationClient,
} from "./client.js";

export { defineOperations, type OperationTable } from "./define-operations.js";

export { exactBodyInput, exactInput } from "./exact-input.js";

export { isNavigable, type Navigable, navigable } from "./navigable.js";

export {
  type AnsweredOnce,
  call,
  mutation,
  OPERATION_KIND,
  OPERATION_SCOPE,
  OPERATION_STRUCTURE,
  type Operation,
  query,
  servedSince,
  stream,
  UNDECLARED_OUTPUT,
} from "./operation.js";

export {
  type AgentToolDefinition,
  agentToolDispatcher,
  toAgentTools,
  UnknownAgentTool,
} from "./to-agent-tools.js";

export {
  CLI_OUTPUT,
  CLI_VALUE,
  type CliCommandDefinition,
  type CliInput,
  cliRequest,
  toCli,
} from "./to-cli.js";

export {
  type HostedErrorMap,
  type OperationContract,
  type OperationInput,
  toContract,
  toProcedure,
} from "./to-contract.js";
