import assert from "node:assert/strict";
import * as Sentry from "@sentry/core";
import { Predicate } from "effect";
import { expect, test } from "vitest";
import {
  eventWithoutAccessTokens,
  requestWithoutSecrets,
  SPANS_NAMING_ACCESS_TOKENS,
  spanWithoutAccessTokens,
  transactionWithoutAccessTokens,
  withoutAccessTokens,
  withoutForeignMinidump,
} from "./sentry-breadcrumbs.js";

const FIXTURE_SENTRY_DSN = "https://public@sentry.invalid/1";

const TOKEN = "eyJhbGciOiJIUzI1NiJ9.participant-token-never-reported";

test("a failed join's validate fetch, its token in the query, is dropped", () => {
  const breadcrumb = {
    category: "fetch",
    type: "http",
    level: "error" as const,
    data: {
      method: "GET",
      url: `https://ui-avatar.livekit.cloud/rtc/v1/validate?access_token=${TOKEN}&auto_subscribe=1`,
    },
  };

  assert.equal(withoutAccessTokens(breadcrumb), null);
});

test("a console line that prints the URL is dropped", () => {
  const breadcrumb = {
    category: "console",
    level: "warning" as const,
    message: `could not connect to wss://x.livekit.cloud/rtc?access_token=${TOKEN}`,
  };

  assert.equal(withoutAccessTokens(breadcrumb), null);
});

test("the desktop host's fetch of a presigned Blob URL it was redirected to is dropped", () => {
  const breadcrumb = {
    category: "fetch",
    type: "http",
    data: {
      method: "GET",
      url: "https://store.private.blob.vercel-storage.com/attachments/7f0c?vercel-blob-delegation=grant&vercel-blob-signature=never-reported",
      status_code: 200,
    },
  };

  assert.equal(withoutAccessTokens(breadcrumb), null);
});

test("a breadcrumb carrying no token is kept as it was", () => {
  const breadcrumb = {
    category: "fetch",
    type: "http",
    data: { method: "GET", url: "https://app.example.test/status", status_code: 200 },
  };

  assert.equal(withoutAccessTokens(breadcrumb), breadcrumb);
});

const REQUEST_SECRETS = {
  bearer: "fixture-bearer",
  cookie: "fixture-cookie",
  ticket: "fixture-ticket",
  code: "fixture-code",
  signature: "fixture-signature",
  credential: "fixture-credential",
  fragment: "fixture-fragment",
  password: "fixture-password",
  words: "fixture-words",
  body: "fixture-body",
} as const;

const REQUEST_QUERY = `token=${TOKEN}&ticket=${REQUEST_SECRETS.ticket}&code=${REQUEST_SECRETS.code}&q=${REQUEST_SECRETS.words}&X-Amz-Signature=${REQUEST_SECRETS.signature}&X-Amz-Credential=${REQUEST_SECRETS.credential}`;

test.each([
  { category: "fetch", type: "http" },
  { category: "xhr", type: "http" },
  { category: "http", type: "http" },
  { category: "fetch" },
  { category: "other", type: "http" },
])(
  "a request's breadcrumb ($category, $type) keeps its method, status, and bare address alone",
  (kind) => {
    const headers = {
      Authorization: `Bearer ${REQUEST_SECRETS.bearer}`,
      Cookie: REQUEST_SECRETS.cookie,
      "Set-Cookie": REQUEST_SECRETS.cookie,
    };

    const sent = requestWithoutSecrets({
      ...kind,
      timestamp: 1,
      level: "error" as const,
      message: `GET failed with Bearer ${REQUEST_SECRETS.bearer}`,
      data: {
        method: "GET",
        status_code: 401,
        url: `https://fixture-user:${REQUEST_SECRETS.password}@app.example.test/api/live/tasks?${REQUEST_QUERY}#${REQUEST_SECRETS.fragment}`,
        "http.query": REQUEST_QUERY,
        "http.fragment": REQUEST_SECRETS.fragment,
        headers,
        request_headers: headers,
        request: { headers, body: REQUEST_SECRETS.body },
        response: { headers, body: REQUEST_SECRETS.body },
        body: REQUEST_SECRETS.body,
      },
    });

    assert.deepEqual(sent, {
      ...kind,
      timestamp: 1,
      level: "error",
      message: undefined,
      data: { method: "GET", status_code: 401, url: "https://app.example.test/api/live/tasks" },
    });
    const text = JSON.stringify(sent);

    for (const secret of [TOKEN, ...Object.values(REQUEST_SECRETS)]) {
      assert.equal(text.includes(secret), false, secret);
    }
  },
);

