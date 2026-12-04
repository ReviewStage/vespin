import { describe, expect, it } from "vitest";
import { chiefWordsLaid, iosChiefAskOf } from "./ios-chief-ask-link.js";

describe("iosChiefAskOf", () => {
  it("reads the words a Siri prompt carries as URLComponents writes them, + ? and & kept", () => {
    expect(
      iosChiefAskOf("vespin://message-chief?words=Why%20is%20C++%20slow?%20Fix%20a&b"),
    ).toEqual({ words: "Why is C++ slow? Fix a&b" });
  });

  it("asks with no words where the link carries none", () => {
    expect(iosChiefAskOf("vespin://message-chief")).toEqual({ words: undefined });
  });

  it("reads a retired New task link's prompt as the Chief of Staff's words", () => {
    expect(iosChiefAskOf("vespin://start-task?prompt=Check%20the%20release")).toEqual({
      words: "Check the release",
    });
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

  it("lays them after a draft that ends with the same word inside another", () => {
    expect(chiefWordsLaid("Please restart", "start")).toBe("Please restart\n\nstart");
  });

  it("lays them once when the draft already ends with them", () => {
    expect(chiefWordsLaid("Make me an automation that ", "Make me an automation that ")).toBe(
      "Make me an automation that ",
    );
  });
});
