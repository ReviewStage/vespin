import { expect, it } from "@effect/vitest";
import { getTestDB, openWorkspace } from "@repo/database/testing";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import {
  CONNECTION_PREVIEW_PROVIDER,
  type ConnectionPreviewProvider,
} from "@repo/features/link-preview-route";
import { LINK_PREVIEW_REFUSAL } from "@repo/features/link-preview-wire";
import type { WireRecord, WireValue } from "@repo/wire";
import { Effect, Layer, Result } from "effect";
import {
  beginIntegrationSignIn,
  completeIntegrationSignIn,
} from "../integrations/integration-store.js";
import { memberIntegrationGrant } from "../integrations/integration-token.js";
import { NO_GITHUB, openGithubUser } from "../testing/github-app-fake.js";
import {
  CONNECTOR_ASKED_NOTHING,
  firstIntegrationAccount,
  integrationConnectOf,
  openIntegrationOwner,
} from "../testing/integration-connect.js";
import {
  type ConnectionToolRead,
  readConnectionPreview,
  readThroughOwnConnections,
} from "./link-connection-read.js";

const ISSUE_URL = "https://linear.app/ada/issue/REL-42/invite-a-teammate-by-email";
const PAGE_URL = "https://www.notion.so/ada/Launch-plan-368af88350a380f2acedc56d76e57c98";
const PAGE_ID = "368af883-50a3-80f2-aced-c56d76e57c98";

function textResult(value: WireRecord): WireValue {
  return { content: [{ type: "text", text: JSON.stringify(value) }] };
}

function answering(
  owner: string,
  provider: ConnectionPreviewProvider,
  ...connections: readonly WireValue[]
): ConnectionToolRead<never> {
  return (reader, asked, _tool, _input, accept) =>
    Effect.sync(() => {
      if (reader.userId !== owner || asked !== provider) return undefined;

      for (const result of connections) {
        const read = accept(result);

        if (read !== undefined) return read;
      }

      return undefined;
    });
}

const ISSUE_FIELDS = {
  id: "REL-42",
  title: "Invite a teammate by email",
  description:
    "## Why\n\nMembers wait on an **admin** to add a teammate. See [the spec](https://x).",
  status: "In Progress",
  assignee: "Grace Hopper",
  updatedAt: "2026-12-15T14:00:00.000Z",
  url: "https://linear.app/ada/issue/REL-42/invite-a-teammate-by-email",
};

const ISSUE = textResult(ISSUE_FIELDS);

const OTHER_WORKSPACE_ISSUE = textResult({
  ...ISSUE_FIELDS,
  title: "Rotate the staging keys",
  url: "https://linear.app/globex/issue/REL-42/rotate-the-staging-keys",
});

const ISSUE_ROUTE = {
  provider: CONNECTION_PREVIEW_PROVIDER.LINEAR,
  ref: "REL-42",
  home: "ada",
} as const;

const ISSUE_PREVIEW = {
  url: ISSUE_URL,
  title: "Invite a teammate by email",
  description: "Why Members wait on an admin to add a teammate. See the spec.",
  facts: ["REL-42", "In Progress", "Grace Hopper"],
  at: Date.parse("2026-12-15T14:00:00.000Z"),
  connected: true,
};

const PAGE = textResult({
  metadata: { type: "page" },
  title: "Launch plan",
  path: "Relay › Launches",
  page_last_edited_at: "2026-12-14T09:30:00.000Z",
  text: '<page url="x">\n<properties>\n{"Status":"Done"}\n</properties>\n<content>\n## Goal\n\nShip invites on Thursday.\n\n- [ ] Write the post\n<p />\n</content>\n</page>',
});

it.effect("a Linear issue previews its key, status, assignee, and first words", () =>
  Effect.gen(function* () {
    const read = yield* readConnectionPreview(
      { organizationId: "workspace-one", userId: "user-ada" },
      ISSUE_URL,
      ISSUE_ROUTE,
      answering("user-ada", CONNECTION_PREVIEW_PROVIDER.LINEAR, ISSUE),
    );

    expect(read).toEqual({ preview: ISSUE_PREVIEW });
  }),
);