test.each([
  ["a JWT", `/join/${TOKEN}`, "/join/[redacted]"],
  ["a long opaque key", `/files/${"0f".repeat(20)}/raw`, "/files/[redacted]/raw"],
  ["an encoded bearer", "/echo/Bearer%20fixture-bearer", "/echo/[redacted]"],
  ["an encoded query", "/echo/a%3Fticket%3Dfixture", "/echo/[redacted]"],
  ["a file's name in words", "/files/Fixture roadmap.pdf", "/files/[redacted]"],
  [
    "only an id",
    "/api/agents/060c3e22-bf68-4039-9475-8bed8a0d03f4/warm",
    "/api/agents/060c3e22-bf68-4039-9475-8bed8a0d03f4/warm",
  ],
])("a request whose path holds %s is sent as it may be read", (_what, path, sent) => {
  const breadcrumb = { category: "fetch", data: { url: `https://app.example.test${path}` } };

  assert.deepEqual(requestWithoutSecrets(breadcrumb), {
    category: "fetch",
    message: undefined,
    data: { url: `https://app.example.test${sent}` },
  });
});

test.each([
  "data:text/plain,fixture-body",
  "blob:https://app.example.test/fixture",
  "file:///fixture/Documents/draft.txt",
  "wss://app.example.test/live?ticket=fixture-ticket",
  "/api/live/tasks?ticket=fixture-ticket",
  undefined,
])("a request to %s, no http address, is dropped", (url) => {
  assert.equal(requestWithoutSecrets({ category: "fetch", type: "http", data: { url } }), null);
});

test("a breadcrumb of no request is kept as it was", () => {
  const breadcrumb: Sentry.Breadcrumb = {
    category: "app.lifecycle",
    type: "navigation",
    data: { state: "active" },
  };

  assert.equal(requestWithoutSecrets(breadcrumb), breadcrumb);
});

const PRESSED_ELEMENT = `ul.rows > button.w-[10px][type="button"][aria-label="Fix ["draft"] > Quarterly
roadmap"][title="Open"]`;

const PRESSED_ELEMENT_SENT = `ul.rows > button.w-[10px][type="button"]`;

test("a pressed element's breadcrumb names the element without the words it shows", () => {
  const breadcrumb = { category: "ui.click", message: PRESSED_ELEMENT };

  assert.deepEqual(withoutAccessTokens(breadcrumb), {
    category: "ui.click",
    message: PRESSED_ELEMENT_SENT,
  });
});

test("an error whose message carries a failed join's validate URL is dropped", () => {
  const event = {
    type: undefined,
    exception: {
      values: [
        {
          type: "ConnectionError",
          value: `could not establish signal connection: https://x.livekit.cloud/rtc/v1/validate?access_token=${TOKEN}`,
        },
      ],
    },
  };

  assert.equal(eventWithoutAccessTokens(event), null);
});

test("an event whose request or message names the token is dropped", () => {
  const url = `https://x.livekit.cloud/rtc/v1/validate?access_token=${TOKEN}`;
  assert.equal(eventWithoutAccessTokens({ type: undefined, request: { url } }), null);
  assert.equal(eventWithoutAccessTokens({ type: undefined, message: `join failed: ${url}` }), null);
});

test("an event carrying no token is sent as it was", () => {
  const event = {
    type: undefined,
    exception: { values: [{ type: "TypeError", value: "x is undefined" }] },
    request: { url: "app://renderer/index.html" },
  };

  assert.equal(eventWithoutAccessTokens(event), event);
});

type AttributeValue = string | number | boolean | readonly string[];

interface SentSpan {
  readonly name: string;
  readonly attributes: Readonly<Record<string, AttributeValue>>;
}

