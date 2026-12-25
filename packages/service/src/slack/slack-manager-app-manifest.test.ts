import { MANAGER_ROLE } from "@repo/features/agent-wire";
import { describe, expect, it } from "vitest";
import { slackManagerAppManifest, slackManagerTitle } from "./slack-manager-app-manifest.js";

const AGENT_ID = "6f1c2a7e-0b9d-4e53-8a51-2f0d3c9b7e11";
const ORIGIN = "https://vespin.example";

describe("slackManagerAppManifest", () => {
  it("writes a Manager's app with its own name, scopes, events, and per-agent URLs", () => {
    expect(
      slackManagerAppManifest({
        agentId: AGENT_ID,
        title: "Charles",
        handle: null,
        memberNames: ["Charles Pan"],
        origin: ORIGIN,
      }),
    ).toEqual({
      display_information: {
        name: "Charles (Vespin)",
        description: "Charles, a Vespin Manager.",
      },
      features: {
        bot_user: { display_name: "Charles (Vespin)", always_online: true },
        agent_view: { agent_description: "Charles, a Vespin Manager." },
        app_home: {
          home_tab_enabled: false,
          messages_tab_enabled: true,
          messages_tab_read_only_enabled: false,
        },
      },
      oauth_config: {
        redirect_urls: [`${ORIGIN}/api/slack/managers/${AGENT_ID}/oauth`],
        scopes: {
          bot: [
            "app_mentions:read",
            "assistant:write",
            "channels:history",
            "channels:read",
            "chat:write",
            "chat:write.customize",
            "files:read",
            "files:write",
            "groups:history",
            "groups:read",
            "im:history",
            "im:write",
            "reactions:read",
            "reactions:write",
            "usergroups:read",
            "users:read",
            "users:read.email",
          ],
        },
      },
      settings: {
        event_subscriptions: {
          request_url: `${ORIGIN}/api/slack/managers/${AGENT_ID}/events`,
          bot_events: [
            "app_mention",
            "message.im",
            "message.channels",
            "message.groups",
            "reaction_added",
            "reaction_removed",
            "app_uninstalled",
            "tokens_revoked",
          ],
        },
        interactivity: {
          is_enabled: true,
          request_url: `${ORIGIN}/api/slack/managers/${AGENT_ID}/interactivity`,
        },
        org_deploy_enabled: false,
      },
    });
  });

  it("cuts a long title to Slack's 35-character app name", () => {
    const manifest = slackManagerAppManifest({
      agentId: AGENT_ID,
      title: "Quarterly release coordination and triage manager",
      handle: null,
      memberNames: [],
      origin: ORIGIN,
    });

    expect(manifest.display_information.name).toBe("Quarterly release coordination and");
  });

  it("names the app and its bot user by the handle the member picked, whatever the title", () => {
    const manifest = slackManagerAppManifest({
      agentId: AGENT_ID,
      title: "Growth & Customers",
      handle: "Growth and Customers",
      memberNames: [],
      origin: ORIGIN,
    });

    expect([manifest.display_information.name, manifest.features.bot_user.display_name]).toEqual([
      "Growth and Customers",
      "Growth and Customers",
    ]);
  });
});

describe("slackManagerTitle", () => {
  it("names each member's Chief of Staff after its member, by full name where first names repeat, so two never share a Slack name, and leaves a shared Manager's title", () => {
    const members = [
      { userId: "dean", name: "Dean Stratakos" },
      { userId: "charles", name: "Charles Pan" },
      { userId: "alex-k", name: "Alex Kim" },
      { userId: "alex-r", name: "Alex Rivera" },
    ];

    const chief = { title: "Chief of Staff", managerRole: MANAGER_ROLE.CHIEF_OF_STAFF };

    expect(
      [
        { ...chief, userId: "dean" },
        { ...chief, userId: "charles" },
        { ...chief, userId: "alex-k" },
        { ...chief, userId: "alex-r" },
        { title: "Release manager", managerRole: null, userId: "dean" },
      ].map((manager) => slackManagerTitle(manager, members)),
    ).toEqual([
      "Dean's Chief of Staff",
      "Charles's Chief of Staff",
      "Alex Kim's Chief of Staff",
      "Alex Rivera's Chief of Staff",
      "Release manager",
    ]);
  });
});
