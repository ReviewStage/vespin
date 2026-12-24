import { describe, expect, it } from "vitest";
import { claudeCodeMoments } from "./claude-code-moments.js";
import { NATIVE_MOMENT, type NativeHeld, PLAN_STATUS } from "./native-moments.js";

const HELD: NativeHeld = {
  callName: () => undefined,
  session: "00000000-0000-4000-8000-000000000003",
  sequence: 1,
  planLimited: false,
};

type ApiError = Readonly<{ api_error_status: number; api_error_type?: string }>;

function refusedAssistant(error: string, apiError?: ApiError) {
  return {
    type: "assistant",
    message: { id: "msg_refused", content: [{ type: "text", text: "Request refused." }] },
    error,
    ...apiError,
  };
}

function planStatusesOf(error: string, apiError?: ApiError) {
  return claudeCodeMoments(refusedAssistant(error, apiError), HELD).flatMap((moment) =>
    moment.kind === NATIVE_MOMENT.PLAN ? [moment.status] : [],
  );
}

describe("a Claude plan the API refuses", () => {
  it("stands ineligible, not signed out, when its organization does not allow subscription access, which a new sign-in cannot clear", () => {
    expect(planStatusesOf("oauth_org_not_allowed")).toEqual([PLAN_STATUS.INELIGIBLE]);
    expect(planStatusesOf("authentication_failed")).toEqual([PLAN_STATUS.INVALID]);
  });

  it.each([
    [{ api_error_status: 401 }, [PLAN_STATUS.INVALID]],
    [{ api_error_status: 403, api_error_type: "permission_error" }, [PLAN_STATUS.INVALID]],
    [{ api_error_status: 403, api_error_type: "origin_rejected" }, []],
    [{ api_error_status: 403 }, []],
  ])("reads a credential refused only from the provider's own answer: %o", (apiError, statuses) => {
    expect(planStatusesOf("authentication_failed", apiError)).toEqual(statuses);
  });
});