interface SpanContainer {
  readonly items?: readonly {
    readonly name: string;
    readonly attributes?: Readonly<Record<string, { readonly value: AttributeValue }>>;
  }[];
}

class FixtureClient extends Sentry.Client {
  constructor(options: Sentry.ClientOptions) {
    super(options);
  }
  eventFromException(): PromiseLike<Sentry.Event> {
    return Promise.resolve({});
  }
  eventFromMessage(): PromiseLike<Sentry.Event> {
    return Promise.resolve({});
  }
}

function spansOf(body: string): SentSpan[] {
  const [, ...lines] = body.split("\n").filter((line) => line.length > 0);
  const spans: SentSpan[] = [];

  for (let at = 0; at + 1 < lines.length; at += 2) {
    const header: { type?: string } = JSON.parse(lines[at] ?? "{}");

    if (header.type !== "span") continue;
    const container: SpanContainer = JSON.parse(lines[at + 1] ?? "{}");

    for (const item of container.items ?? []) {
      const attributes = Object.entries(item.attributes ?? {}).map(([name, { value }]) => [
        name,
        value,
      ]);

      spans.push({ name: item.name, attributes: Object.fromEntries(attributes) });
    }
  }

  return spans;
}

async function sentBodies(
  options: Pick<
    Sentry.ClientOptions,
    "beforeSend" | "beforeSendSpan" | "ignoreSpans" | "tracesSampleRate"
  > & { readonly integrations: Sentry.ClientOptions["integrations"] },
  run: () => void,
): Promise<string[]> {
  const bodies: string[] = [];

  const client = new FixtureClient({
    ...options,
    dsn: FIXTURE_SENTRY_DSN,
    stackParser: Sentry.createStackParser(),
    transport: (transportOptions: Sentry.BaseTransportOptions) =>
      Sentry.createTransport(transportOptions, (request) => {
        const body = Predicate.isString(request.body)
          ? request.body
          : new TextDecoder().decode(request.body);

        bodies.push(body);

        return Promise.resolve({});
      }),
  });

  Sentry.setCurrentClient(client);
  client.init();
  run();
  await client.close(1_000);

  return bodies;
}

async function sentSpans(traced: () => void): Promise<SentSpan[]> {
  const bodies = await sentBodies(
    {
      integrations: [Sentry.spanStreamingIntegration({ flushOnSegmentEnd: false })],
      tracesSampleRate: 1,
      ignoreSpans: SPANS_NAMING_ACCESS_TOKENS,
      beforeSendSpan: Sentry.withStreamedSpan(spanWithoutAccessTokens),
    },
    traced,
  );

  return bodies.flatMap(spansOf);
}

function sentText(spans: readonly SentSpan[]): string {
  return JSON.stringify(spans);
}

test("a request span whose address names the avatar's token as it starts is never sent", async () => {
  const url = `https://x.livekit.cloud/rtc/v1/validate?access_token=${TOKEN}&auto_subscribe=1`;

  const spans = await sentSpans(() => {
    Sentry.startSpan({ name: "/panel.html", op: "pageload" }, () => {
      Sentry.startSpan(
        { name: "GET x.livekit.cloud", op: "http.client", attributes: { "url.full": url } },
        () => {},
      );
    });
  });

  assert.deepEqual(
    spans.map((span) => span.name),
    ["/panel.html"],
  );
});

test("a span whose name names the token as it starts is never sent", async () => {
  const spans = await sentSpans(() => {
    Sentry.startSpan({ name: "/panel.html", op: "pageload" }, () => {
      Sentry.startSpan({ name: `GET /rtc?access_token=${TOKEN}`, op: "http.client" }, () => {});
    });
  });

  assert.deepEqual(
    spans.map((span) => span.name),
    ["/panel.html"],
  );
});

