import { describe, expect, it } from "vitest";
import { chiefWordsLaid, iosChiefAskOf } from "./ios-chief-ask-link.js";

describe("iosChiefAskOf", () => {
  it("reads the words a Siri prompt carries, decoded", () => {
    expect(iosChiefAskOf("vespin://message-chief?words=Fix%20the%20login%20%26%20signup")).toEqual({
      words: "Fix the login & signup",
    });
  });

  it("asks with no words where the link carries none", () => {
    expect(iosChiefAskOf("vespin://message-chief")).toEqual({ words: undefined });
  });

  it("leaves every other link alone", () => {
    expect(iosChiefAskOf("vespin://tasks/agent/a1?words=hi")).toBeUndefined();
  });
});

describe("chiefWordsLaid", () => {
  it("lays the asked words under a draft already typed", () => {
    expect(chiefWordsLaid("Check the deploy", "Make me an automation that ")).toBe(
      "Check the deploy\n\nMake me an automation that ",
    );
  });

  it("lays them once when the draft already ends with them", () => {
    expect(chiefWordsLaid("Make me an automation that ", "Make me an automation that ")).toBe(
      "Make me an automation that ",
    );
  });
});
