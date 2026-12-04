import { describe, expect, it } from "vitest";
import { iosChiefAskOf } from "./ios-chief-ask-link.js";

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
