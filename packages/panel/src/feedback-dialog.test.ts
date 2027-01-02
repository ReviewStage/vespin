// @vitest-environment jsdom

import assert from "node:assert/strict";
import { ACCOUNT_PROVIDER, ACCOUNT_STATUS, type AccountSnapshot } from "@repo/credentials/snapshot";
import {
  FEEDBACK_KIND,
  FEEDBACK_WORDS,
  type FeedbackKind,
  type FeedbackSubmission,
} from "@repo/features/feedback";
import { ACT_KIND } from "@repo/host/acts";
import { taskListFollowing } from "@repo/host/task-list-following";
import { REPLAY_PRIVATE } from "@repo/ui/session-replay-marks";
import { mount } from "@repo/ui/testing/mount";
import { QueryClient } from "@tanstack/react-query";
import { act, createElement, useState } from "react";
import { expect, test, vi } from "vitest";
import { FeedbackDialog } from "./feedback-dialog.js";
import { PanelHostData } from "./host-data.js";
import { fakeActPort } from "./testing/app-bridge.js";
import { settle, withQueryClient } from "./testing/copy-feedback.js";

function button(label: string): HTMLButtonElement | null {
  return document.querySelector(`button[aria-label="${label}"]`);
}

async function attach(name: string): Promise<void> {
  const picker = document.querySelector<HTMLInputElement>('input[type="file"]');

  if (picker === null) throw new Error("no file picker drawn");
  Object.defineProperty(picker, "files", {
    configurable: true,
    value: [new File(["picture"], name, { type: "image/png" })],
  });
  act(() => {
    picker.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await vi.waitFor(() => expect(button(`Remove ${name}`)).not.toBeNull());
}

function box(label: string): HTMLTextAreaElement {
  const field = document.querySelector<HTMLTextAreaElement>(`textarea[aria-label="${label}"]`);
  assert(field, `The ${label} box is not drawn.`);

  return field;
}

function line(label: string): HTMLInputElement {
  const field = document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`);
  assert(field, `The ${label} field is not drawn.`);

  return field;
}

function typeInto(field: HTMLTextAreaElement | HTMLInputElement, value: string): void {
  act(() => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value")?.set?.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function press(name: string): void {
  const control = [
    ...document.querySelectorAll<HTMLElement>('button, [role="radio"], [role="tab"]'),
  ].find((each) => (each.getAttribute("aria-label") ?? each.textContent) === name);

  assert(control, `${name} is not drawn.`);
  act(() => control.click());
}

test("an attached image opens in the viewer, and its remove button only removes it", async () => {
  mount(
    createElement(
      PanelHostData,
      { client: new QueryClient(), taskList: taskListFollowing().collections },
      createElement(FeedbackDialog, {
        kind: FEEDBACK_KIND.FEEDBACK,
        account: undefined,
        onKind: () => {},
        onClose: () => {},
      }),
    ),
  );
  await attach("first.png");
  await attach("second.png");

  act(() => button("Remove first.png")?.click());
  expect(button("Open first.png")).toBeNull();
  expect(document.querySelector(".attachment-viewer")).toBeNull();

  act(() => button("Open second.png")?.click());
  expect(document.querySelector('.attachment-viewer img[alt="second.png"]')).not.toBeNull();
  expect(document.querySelector(`.attachment-viewer-title .${REPLAY_PRIVATE}`)?.textContent).toBe(
    "second.png",
  );
});

test("Feedback and Prompt share one draft, and sending it clears both", async () => {
  const sent: FeedbackSubmission[] = [];
  fakeActPort({
    [ACT_KIND.FEEDBACK_SEND]: async ({ submission }) => {
      sent.push(submission);

      return { delivered: true };
    },
  });

  let open: (kind: FeedbackKind) => void = () => undefined;

  function Window() {
    const [kind, setKind] = useState<FeedbackKind | undefined>(FEEDBACK_KIND.FEEDBACK);
    open = setKind;

    return createElement(FeedbackDialog, {
      kind,
      account: undefined,
      onKind: setKind,
      onClose: () => setKind(undefined),
    });
  }

  mount(withQueryClient(createElement(Window)));
  await settle();

  typeInto(box("Feedback"), "Add a dark theme");
  await attach("shot.png");

  press("Prompt");
  expect(box("Prompt").value).toBe("Add a dark theme");
  expect(button("Remove shot.png")).not.toBeNull();

  typeInto(box("Prompt"), "Add a dark theme to Settings");
  press("Feedback");
  expect(box("Feedback").value).toBe("Add a dark theme to Settings");

  press("Prompt");
  press("Send");
  await settle();
  expect(sent).toMatchObject([
    {
      kind: FEEDBACK_KIND.PROMPT,
      message: "Add a dark theme to Settings",
      images: [{ name: "shot.png" }],
    },
  ]);

  act(() => open(FEEDBACK_KIND.FEEDBACK));
  expect(box("Feedback").value).toBe("");
  expect(button("Remove shot.png")).toBeNull();
  press("Prompt");
  expect(box("Prompt").value).toBe("");
});

function signedIn(email: string, id = "user-1", name = "Jamie Rivera"): AccountSnapshot {
  return {
    status: ACCOUNT_STATUS.SIGNED_IN,
    id,
    name,
    email,
    provider: ACCOUNT_PROVIDER.GITHUB,
  };
}

const REGULAR = signedIn("jamie@example.com");
const UNROUTABLE = signedIn("dev@local");

async function openFor(
  account: AccountSnapshot | undefined,
  kind: FeedbackKind = FEEDBACK_KIND.FEEDBACK,
) {
  const sent: FeedbackSubmission[] = [];
  fakeActPort({
    [ACT_KIND.FEEDBACK_SEND]: async ({ submission }) => {
      sent.push(submission);

      return { delivered: true };
    },
  });

  mount(
    withQueryClient(
      createElement(FeedbackDialog, {
        kind,
        account,
        workspace: { id: "workspace-1", name: "Relay" },
        onKind: () => {},
        onClose: () => {},
      }),
    ),
  );
  await settle();
  const message = document.querySelector("textarea");
  assert(message, "The message box is not drawn.");
  typeInto(message, "A note");

  return sent;
}

async function sendNote(): Promise<void> {
  press("Send");
  await settle();
}

function senderOf({ name, email, replyTo }: FeedbackSubmission) {
  return { name, email, replyTo };
}

const NOBODY = { name: undefined, email: undefined, replyTo: undefined };

test.each([
  {
    who: "a regular account is prefilled and sent as it stands",
    account: REGULAR,
    prefilled: ["Jamie Rivera", "jamie@example.com"],
    typed: {},
    credited: { name: "Jamie Rivera", email: "jamie@example.com", replyTo: undefined },
  },
  {
    who: "a regular account's changed address is sent in place of the account's",
    account: REGULAR,
    prefilled: ["Jamie Rivera", "jamie@example.com"],
    typed: { email: " jamie@example.org " },
    credited: { name: "Jamie Rivera", email: undefined, replyTo: "jamie@example.org" },
  },
  {
    who: "an account that cannot take mail is asked for an address, and keeps its own without one",
    account: UNROUTABLE,
    prefilled: ["Jamie Rivera", ""],
    typed: {},
    credited: { name: "Jamie Rivera", email: "dev@local", replyTo: undefined },
  },
  {
    who: "an account that cannot take mail sends the address typed beside its own",
    account: UNROUTABLE,
    prefilled: ["Jamie Rivera", ""],
    typed: { email: "jamie@example.com" },
    credited: { name: "Jamie Rivera", email: "dev@local", replyTo: "jamie@example.com" },
  },
  {
    who: "someone signed out sends no name or address unless they type one",
    account: undefined,
    prefilled: ["", ""],
    typed: {},
    credited: NOBODY,
  },
  {
    who: "someone signed out sends the name and address they typed",
    account: undefined,
    prefilled: ["", ""],
    typed: { name: "Jamie", email: "jamie@example.com" },
    credited: { name: "Jamie", email: undefined, replyTo: "jamie@example.com" },
  },
  {
    who: "clearing a regular account's name and address sends neither",
    account: REGULAR,
    prefilled: ["Jamie Rivera", "jamie@example.com"],
    typed: { name: "", email: "" },
    credited: NOBODY,
  },
  {
    who: "clearing the name of an account that cannot take mail sends neither",
    account: UNROUTABLE,
    prefilled: ["Jamie Rivera", ""],
    typed: { name: "" },
    credited: NOBODY,
  },
])("$who", async ({ account, prefilled, typed, credited }) => {
  const sent = await openFor(account);
  expect([line(FEEDBACK_WORDS.NAME).value, line(FEEDBACK_WORDS.EMAIL).value]).toEqual(prefilled);

  if (typed.name !== undefined) typeInto(line(FEEDBACK_WORDS.NAME), typed.name);

  if (typed.email !== undefined) typeInto(line(FEEDBACK_WORDS.EMAIL), typed.email);
  await sendNote();

  expect(sent.map(senderOf)).toEqual([credited]);
});

test("another account signing in keeps the message but not the last sender's edits", async () => {
  const sent: FeedbackSubmission[] = [];
  fakeActPort({
    [ACT_KIND.FEEDBACK_SEND]: async ({ submission }) => {
      sent.push(submission);

      return { delivered: true };
    },
  });

  let signIn: (account: AccountSnapshot) => void = () => undefined;

  function Window() {
    const [account, setAccount] = useState(REGULAR);
    signIn = setAccount;

    return createElement(FeedbackDialog, {
      kind: FEEDBACK_KIND.FEEDBACK,
      account,
      onKind: () => {},
      onClose: () => {},
    });
  }

  mount(withQueryClient(createElement(Window)));
  await settle();
  typeInto(box("Feedback"), "A note");
  typeInto(line(FEEDBACK_WORDS.NAME), "J.");
  typeInto(line(FEEDBACK_WORDS.EMAIL), "jamie@example.org");

  act(() => signIn(signedIn("sam@example.com", "user-2", "Sam Lee")));
  await sendNote();

  expect(sent).toMatchObject([{ message: "A note" }]);
  expect(sent.map(senderOf)).toEqual([
    { name: "Sam Lee", email: "sam@example.com", replyTo: undefined },
  ]);
});

test("an address that cannot take mail holds the note until it is mended", async () => {
  const sent = await openFor(UNROUTABLE);
  const email = line(FEEDBACK_WORDS.EMAIL);
  typeInto(email, "jamie@example");
  expect(email.getAttribute("aria-invalid")).toBeNull();

  await sendNote();
  expect(sent).toEqual([]);
  expect(document.activeElement).toBe(email);
  expect(email.getAttribute("aria-invalid")).toBe("true");
  expect(document.body.textContent).toContain(FEEDBACK_WORDS.EMAIL_INVALID);

  typeInto(email, "jamie@example.com");
  expect(email.getAttribute("aria-invalid")).toBeNull();
  await sendNote();
  expect(sent.map(({ replyTo }) => replyTo)).toEqual(["jamie@example.com"]);
});

test("a connection request names its workspace only while it is signed", async () => {
  const sent = await openFor(REGULAR, FEEDBACK_KIND.CONNECTION);
  expect(document.body.textContent).toContain("Relay workspace");

  typeInto(line(FEEDBACK_WORDS.NAME), "");
  typeInto(line(FEEDBACK_WORDS.EMAIL), "");
  expect(document.body.textContent).not.toContain("Relay workspace");

  await sendNote();
  expect(sent.map(({ workspace }) => workspace)).toEqual([undefined]);
});
