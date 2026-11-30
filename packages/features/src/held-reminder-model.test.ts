/**
 * held-reminder-model.test.ts -- a card keeps the reminder come due it marked while its feed stays open, once viewing lets the reminder go; the reader's own removal, a reminder set again for later, and the next view draw what stands.
 */

import { expect, test } from "vitest";
import { heldReminders } from "./held-reminder-model.js";

/** A reminder come due on message "m". */
const DUE = { messageId: "m", due: true, at: 1_000 } as const;

test("a reminder come due on a card the reader saw stands marked once viewing lets it go", () => {
  const holds = heldReminders();

  expect(holds.reminder("card", true, DUE)).toEqual(DUE);
  expect(holds.reminder("card", true, undefined)).toEqual(DUE);
});

test("a reminder let go before the card stood for the reader marks nothing", () => {
  const holds = heldReminders();

  holds.reminder("card", false, DUE);

  expect(holds.reminder("card", true, undefined)).toBeUndefined();
});

test("the reader removing the reminder, or setting it again for later, draws what they did", () => {
  const holds = heldReminders();
  const later = { messageId: "m", due: false, at: 9_000 } as const;

  holds.reminder("card", true, DUE);
  holds.letGo("card");

  expect(holds.reminder("card", true, undefined)).toBeUndefined();

  holds.reminder("card", true, DUE);

  expect(holds.reminder("card", true, later)).toEqual(later);
  expect(holds.reminder("card", true, undefined)).toBeUndefined();
});

test("a view opened again draws what stands", () => {
  heldReminders().reminder("card", true, DUE);

  expect(heldReminders().reminder("card", true, undefined)).toBeUndefined();
});
