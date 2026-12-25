import { automationOperations } from "@repo/wire/automations";
import { laterOperations } from "@repo/wire/later";
import { defineOperations, type OperationContract, toContract } from "@repo/wire/operation";
import { repositoryPinOperations } from "@repo/wire/repository-pins";
import { taskFileOperations } from "@repo/wire/task-files";
import { taskFollowerOperations } from "@repo/wire/task-followers";
import { taskSectionOperations } from "@repo/wire/task-sections";
import { taskOperations } from "@repo/wire/tasks";
import { declaredProcedure } from "./base.js";
import { HOSTED_ERRORS } from "./errors.js";

export const hostedOperations = defineOperations([
  ...automationOperations,
  ...laterOperations,
  ...taskOperations,
  ...taskFileOperations,
  ...taskFollowerOperations,
  ...taskSectionOperations,
  ...repositoryPinOperations,
]);

type DeclaredRefusals = (typeof declaredProcedure)["~orpc"]["errorMap"];

export const operationsContract: OperationContract<
  typeof hostedOperations,
  DeclaredRefusals,
  typeof HOSTED_ERRORS
> = toContract(hostedOperations, declaredProcedure, HOSTED_ERRORS);
