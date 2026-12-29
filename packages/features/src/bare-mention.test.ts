import { describe, expect, it } from "vitest";
import { bareMentionMatches, bareWordsAround } from "./bare-mention.js";
import { agentCandidate, personCandidate } from "./mention-offer.js";

const WORKSPACE = "vespin";

const PEOPLE = [
  personCandidate({ userId: "u-ada", name: "Ada Lovelace" }, true, WORKSPACE),
  personCandidate({ userId: "u-grace", name: "Grace Hopper" }, false, WORKSPACE),
  personCandidate({ userId: "u-charles", name: "Charles Pan" }, false, WORKSPACE),
  personCandidate({ userId: "u-bo", name: "Bo Li" }, false, WORKSPACE),
  personCandidate({ userId: "u-andrew", name: "Andrew Park" }, false, WORKSPACE),
];

const MANAGERS = [
  agentCandidate({ id: "m-release", name: "Release manager" }, WORKSPACE),
  agentCandidate({ id: "m-chief", name: "Chief of Staff" }, WORKSPACE),
  agentCandidate({ id: "m-ios", name: "iOS engineer" }, WORKSPACE),
];

const ALL = [...PEOPLE, ...MANAGERS];

describe("bareWordsAround", () => {
  it("extracts one-word and two-word trailing candidates at word boundaries", () => {
    expect(bareWordsAround("Sounds good charles", "")).toEqual([
      { query: "good charles", length: 12 },
      { query: "charles", length: 7 },
    ]);
    expect(bareWordsAround("grace", "")).toEqual([{ query: "grace", length: 5 }]);
    expect(bareWordsAround("hey (grace", ")")).toEqual([{ query: "grace", length: 5 }]);
  });

  it("ignores trailing spaces, mid-word carets, @ mentions, and slash or path prefixes", () => {
    expect(bareWordsAround("Sounds good charles ", "")).toEqual([]);
    expect(bareWordsAround("Sounds good cha", "rles")).toEqual([]);
    expect(bareWordsAround("Sounds good @charles", "")).toEqual([]);
    expect(bareWordsAround("/goal", "")).toEqual([]);
    expect(bareWordsAround("https://vespin.dev/grace", "")).toEqual([]);
    expect(bareWordsAround("foo_grace", "")).toEqual([]);
  });
});