test("a token in a span's fragment, path, or query is scrubbed from what is sent", async () => {
  const pathToken = "0f".repeat(20);

  const spans = await sentSpans(() => {
    Sentry.startSpan({ name: "/app", op: "pageload" }, (page) => {
      page.setAttribute("url.full", `https://app.example.test/app#access_token=${TOKEN}`);
      page.setAttribute("url.fragment", `access_token=${TOKEN}`);
      Sentry.startSpan(
        {
          name: "GET api.example.test",
          op: "http.client",
          attributes: {
            "url.full": `https://api.example.test/files/${pathToken}/raw?code=fixture-code&state=fixture-state&sig=fixture-sig`,
            "url.query": "code=fixture-code&state=fixture-state&sig=fixture-sig",
          },
        },
        () => {},
      );
    });
  });

  const text = sentText(spans);

  for (const secret of [TOKEN, pathToken, "fixture-code", "fixture-state", "fixture-sig"]) {
    assert.equal(text.includes(secret), false, secret);
  }

  const attributes = Object.fromEntries(spans.map((span) => [span.name, span.attributes]));
  assert.deepEqual(
    [attributes["/app"]?.["url.full"], attributes["/app"]?.["url.fragment"]],
    ["https://app.example.test/app#[redacted]", "[redacted]"],
  );
  assert.deepEqual(
    [
      attributes["GET api.example.test"]?.["url.full"],
      attributes["GET api.example.test"]?.["url.query"],
    ],
    [
      "https://api.example.test/files/[redacted]/raw?code=[redacted]&state=[redacted]&sig=[redacted]",
      "code=[redacted]&state=[redacted]&sig=[redacted]",
    ],
  );
});

test("an address in a span's name is scrubbed, and other words of the name are kept", async () => {
  const spans = await sentSpans(() => {
    Sentry.startSpan(
      { name: "GET https://app.example.test/oauth/callback?code=fixture-code&sig=fixture-sig" },
      () => {},
    );
    Sentry.startSpan(
      { name: "proxy url=https://fixture-user:fixture-pass@app.example.test/x" },
      () => {},
    );
    Sentry.startSpan(
      { name: "relay =://x&next=https://fixture-user:fixture-pass@app.example.test/y" },
      () => {},
    );
    Sentry.startSpan(
      {
        name: "relay a=https://x.example.test&b=https://fixture-user:fixture-pass@app.example.test/z",
      },
      () => {},
    );
    Sentry.startSpan({ name: "ui.click button#send" }, () => {});
  });

  assert.deepEqual(spans.map((span) => span.name).sort(), [
    "GET https://app.example.test/oauth/callback?code=[redacted]&sig=[redacted]",
    "proxy url=https://[redacted]@app.example.test/x",
    "relay =://x&next=https://[redacted]@app.example.test/y",
    "relay a=https://x.example.test&b=https://[redacted]@app.example.test/z",
    "ui.click button#send",
  ]);
});

test("the page's referrer, an array, is scrubbed, and so is a token in any array", async () => {
  const spans = await sentSpans(() => {
    Sentry.startSpan({ name: "/app", op: "pageload" }, (page) => {
      page.setAttribute("http.request.header.referer", [
        `https://app.example.test/cb?access_token=${TOKEN}&code=fixture-code&state=fixture-state`,
      ]);
      page.setAttribute("avatar.attempts", [
        "first",
        `wss://x.livekit.cloud/rtc?access_token=${TOKEN}`,
      ]);
    });
  });

  const text = sentText(spans);

  for (const secret of [TOKEN, "fixture-code", "fixture-state"]) {
    assert.equal(text.includes(secret), false, secret);
  }

  assert.deepEqual(
    [spans[0]?.attributes["http.request.header.referer"], spans[0]?.attributes["avatar.attempts"]],
    [
      ["https://app.example.test/cb?access_token=[redacted]&code=[redacted]&state=[redacted]"],
      ["first", "[redacted]"],
    ],
  );
});

test("a token named after a span starts, in its name or any attribute, is replaced", async () => {
  const spans = await sentSpans(() => {
    Sentry.startSpan({ name: "/panel.html", op: "pageload" }, () => {
      Sentry.startSpan({ name: "avatar.join", op: "function" }, (join) => {
        join.updateName(`join wss://x.livekit.cloud/rtc?access_token=${TOKEN}`);
        join.setAttribute("avatar.failure", `could not connect: /rtc?access_token=${TOKEN}`);
      });
    });
  });

  assert.equal(sentText(spans).includes(TOKEN), false);
  assert.deepEqual(
    spans.map((span) => [span.name, span.attributes["avatar.failure"]]),
    [
      ["[redacted]", "[redacted]"],
      ["/panel.html", undefined],
    ],
  );
});

