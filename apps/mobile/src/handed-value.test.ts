import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, createElement } from "react";
import { create } from "react-test-renderer";
import { afterEach, expect, it, vi } from "vitest";
import { handedValue } from "./handed-value.js";
import { appStateQuery } from "./host/app-state-query.js";

interface Subject {
  readonly id: string;
  readonly name: string;
}

function setAccount(client: QueryClient, id: string | undefined): void {
  const account =
    id === undefined
      ? { status: ACCOUNT_STATUS.SIGNED_OUT }
      : { status: ACCOUNT_STATUS.SIGNED_IN, id };

  // SAFETY: the hook reads only the account slice of the document.
  client.setQueryData(appStateQuery.queryKey, { account } as AppStateSnapshot);
}

afterEach(() => {
  vi.useRealTimers();
});

it("keeps a handed value across a slow push and clears it once taken", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();

  const mailbox = handedValue<Subject>();
  const client = new QueryClient();
  setAccount(client, "account-1");

  let hand: ((value: Subject) => void) | undefined;

  function Writer() {
    hand = mailbox.useHand();

    return null;
  }

  await act(async () => {
    create(createElement(QueryClientProvider, { client }, createElement(Writer)));
  });

  const subject: Subject = { id: "item-1", name: "First" };
  hand?.(subject);

  vi.advanceTimersByTime(10_000);

  let firstRead: Subject | undefined;

  function FirstReader() {
    firstRead = mailbox.useTake("item-1");

    return null;
  }

  await act(async () => {
    create(createElement(QueryClientProvider, { client }, createElement(FirstReader)));
  });

  expect(firstRead).toBe(subject);

  let secondRead: Subject | undefined;

  function SecondReader() {
    secondRead = mailbox.useTake("item-1");

    return null;
  }

  await act(async () => {
    create(createElement(QueryClientProvider, { client }, createElement(SecondReader)));
  });

  expect(secondRead).toBeUndefined();
});

it("matches account and id and clears on replacement or sign-out", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

  const mailbox = handedValue<Subject>();
  const client = new QueryClient();
  setAccount(client, "account-1");

  let hand: ((value: Subject) => void) | undefined;

  function Writer() {
    hand = mailbox.useHand();

    return null;
  }

  function SignOutWatcher({ signedIn }: { readonly signedIn: boolean }) {
    mailbox.useSignOut(signedIn);

    return null;
  }

  let watcher: ReturnType<typeof create> | undefined;

  await act(async () => {
    create(createElement(QueryClientProvider, { client }, createElement(Writer)));
    watcher = create(
      createElement(
        QueryClientProvider,
        { client },
        createElement(SignOutWatcher, { signedIn: true }),
      ),
    );
  });

  const first: Subject = { id: "item-1", name: "First" };
  const second: Subject = { id: "item-2", name: "Second" };
  hand?.(first);

  let wrongIdRead: Subject | undefined;

  function WrongIdReader() {
    wrongIdRead = mailbox.useTake("item-2");

    return null;
  }

  await act(async () => {
    create(createElement(QueryClientProvider, { client }, createElement(WrongIdReader)));
  });

  expect(wrongIdRead).toBeUndefined();

  await act(async () => {
    setAccount(client, "account-2");
  });
  let wrongAccountRead: Subject | undefined;

  function WrongAccountReader() {
    wrongAccountRead = mailbox.useTake("item-1");

    return null;
  }

  await act(async () => {
    create(createElement(QueryClientProvider, { client }, createElement(WrongAccountReader)));
  });

  expect(wrongAccountRead).toBeUndefined();

  await act(async () => {
    setAccount(client, "account-1");
  });
  hand?.(second);

  let replacedRead: Subject | undefined;

  function ReplacedReader() {
    replacedRead = mailbox.useTake("item-1");

    return null;
  }

  await act(async () => {
    create(createElement(QueryClientProvider, { client }, createElement(ReplacedReader)));
  });

  expect(replacedRead).toBeUndefined();

  await act(async () => {
    watcher?.update(
      createElement(
        QueryClientProvider,
        { client },
        createElement(SignOutWatcher, { signedIn: false }),
      ),
    );
  });

  let afterSignOutRead: Subject | undefined;

  function AfterSignOutReader() {
    afterSignOutRead = mailbox.useTake("item-2");

    return null;
  }

  await act(async () => {
    create(createElement(QueryClientProvider, { client }, createElement(AfterSignOutReader)));
  });

  expect(afterSignOutRead).toBeUndefined();
});