describe("bareMentionMatches", () => {
  it("matches a person by first name, prefix, or last name", () => {
    const first = bareMentionMatches(ALL, "Sounds good charles", "", "u-ada");
    expect(first?.word).toEqual({ query: "charles", length: 7 });
    expect(first?.rows.map((row) => row.name)).toEqual(["Charles Pan"]);

    const prefix = bareMentionMatches(ALL, "Ask grac", "", "u-ada");
    expect(prefix?.word).toEqual({ query: "grac", length: 4 });
    expect(prefix?.rows.map((row) => row.name)).toEqual(["Grace Hopper"]);

    const last = bareMentionMatches(ALL, "Ask hopp", "", "u-ada");
    expect(last?.word).toEqual({ query: "hopp", length: 4 });
    expect(last?.rows.map((row) => row.name)).toEqual(["Grace Hopper"]);
  });

  it("matches Managers including two-word prefixes", () => {
    const oneWord = bareMentionMatches(ALL, "Ask release", "", "u-ada");
    expect(oneWord?.word).toEqual({ query: "release", length: 7 });
    expect(oneWord?.rows.map((row) => row.name)).toEqual(["Release manager"]);

    const twoWords = bareMentionMatches(ALL, "Ask release man", "", "u-ada");
    expect(twoWords?.word).toEqual({ query: "release man", length: 11 });
    expect(twoWords?.rows.map((row) => row.name)).toEqual(["Release manager"]);
  });

  it("matches a Manager by its personal name or its role", () => {
    const alex = agentCandidate({ id: "m-alex", name: "Alex", role: "Performance" }, WORKSPACE);

    for (const typed of ["Ask alex", "Ask perf"]) {
      const found = bareMentionMatches([...ALL, alex], typed, "", "u-ada");
      expect(found?.rows.map((row) => row.name)).toEqual(["Alex"]);
    }
  });

  it("allows 2-letter exact first names while suppressing 2-letter prefixes", () => {
    const exactTwo = bareMentionMatches(ALL, "Hey bo", "", "u-ada");
    expect(exactTwo?.rows.map((row) => row.name)).toEqual(["Bo Li"]);

    expect(bareMentionMatches(ALL, "Hey gr", "", "u-ada")).toBeUndefined();
    expect(bareMentionMatches(ALL, "Hey ch", "", "u-ada")).toBeUndefined();
  });

  it("suppresses common 3-letter English stopwords from prefix matching", () => {
    expect(bareMentionMatches(ALL, "Sounds good and", "", "u-ada")).toBeUndefined();
    expect(bareMentionMatches(ALL, "Hey man", "", "u-ada")).toBeUndefined();
    expect(bareMentionMatches(ALL, "Use pan", "", "u-ada")).toBeUndefined();

    const longer = bareMentionMatches(ALL, "Sounds good andr", "", "u-ada");
    expect(longer?.rows.map((row) => row.name)).toEqual(["Andrew Park"]);
  });

  it("clears when the user types past a match or types an @ mention", () => {
    expect(bareMentionMatches(ALL, "Sounds good graceful", "", "u-ada")).toBeUndefined();
    expect(bareMentionMatches(ALL, "Sounds good charles ", "", "u-ada")).toBeUndefined();
    expect(bareMentionMatches(ALL, "Sounds good @charles", "", "u-ada")).toBeUndefined();
  });

  it("ranks non-self people above self on exact ties and caps at 3 matches", () => {
    const tied = [
      personCandidate({ userId: "u-self", name: "Alex One" }, true, WORKSPACE),
      personCandidate({ userId: "u-other", name: "Alex Two" }, false, WORKSPACE),
      personCandidate({ userId: "u-third", name: "Alex Three" }, false, WORKSPACE),
      personCandidate({ userId: "u-fourth", name: "Alex Four" }, false, WORKSPACE),
    ];

    const matched = bareMentionMatches(tied, "Hey alex", "", "u-self");
    expect(matched?.rows.map((row) => row.id)).toEqual(["u-fourth", "u-third", "u-other"]);
  });

  it("matches hyphenated names and scripts with combining marks", () => {
    const extra = [
      personCandidate({ userId: "u-anne", name: "Anne-Marie Smith" }, false, WORKSPACE),
      personCandidate({ userId: "u-priya", name: "प्रिया शर्मा" }, false, WORKSPACE),
    ];

    expect(bareMentionMatches(extra, "Ask anne", "", "u-ada")?.rows.map((r) => r.name)).toEqual([
      "Anne-Marie Smith",
    ]);
    expect(bareMentionMatches(extra, "Ask anne-mar", "", "u-ada")?.rows.map((r) => r.name)).toEqual(
      ["Anne-Marie Smith"],
    );
    expect(bareMentionMatches(extra, "Ask marie", "", "u-ada")?.rows.map((r) => r.name)).toEqual([
      "Anne-Marie Smith",
    ]);
    expect(bareMentionMatches(extra, "नमस्ते प्रिया", "", "u-ada")?.rows.map((r) => r.name)).toEqual([
      "प्रिया शर्मा",
    ]);
  });

  it("reads each candidate's name once, however many keys are typed", () => {
    const { name, ...rest } = personCandidate(
      { userId: "u-grace", name: "Grace Hopper" },
      false,
      WORKSPACE,
    );

    let reads = 0;

    const candidate = {
      ...rest,
      get name() {
        reads += 1;

        return name;
      },
    };

    for (const typed of ["Ask g", "Ask gr", "Ask gra", "Ask grac"]) {
      bareMentionMatches([candidate], typed, "", "u-ada");
    }

    expect(reads).toBe(1);
  });
});
