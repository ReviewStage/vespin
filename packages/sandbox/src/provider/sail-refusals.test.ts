import assert from "node:assert/strict";
import { NotFoundError, PermissionDeniedError, SailboxTerminatedError } from "@sailresearch/sdk";
import { it } from "vitest";
import { REFUSAL, sandboxRefusal } from "../refusal.js";

it.each([
  {
    said: "a missing box is gone",
    cause: new NotFoundError("Sailbox sbx_fixture not found"),
    code: REFUSAL.GONE,
  },
  {
    said: "a refused credential is a credential refusal",
    cause: new PermissionDeniedError("not permitted"),
    code: REFUSAL.CREDENTIAL,
  },
  {
    said: "a terminated box is gone",
    cause: new SailboxTerminatedError("sailbox terminated"),
    code: REFUSAL.GONE,
  },
])("the Sail SDK's typed errors carry the status the mapping reads: $said", ({ cause, code }) => {
  assert.equal(sandboxRefusal(cause).code, code);
});
