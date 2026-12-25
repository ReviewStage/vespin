import { expect, test } from "vitest";
import { messageFormatted } from "./message-clipboard.js";

const TASK = "https://vespin.dev/stage/task/15313";

const WORDS = `# Release

**Ship** \`main\` with *care*,
then ~~wait~~ read [the notes](https://example.com/a?b=1&c=2) from [@Copy options](${TASK}).

1. Build
   - macOS
   - web
2. Test

- [x] Signed
- [ ] Sent

\`\`\`ts
if (a < b) {
  **run**();
}
\`\`\`

| Check | State |
| --- | --- |
| Lint | **green** |

> Quoted`;

const NO_FILES = new Map();

function insideOf(html: string): string {
  return html.replace(/^<div data-vespin-markdown="[^"]*">/u, "").replace(/<\/div>$/u, "");
}

test("a copy's rich text draws the message's formatting", () => {
  const { html } = messageFormatted(WORDS, NO_FILES);

  expect(insideOf(html)).toBe(
    [
      "<h1>Release</h1>",
      "<p><strong>Ship</strong> <code>main</code> with <em>care</em>,<br>",
      'then <s>wait</s> read <a href="https://example.com/a?b=1&amp;c=2">the notes</a> from ',
      `<a href="${TASK}" data-chip="mention">Copy options</a>.</p>`,
      "<ol><li>Build<ul><li>macOS</li><li>web</li></ul></li><li>Test</li></ol>",
      "<ul><li>☑ Signed</li><li>☐ Sent</li></ul>",
      "<pre><code>if (a &lt; b) {\n  **run**();\n}</code></pre>",
      "<table><thead><tr><th>Check</th><th>State</th></tr></thead>",
      "<tbody><tr><td>Lint</td><td><strong>green</strong></td></tr></tbody></table>",
      "<blockquote><p>Quoted</p></blockquote>",
    ].join(""),
  );
});

test("a copy's plain text reads as the message does, its code and its line breaks kept", () => {
  expect(messageFormatted(WORDS, NO_FILES).text).toBe(`Release

Ship main with care,
then wait read the notes from Copy options.

1. Build
   • macOS
   • web
2. Test

• ☑ Signed
• ☐ Sent

if (a < b) {
  **run**();
}

Check\tState
Lint\tgreen

Quoted`);
});

test("a formatted copy carries the files it holds, and names the ones it does not", () => {
  const { html, text } = messageFormatted(
    "See [Picture 1], [File: my_notes_v2.md] and [File: gone.txt]",
    new Map([
      ["Picture 1", { mediaType: "image/png", data: "AAAA" }],
      ["my_notes_v2.md", { mediaType: "text/markdown", data: "BBBB" }],
    ]),
  );

  expect(insideOf(html)).toBe(
    '<p>See <img data-chip="fileChip" alt="[Picture 1]" src="data:image/png;base64,AAAA">, ' +
      '<span data-chip="fileChip" data-file="data:text/markdown;base64,BBBB">[File: my_notes_v2.md]</span> ' +
      "and [File: gone.txt]</p>",
  );
  expect(text).toBe("See [Picture 1], [File: my_notes_v2.md] and [File: gone.txt]");
});

test("a formatted copy links a reference-style link to the address its definition names", () => {
  const { html } = messageFormatted(
    "Read [the guide][Docs]\n\n[docs]: https://example.com/a",
    NO_FILES,
  );

  expect(insideOf(html)).toBe('<p>Read <a href="https://example.com/a">the guide</a></p>');
});

test("a reference takes the first definition of its name, wherever that stands", () => {
  const { html } = messageFormatted(
    "[guide][docs]\n\n> [docs]: https://first.example\n\n[docs]: https://second.example",
    NO_FILES,
  );

  expect(html).toContain('<a href="https://first.example">guide</a>');
});

test("a formatted copy links a remote picture by its words rather than loading it", () => {
  const { html } = messageFormatted("![Chart](https://example.com/a.png)", NO_FILES);

  expect(insideOf(html)).toBe('<p><a href="https://example.com/a.png">Chart</a></p>');
});

test("a file marker inside a link's address stays part of the address", () => {
  const { html } = messageFormatted(
    "[go](<https://example.com/[Picture 1]>)",
    new Map([["Picture 1", { mediaType: "image/png", data: "AAAA" }]]),
  );

  expect(insideOf(html)).toBe('<p><a href="https://example.com/[Picture 1]">go</a></p>');
});

test("a formatted copy writes a message's own HTML as words and drops an unsafe address", () => {
  const { html } = messageFormatted(
    "<img src=x onerror=alert(1)> [go](javascript:alert(1))",
    NO_FILES,
  );

  expect(insideOf(html)).toBe("<p>&lt;img src=x onerror=alert(1)&gt; go</p>");
});

test.each(["https://example.com/report", "<https://example.com/report>"])(
  "a file name written as the label of a link to %s keeps its link",
  (address) => {
    const { html, text } = messageFormatted(`Read [File: report.md](${address})`, NO_FILES);

    expect(insideOf(html)).toBe(
      '<p>Read <a href="https://example.com/report">File: report.md</a></p>',
    );
    expect(text).toBe("Read File: report.md");
  },
);

test("a link that is no mention keeps the @ its label starts with", () => {
  const { html, text } = messageFormatted("Ask [@alice](https://example.com/alice)", NO_FILES);

  expect(insideOf(html)).toBe('<p>Ask <a href="https://example.com/alice">@alice</a></p>');
  expect(text).toBe("Ask @alice");
});