it.effect("an issue with the same key in another workspace is passed over", () =>
  Effect.gen(function* () {
    const alone = yield* readConnectionPreview(
      { organizationId: "workspace-one", userId: "user-ada" },
      ISSUE_URL,
      ISSUE_ROUTE,
      answering("user-ada", CONNECTION_PREVIEW_PROVIDER.LINEAR, OTHER_WORKSPACE_ISSUE),
    );

    expect(alone).toEqual({ refused: LINK_PREVIEW_REFUSAL.UNREAD });

    const after = yield* readConnectionPreview(
      { organizationId: "workspace-one", userId: "user-ada" },
      ISSUE_URL,
      ISSUE_ROUTE,
      answering("user-ada", CONNECTION_PREVIEW_PROVIDER.LINEAR, OTHER_WORKSPACE_ISSUE, ISSUE),
    );

    expect(after).toEqual({ preview: ISSUE_PREVIEW });
  }),
);

it.effect("an answer that is not the issue does not stop a later connection", () =>
  Effect.gen(function* () {
    const read = yield* readConnectionPreview(
      { organizationId: "workspace-one", userId: "user-ada" },
      ISSUE_URL,
      ISSUE_ROUTE,
      answering(
        "user-ada",
        CONNECTION_PREVIEW_PROVIDER.LINEAR,
        textResult({ error: "Entity not found: Issue" }),
        ISSUE,
      ),
    );

    expect(read).toEqual({ preview: ISSUE_PREVIEW });
  }),
);

it.effect("a Notion page previews its title, place, and the start of its content", () =>
  Effect.gen(function* () {
    const route = {
      provider: CONNECTION_PREVIEW_PROVIDER.NOTION,
      ref: PAGE_ID,
    } as const;

    const read = yield* readConnectionPreview(
      { organizationId: "workspace-one", userId: "user-ada" },
      PAGE_URL,
      route,
      answering("user-ada", CONNECTION_PREVIEW_PROVIDER.NOTION, PAGE),
    );

    expect(read).toEqual({
      preview: {
        url: PAGE_URL,
        title: "Launch plan",
        description: "Goal Ship invites on Thursday. Write the post",
        facts: ["Relay › Launches"],
        at: Date.parse("2026-12-14T09:30:00.000Z"),
        connected: true,
      },
    });
  }),
);

it.effect("a member with no connection that answers gets no preview", () =>
  Effect.gen(function* () {
    const read = yield* readConnectionPreview(
      { organizationId: "workspace-one", userId: "user-grace" },
      ISSUE_URL,
      ISSUE_ROUTE,
      answering("user-ada", CONNECTION_PREVIEW_PROVIDER.LINEAR, ISSUE),
    );

    expect(read).toEqual({ refused: LINK_PREVIEW_REFUSAL.UNREAD });
  }),
);

it.layer(
  Layer.mergeAll(
    getTestDB(),
    NO_GITHUB,
    integrationConnectOf(() => CONNECTOR_ASKED_NOTHING),
  ),
)("a member's own connections", (it) => {
  it.effect("one member's Linear connection reads nothing for another member", () =>
    Effect.gen(function* () {
      const ada = yield* openIntegrationOwner(yield* openGithubUser());
      const grace = yield* openIntegrationOwner(yield* openGithubUser());
      const adaElsewhere = { ...ada, organizationId: yield* openWorkspace(ada.userId) };
      const account = firstIntegrationAccount(ada.userId, INTEGRATION_PROVIDER.LINEAR);
      yield* beginIntegrationSignIn(ada, account, "state-ada");
      yield* completeIntegrationSignIn(ada, INTEGRATION_PROVIDER.LINEAR, "state-ada");

      expect(Result.isSuccess(yield* memberIntegrationGrant(account, ada))).toBe(true);
      expect(Result.isFailure(yield* memberIntegrationGrant(account, grace))).toBe(true);
      expect(Result.isFailure(yield* memberIntegrationGrant(account, adaElsewhere))).toBe(true);

      const read = yield* readThroughOwnConnections(
        grace,
        CONNECTION_PREVIEW_PROVIDER.LINEAR,
        "get_issue",
        { id: "REL-42" },
        () => "read",
      );

      expect(read).toBeUndefined();
    }),
  );
});
