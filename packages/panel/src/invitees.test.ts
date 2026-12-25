// @vitest-environment jsdom

import {
  INVITATION_BATCH_MAX,
  INVITATION_ROLE,
  WORKSPACE_INVITE_REFUSAL,
  type WorkspaceInviteBatchAnswer,
} from "@repo/features/workspace-invitation-wire";
import { ACT_KIND } from "@repo/host/acts";
import { EMAIL_CHIP_STATE } from "@repo/ui";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { type Invitees, useInvitees, WORKSPACE_INVITE_REFUSAL_WORDS } from "./invitees.js";
import { type InviteAsk, useInviteDialog } from "./settings/invite-dialog.js";
import { type AnyAct, FAKE_ANSWER, fakeActs } from "./testing/app-bridge.js";
import { handState, signedInAs } from "./testing/app-state.js";
import { withQueryClient } from "./testing/copy-feedback.js";
import { installScrollIntoView } from "./testing/scroll-into-view.js";
import { toastManager } from "./toast.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const WORKSPACE_ID = "ws-batch-test";

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

function invitationFor(email: string) {
  return {
    id: `inv-${email}`,
    email,
    role: INVITATION_ROLE.MEMBER,
    expiresAt: "2026-12-30T00:00:00.000Z",
    acceptUrl: `https://vespin.dev/accept-invitation?id=inv-${email}&email=${encodeURIComponent(email)}`,
  };
}

async function flush() {
  await act(async () => {
    for (let tick = 0; tick < 8; tick += 1) await Promise.resolve();
  });
}

test("useInvitees sends all emails in one batch request and updates accepted and refused chips", async () => {
  const sent: AnyAct[] = [];

  const answer: WorkspaceInviteBatchAnswer = {
    invitations: [invitationFor("alice@example.com")],
    refused: [{ email: "bob@example.com", reason: WORKSPACE_INVITE_REFUSAL.ALREADY_INVITED }],
  };

  handState({}, signedInAs({ id: "owner-1", email: "owner@example.com", name: "Owner" }));
  fakeActs({
    act: async (called) => {
      sent.push(called);

      if (called.kind === ACT_KIND.WORKSPACE_INVITE_BATCH) {
        return { status: FAKE_ANSWER.DONE, value: answer };
      }

      return { status: FAKE_ANSWER.REFUSED, reason: "unexpected act" };
    },
  });

  let latest: Invitees | undefined;

  function Probe() {
    latest = useInvitees("owner@example.com");

    return null;
  }

  root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() => root?.render(withQueryClient(createElement(Probe))));
  await flush();

  act(() => {
    latest?.add("alice@example.com, bob@example.com");
  });

  let refused: readonly string[] = [];
  await act(async () => {
    refused = (await latest?.send(WORKSPACE_ID, ["alice@example.com", "bob@example.com"])) ?? [];
  });

  expect(sent).toEqual([
    {
      kind: ACT_KIND.WORKSPACE_INVITE_BATCH,
      payload: {
        workspaceId: WORKSPACE_ID,
        emails: ["alice@example.com", "bob@example.com"],
        role: INVITATION_ROLE.MEMBER,
      },
    },
  ]);

  expect(refused).toEqual([
    `bob@example.com: ${WORKSPACE_INVITE_REFUSAL_WORDS[WORKSPACE_INVITE_REFUSAL.ALREADY_INVITED]}`,
  ]);

  expect(
    latest?.chips.map((one) => ({ id: one.id, state: one.state, reason: one.reason })),
  ).toEqual([
    { id: "alice@example.com", state: EMAIL_CHIP_STATE.SENT, reason: undefined },
    {
      id: "bob@example.com",
      state: EMAIL_CHIP_STATE.REFUSED,
      reason: WORKSPACE_INVITE_REFUSAL_WORDS[WORKSPACE_INVITE_REFUSAL.ALREADY_INVITED],
    },
  ]);
});

