// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { settleQueries, withQueryClient } from "../testing/copy-feedback.js";
import { AdminDoorsProvider, adminReadsAnswering } from "./admin-doors.js";
import { adminBillingQuery, useAdminRead } from "./admin-queries.js";

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
});

function BillingMonth(): string {
  const { read } = useAdminRead((reads) => adminBillingQuery(reads, {}));

  return read.data?.month ?? "unread";
}

test("an admin read held at the gate asks the service nothing until the gate opens", async () => {
  const asked: string[] = [];

  const reads = adminReadsAnswering(
    async ({ procedure }) => {
      asked.push(procedure);

      return { answer: { month: "2026-12" } };
    },
    async () => true,
  );

  const container = document.createElement("div");

  root = createRoot(container);

  const draw = async (held: boolean) => {
    const gate = {
      heldAtGate: () => held,
      signedOut: () => createElement("p"),
      forbidden: () => createElement("p"),
    };

    act(() =>
      root?.render(
        withQueryClient(
          createElement(
            AdminDoorsProvider,
            { value: { reads, gate } },
            createElement(BillingMonth),
          ),
        ),
      ),
    );
    await settleQueries();
  };

  await draw(true);
  expect(asked).toEqual([]);
  expect(container.textContent).toBe("unread");

  await draw(false);
  expect(asked).toEqual(["billing"]);
  expect(container.textContent).toBe("2026-12");
});
