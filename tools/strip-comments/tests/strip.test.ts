import { describe, expect, it } from "vitest";
import { languageOf, strippedSource } from "../src/languages.ts";

const stripped = async (path: string, source: string): Promise<string> => {
  const language = languageOf(path, source);

  if (language === undefined) throw new Error(`no language reads ${path}`);

  return (await strippedSource(path, language, source)).text;
};

describe("strippedSource", () => {
  it("leaves comment markers inside strings, templates, regular expressions, and JSX text", async () => {
    const source = [
      'const url = "https://example.com/a"; // gone',
      "const glob = `/* kept */ http://example.com`;",
      "const slashes = /\\/\\//g;",
      "const view = <p>// words</p>;",
      "",
    ].join("\n");

    expect(await stripped("a.tsx", source)).toBe(
      [
        'const url = "https://example.com/a";',
        "const glob = `/* kept */ http://example.com`;",
        "const slashes = /\\/\\//g;",
        "const view = <p>// words</p>;",
        "",
      ].join("\n"),
    );
  });

  it("takes a trailing comment with the whitespace before it, and an inline one without joining words", async () => {
    expect(
      await stripped(
        "a.ts",
        "call(first, /* why */ second);   // because\nconst kind = typeof/**/value;\n",
      ),
    ).toBe("call(first, second);\nconst kind = typeof value;\n");
  });

  it("takes whole-line comments with their lines, leaving at most one blank line and none at the top of a file or block", async () => {
    const source = [
      "/** header */",
      "",
      "const a = 1;",
      "",
      "// between",
      "",
      "function f() {",
      "  // opening",
      "",
      "  return a;",
      "}",
      "",
    ].join("\n");

    expect(await stripped("a.ts", source)).toBe(
      ["const a = 1;", "", "function f() {", "  return a;", "}", ""].join("\n"),
    );
  });

  it("removes a JSX child that held only comments", async () => {
    expect(
      await stripped(
        "a.tsx",
        "const view = (\n  <div>\n    {/* note */}\n    <p />\n  </div>\n);\n",
      ),
    ).toBe("const view = (\n  <div>\n    <p />\n  </div>\n);\n");
  });

  it.each([
    [
      "a.ts",
      "function f() {\n  return /* note\n  */ 42;\n}\n",
      "function f() {\n  return\n 42;\n}\n",
    ],
    ["a.sh", "echo first \\\n# note\necho second\n", "echo first \\\n\necho second\n"],
  ])("keeps the line break that ends a statement in %s", async (path, source, expected) => {
    expect(await stripped(path, source)).toBe(expected);
  });

  it("adds no line break where a multi-line CSS comment stood inside a selector", async () => {
    expect(await stripped("a.css", "button/* note\n*/.active { color: red; }\n")).toBe(
      "button.active { color: red; }\n",
    );
  });

  it.each([
    ["<p>Hello {/* note */}<b>world</b></p>;\n", "<p>Hello <b>world</b></p>;\n"],
    ["<p>\n  Hello\n  {/* note */}\n  world\n</p>;\n", "<p>\n  Hello\n  {}\n  world\n</p>;\n"],
  ])("keeps the spaces JSX renders around a comment in %j", async (source, expected) => {
    expect(await stripped("a.tsx", source)).toBe(expected);
  });

  it("keeps the comments a tool reads, a SAFETY note's whole run, and a knip tag alone", async () => {
    const source = [
      "// @ts-expect-error the fixture is partial",
      "const a: number = 'a';",
      "// biome-ignore lint/style: the order is the spec's",
      "const b = /* @__PURE__ */ make();",
      "// SAFETY: the reader checked the shape above,",
      "// so the cast names what it holds.",
      "const c = b as Shape;",
      "/**",
      " * The shared helper.",
      " * @public",
      " */",
      "export const d = 1;",
      "",
    ].join("\n");

    expect(await stripped("a.ts", source)).toBe(
      [
        "// @ts-expect-error the fixture is partial",
        "const a: number = 'a';",
        "// biome-ignore lint/style: the order is the spec's",
        "const b = /* @__PURE__ */ make();",
        "// SAFETY: the reader checked the shape above,",
        "// so the cast names what it holds.",
        "const c = b as Shape;",
        "/** @public */",
        "export const d = 1;",
        "",
      ].join("\n"),
    );
  });

  it.each([
    [
      "a.mjs",
      "/** Reads it. @param {unknown} value */\nexport const read = (value) => /** @type {string} */ (value); // gone\n",
      "/** Reads it. @param {unknown} value */\nexport const read = (value) => /** @type {string} */ (value);\n",
    ],
    [
      "a.ts",
      "/** Reads it. @param value the input */\nexport const read = (value: unknown) => value;\n",
      "export const read = (value: unknown) => value;\n",
    ],
  ])(
    "keeps JSDoc types only where they type a JavaScript file (%s)",
    async (path, source, expected) => {
      expect(await stripped(path, source)).toBe(expected);
    },
  );

  it("reads each Swift file afresh, whatever the file before it left in the parser", async () => {
    const source = "// gone\nimport A\n\n#if !EXTENSION\n  import B\n#endif\n";

    await stripped("first.swift", source);
    expect(await stripped("second.swift", source)).toBe(
      "import A\n\n#if !EXTENSION\n  import B\n#endif\n",
    );
  });

  it.each([
    [
      "a.css",
      'a { content: "/* kept */"; /* gone */ color: red; }\n',
      'a { content: "/* kept */"; color: red; }\n',
    ],
    [
      "tsconfig.json",
      '{\n  // gone\n  "a": "http://x" /* gone */\n}\n',
      '{\n  "a": "http://x"\n}\n',
    ],
    ["a.yaml", "# gone\na: '# kept' # gone\nb: |\n  # kept\n", "a: '# kept'\nb: |\n  # kept\n"],
    ["a.sh", '#!/bin/bash\n# gone\necho "# kept" $# # gone\n', '#!/bin/bash\necho "# kept" $#\n'],
    ["a.swift", '// gone\nlet a = "// kept" /* gone */\n', 'let a = "// kept"\n'],
    ["a.podspec", "# gone\ns.name = '# kept' # gone\n", "s.name = '# kept'\n"],
    ["a.py", '# gone\na = "# kept"  # gone\n', 'a = "# kept"\n'],
    [
      "a.html",
      "<!-- gone -->\n<p>&lt;!-- kept --&gt;</p>\n<script>\n  // gone\n  run();\n</script>\n",
      "<p>&lt;!-- kept --&gt;</p>\n<script>\n  run();\n</script>\n",
    ],
  ])("reads %s with its own language's parser", async (path, source, expected) => {
    expect(await stripped(path, source)).toBe(expected);
  });
});
