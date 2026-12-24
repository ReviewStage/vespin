import { automationOperations } from "@repo/wire/automations";
import { defineOperations, type OperationContract, toContract } from "@repo/wire/operation";
import { declaredProcedure } from "./base.js";
import { HOSTED_ERRORS } from "./errors.js";

export const hostedOperations = defineOperations(automationOperations);

type DeclaredRefusals = (typeof declaredProcedure)["~orpc"]["errorMap"];

export const operationsContract: OperationContract<
  typeof hostedOperations,
  DeclaredRefusals,
  typeof HOSTED_ERRORS
> = toContract(hostedOperations, declaredProcedure, HOSTED_ERRORS);