test("an element a span names is sent without the words it shows", async () => {
  const spans = await sentSpans(() => {
    Sentry.startSpan(
      {
        name: "Interaction to next paint",
        attributes: { "browser.web_vital.inp.target": PRESSED_ELEMENT },
      },
      () => {},
    );
  });

  assert.deepEqual(
    spans.map((span) => span.attributes["browser.web_vital.inp.target"]),
    [PRESSED_ELEMENT_SENT],
  );
});

test("a span carrying no address and no token is sent as it was", async () => {
  const spans = await sentSpans(() => {
    Sentry.startSpan(
      { name: "plan.render", op: "ui.render", attributes: { "plan.sections": 4 } },
      () => {},
    );
  });

  assert.deepEqual(
    spans.map((span) => [span.name, span.attributes["plan.sections"]]),
    [["plan.render", 4]],
  );
});

const MINIDUMP_ATTACHMENT: Sentry.Attachment = {
  attachmentType: "event.minidump",
  filename: "foreign-child.dmp",
  data: new Uint8Array([0x4d, 0x44, 0x4d, 0x50]),
};

test("a minidump from an unknown non-Electron child process is dropped before sending", async () => {
  const envelopes = await sentBodies(
    {
      integrations: [],
      beforeSend: (event, hint) => withoutForeignMinidump(eventWithoutAccessTokens(event), hint),
    },
    () => {
      Sentry.captureEvent(
        {
          level: "fatal",
          platform: "native",
          tags: { "event.environment": "native", "event.process": "unknown" },
        },
        { attachments: [MINIDUMP_ATTACHMENT] },
      );
    },
  );

  expect(envelopes).toHaveLength(0);
});

test("a minidump with an empty electron context and no process_type or details is also dropped", () => {
  const dropped = withoutForeignMinidump(
    {
      tags: { "event.environment": "native", "event.process": "unknown" },
      contexts: { electron: {} },
    },
    { attachments: [MINIDUMP_ATTACHMENT] },
  );

  expect(dropped).toBeNull();
});

test("minidumps from Electron processes and renderer-gone events are kept", async () => {
  const envelopes = await sentBodies(
    {
      integrations: [],
      beforeSend: (event, hint) => withoutForeignMinidump(eventWithoutAccessTokens(event), hint),
    },
    () => {
      Sentry.captureEvent(
        {
          level: "fatal",
          platform: "native",
          tags: { "event.environment": "native", "event.process": "browser" },
          contexts: { electron: { "crashpad.process_type": "browser" } },
        },
        { attachments: [MINIDUMP_ATTACHMENT] },
      );
      Sentry.captureEvent(
        {
          level: "fatal",
          platform: "native",
          tags: { "event.environment": "native", "event.process": "unknown" },
          contexts: { electron: { details: { reason: "crashed" } } },
        },
        { attachments: [MINIDUMP_ATTACHMENT] },
      );
      Sentry.captureEvent({
        level: "error",
        message: "ordinary main error",
        tags: { "event.process": "unknown" },
      });
    },
  );

  expect(envelopes).toHaveLength(3);
});

test("a traced request in a transaction keeps its address without the words of its query", () => {
  const address = "https://app.example.test/api/live/task-search";
  const query = `q=fixture-words&access_token=${TOKEN}`;

  const sent = transactionWithoutAccessTokens({
    contexts: { trace: { trace_id: "trace", data: { "url.full": `${address}?${query}` } } },
    spans: [
      {
        span_id: "span",
        description: `GET ${address}?q=fixture-words`,
        data: { url: `${address}?${query}`, "http.query": `?${query}`, "http.method": "GET" },
      },
    ],
  });

  const scrubbed = `${address}?q=[redacted]&access_token=[redacted]`;

  assert.deepEqual(sent, {
    contexts: { trace: { trace_id: "trace", data: { "url.full": scrubbed } } },
    spans: [
      {
        span_id: "span",
        description: `GET ${address}?q=[redacted]`,
        data: {
          url: scrubbed,
          "http.query": "?q=[redacted]&access_token=[redacted]",
          "http.method": "GET",
        },
      },
    ],
  });
});
