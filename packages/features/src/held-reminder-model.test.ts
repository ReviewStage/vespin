import { expect, test } from "vitest";
import { heldReminders } from "./held-reminder-model.js";

const DUE = { messageId: "m", due: true, at: 1_000 } as const;

test("a reminder come due on a card the reader saw stays marked once viewing lets it go, and is drawn as it stands until then", () => {
  const holds = heldReminders();

  expect(holds.held("card", true, DUE, true)).toBeUndefined();
  expect(holds.held("card", true, undefined, false)).toEqual(DUE);
});

test("a reminder let go before the card stood for the reader marks nothing", () => {
  const holds = heldReminders();

  holds.held("card", false, DUE, true);

  expect(holds.held("card", true, undefined, false)).toBeUndefined();
});

test("a reminder standing again, on a message or the whole thread, lets the held one go", () => {
  const later = { messageId: "m", due: false, at: 9_000 } as const;
  const onMessage = heldReminders();
  const onThread = heldReminders();

  onMessage.held("card", true, DUE, true);
  onMessage.held("card", true, later, true);
  onThread.held("card", true, DUE, true);
  onThread.held("card", true, undefined, true);

  expect(onMessage.held("card", true, undefined, false)).toBeUndefined();
  expect(onThread.held("card", true, undefined, false)).toBeUndefined();
});

test("the reader removing the reminder on the card lets the held one go", () => {
  const holds = heldReminders();

  holds.held("card", true, DUE, true);
  holds.letGo("card");

  expect(holds.held("card", true, undefined, false)).toBeUndefined();
});

test("a view opened again draws what stands", () => {
  heldReminders().held("card", true, DUE, true);

  expect(heldReminders().held("card", true, undefined, false)).toBeUndefined();
});