test("useInviteDialog sends one batch request and shows one unified toast for partial refusals", async () => {
  const sent: AnyAct[] = [];

  const answer: WorkspaceInviteBatchAnswer = {
    invitations: [invitationFor("alice@example.com")],
    refused: [
      { email: "bob@example.com", reason: WORKSPACE_INVITE_REFUSAL.ALREADY_INVITED },
      { email: "carol@example.com", reason: WORKSPACE_INVITE_REFUSAL.LIMIT_REACHED },
    ],
  };

  handState({}, signedInAs({ id: "owner-1", email: "owner@example.com", name: "Owner" }));
  fakeActs({
    act: async (called) => {
      sent.push(called);

      if (called.kind === ACT_KIND.WORKSPACE_INVITE_BATCH) {
        return { status: FAKE_ANSWER.DONE, value: answer };
      }

      return { status: FAKE_ANSWER.REFUSED, reason: "unexpected act" };
    },
  });

  const addToast = vi.spyOn(toastManager, "add");

  let inviteAsk: InviteAsk | undefined;

  function Probe() {
    inviteAsk = useInviteDialog({
      workspaceId: WORKSPACE_ID,
      workspaceName: "Acme",
      owner: true,
    });

    return inviteAsk.dialog;
  }

  root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() => root?.render(withQueryClient(createElement(Probe))));
  await flush();

  act(() => {
    inviteAsk?.ask();
  });
  await flush();

  const input = document.querySelector("input");
  expect(input).not.toBeNull();

  act(() => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setter?.call(input, "alice@example.com, bob@example.com, carol@example.com");
    input?.dispatchEvent(new Event("input", { bubbles: true }));
    input?.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await flush();

  const buttons = Array.from(document.querySelectorAll("button"));
  const inviteButton = buttons.find((button) => button.textContent?.trim() === "Invite");
  expect(inviteButton).not.toBeNull();

  act(() => {
    inviteButton?.click();
  });
  await flush();

  expect(sent).toEqual([
    {
      kind: ACT_KIND.WORKSPACE_INVITE_BATCH,
      payload: {
        workspaceId: WORKSPACE_ID,
        emails: ["alice@example.com", "bob@example.com", "carol@example.com"],
        role: INVITATION_ROLE.MEMBER,
      },
    },
  ]);

  expect(addToast).toHaveBeenCalledTimes(1);
  const notice = addToast.mock.calls[0]?.[0]?.data?.notice;
  expect(notice?.words).toContain("bob@example.com");
  expect(notice?.words).toContain("carol@example.com");
});

test("the invite field lights the chip a repeated address names, and its chips take the arrow keys", async () => {
  installScrollIntoView();
  handState({}, signedInAs({ id: "owner-1", email: "owner@example.com", name: "Owner" }));

  let inviteAsk: InviteAsk | undefined;

  function Probe() {
    inviteAsk = useInviteDialog({ workspaceId: WORKSPACE_ID, workspaceName: "Acme", owner: true });

    return inviteAsk.dialog;
  }

  root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() => root?.render(withQueryClient(createElement(Probe))));
  await flush();
  act(() => inviteAsk?.ask());
  await flush();

  const input = document.querySelector("input");

  const type = (words: string) =>
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, words);
      input?.dispatchEvent(new Event("input", { bubbles: true }));
    });

  const press = (key: string) =>
    act(() => {
      document.activeElement?.dispatchEvent(
        new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
      );
    });

  const chips = () => [...document.querySelectorAll(".ui-tag__chip")];

  const lit = () =>
    chips().flatMap((one) => (one.matches("[data-flash]") ? [one.textContent] : []));

  const drawn = () => chips().map((one) => one.textContent);

  act(() => input?.focus());
  type("alice@example.com, bob@example.com, carol@example.com,");
  expect(lit()).toEqual([]);

  type(" ");
  expect(input?.value).toBe("");

  type("BOB@example.com,");
  expect(drawn()).toHaveLength(3);
  expect(lit()).toEqual([expect.stringContaining("bob@example.com")]);

  press("ArrowLeft");
  press("ArrowLeft");
  expect(document.activeElement?.textContent).toContain("bob@example.com");
  press("Backspace");
  expect(drawn()).toHaveLength(2);
  expect(document.activeElement?.textContent).toContain("carol@example.com");
  press("ArrowRight");
  expect(document.activeElement).toBe(input);

  press("Backspace");
  expect(drawn()).toHaveLength(2);
  press("Backspace");
  expect(drawn()).toEqual([expect.stringContaining("alice@example.com")]);

  type("sam@gmail,");
  expect(input?.matches("[aria-invalid]")).toBe(true);
  press("ArrowLeft");
  press("Enter");
  expect(input?.value).toBe("sam@gmail");
  expect(input?.matches("[aria-invalid]")).toBe(false);
});

test("useInvitees chunks submissions larger than the batch maximum", async () => {
  const sent: AnyAct[] = [];

  const emails = Array.from(
    { length: INVITATION_BATCH_MAX + 1 },
    (_, index) => `user${index}@example.com`,
  );

  handState({}, signedInAs({ id: "owner-1", email: "owner@example.com", name: "Owner" }));
  fakeActs({
    act: async (called) => {
      sent.push(called);

      if (called.kind === ACT_KIND.WORKSPACE_INVITE_BATCH) {
        return {
          status: FAKE_ANSWER.DONE,
          value: {
            invitations: called.payload.emails.map(invitationFor),
            refused: [],
          },
        };
      }

      return { status: FAKE_ANSWER.REFUSED, reason: "unexpected act" };
    },
  });

  let latest: Invitees | undefined;

  function Probe() {
    latest = useInvitees("owner@example.com");

    return null;
  }

  root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() => root?.render(withQueryClient(createElement(Probe))));
  await flush();

  let refused: readonly string[] = [];
  await act(async () => {
    refused = (await latest?.send(WORKSPACE_ID, emails)) ?? [];
  });

  expect(refused).toEqual([]);
  expect(sent).toHaveLength(2);
  expect(
    sent.map((one) =>
      one.kind === ACT_KIND.WORKSPACE_INVITE_BATCH ? one.payload.emails.length : 0,
    ),
  ).toEqual([INVITATION_BATCH_MAX, 1]);
});
