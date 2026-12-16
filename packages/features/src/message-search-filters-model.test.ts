import { describe, expect, it } from "vitest";
import { messageFromMenu, messageInMenu } from "./message-search-filters-model.js";

const NAMES = { members: ["Ada Park"], managers: ["Release Manager"] };

describe("messageFromMenu", () => {
  it("writes a picked author into the typed words as the operator a member would type", () => {
    const menu = messageFromMenu("flaky deploy", NAMES);

    expect(menu.label).toBe("From");
    expect(menu.set).toBe(false);
    expect(menu.choices.map(({ label, on }) => [label, on])).toEqual([
      ["Anyone", true],
      ["Agents", false],
      ["Ada Park", false],
      ["Release Manager", false],
    ]);
    expect(menu.choices.find(({ label }) => label === "Ada Park")?.typed).toBe(
      'flaky deploy from:@"Ada Park"',
    );
  });

  it("reads a typed operator back as the chip's value, and Anyone clears it", () => {
    const menu = messageFromMenu("deploy from:agents after:2026-12-01", NAMES);

    expect(menu.label).toBe("From: Agents");
    expect(menu.set).toBe(true);
    expect(menu.choices.find(({ on }) => on)?.label).toBe("Agents");
    expect(menu.choices[0]?.typed).toBe("deploy after:2026-12-01");
  });

  it("keeps a date still being typed when an author is picked", () => {
    const menu = messageFromMenu("deploy after:2026-1", NAMES);

    expect(menu.choices.find(({ label }) => label === "Agents")?.typed).toBe(
      "deploy after:2026-1 from:agents",
    );
  });
});

describe("messageInMenu", () => {
  it("offers the Inbox and each Manager, keeping a typed task key on the chip", () => {
    expect(messageInMenu("deploy", NAMES).choices.map(({ label }) => label)).toEqual([
      "Anywhere",
      "Inbox",
      "Release Manager",
    ]);

    const keyed = messageInMenu("deploy in:ACME-42", NAMES);

    expect(keyed.label).toBe("In: ACME-42");
    expect(keyed.set).toBe(true);
    expect(keyed.choices.some(({ on }) => on)).toBe(false);
    expect(keyed.choices.find(({ label }) => label === "Inbox")?.typed).toBe("deploy in:inbox");
  });
});
