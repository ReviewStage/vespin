import type { Client } from "@modelcontextprotocol/client";
import { AUTOMATION_TRIGGER } from "@repo/features/automation-wire";
import { NOTE_KIND } from "@repo/features/description-notes";
import { PAGE_SANDBOX_ORIGIN } from "@repo/features/page-frame";
import { Redacted, Schema } from "effect";
import type { PageSandbox } from "../pages/page-links.js";
import type { InstallationFixture } from "./github-app-fake.js";
import { MEMBER_MCP_TEST } from "./member-mcp-auth.js";

export type ToolArguments = NonNullable<Parameters<Client["callTool"]>[0]["arguments"]>;

export const ThreadHeaderSchema = Schema.Struct({
  id: Schema.String,
  status: Schema.String,
  agentTitle: Schema.NullOr(Schema.String),
  waitsOnMember: Schema.Boolean,
  ask: Schema.optionalKey(Schema.String),
});

export const decodeInbox = Schema.decodeUnknownSync(
  Schema.Struct({
    threads: Schema.Array(Schema.Record(Schema.String, Schema.Unknown)),
    nextOffset: Schema.optionalKey(Schema.Number),
  }),
);

export const decodeThreadRead = Schema.decodeUnknownSync(
  Schema.Struct({
    thread: Schema.Struct({
      ...ThreadHeaderSchema.fields,
      askId: Schema.optionalKey(Schema.String),
      openAsk: Schema.optionalKey(Schema.Struct({ id: Schema.String })),
      messages: Schema.Array(
        Schema.Struct({
          id: Schema.String,
          from: Schema.String,
          fromUserId: Schema.optionalKey(Schema.String),
          text: Schema.String,
        }),
      ),
      older: Schema.optionalKey(Schema.String),
    }),
  }),
);

export const WEEKLY = {
  kind: AUTOMATION_TRIGGER.SCHEDULE,
  cron: "0 9 * * 1",
  timezone: "Europe/London",
} as const;

export const DESCRIPTION_NOTE = {
  kind: NOTE_KIND.ADD,
  section: "Problem",
  text: "Seats drift.",
} as const;

export const decodeAnswer = Schema.decodeUnknownSync(
  Schema.Struct({
    isError: Schema.optionalKey(Schema.Boolean),
    content: Schema.Tuple([Schema.Struct({ type: Schema.Literal("text"), text: Schema.String })]),
  }),
);

export const PAGE_SANDBOX: PageSandbox = {
  origin: PAGE_SANDBOX_ORIGIN,
  key: Redacted.make("synthetic-page-link-key-for-tests-only-0000"),
  appOrigins: [MEMBER_MCP_TEST.ORIGIN],
};

export const RELAY_INSTALLATION: InstallationFixture = {
  id: 7101,
  login: "acme",
  repositories: [
    { owner: "acme", name: "relay" },
    { owner: "acme", name: "shared" },
  ],
};

export const STRANGER_ZEPH_INSTALLATION: InstallationFixture = {
  id: 7104,
  login: "zeph",
  repositories: [{ owner: "zeph", name: "ledger" }],
};
