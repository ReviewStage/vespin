import { expect, it } from "@effect/vitest";
import { CHECK_STATE } from "@repo/features/agent-wire";
import { Effect, Redacted } from "effect";
import { fakeGitHub, fixtureBearer, GITHUB_FIXTURE_MEMBER } from "../testing/github-app-fake.js";
import { pullRequestChecks } from "./pull-requests.js";

it.effect("lists a pull request's commit statuses when its check runs may not be read", () => {
  const github = fakeGitHub(({ url }) => {
    if (new URL(url).pathname.endsWith("/status")) {
      return Response.json({
        statuses: [
          {
            context: "deploy",
            state: "success",
            target_url: null,
            created_at: "2026-12-15T12:00:00Z",
            updated_at: "2026-12-15T12:01:00Z",
          },
        ],
      });
    }

    return Response.json({ message: "Resource not accessible by integration" }, { status: 403 });
  });

  return Effect.gen(function* () {
    const bearer = yield* fixtureBearer(Redacted.make(GITHUB_FIXTURE_MEMBER.TOKEN));
    const checks = yield* pullRequestChecks(bearer, "acme/relay", 42);

    expect(checks).toMatchObject([{ name: "deploy", state: CHECK_STATE.PASSED }]);
  }).pipe(Effect.provide(github.layer));
});
