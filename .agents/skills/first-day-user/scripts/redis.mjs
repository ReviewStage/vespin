// Upstash REST protocol on loopback over valkey-wasm; run-only.
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { dirname, join } from "node:path";
import { readFileSync } from "node:fs";
const [, , pkg, port] = process.argv;
const req = createRequire(pkg);
const dir = dirname(pkg);
const load = async (n) => import(pathToFileURL(req.resolve(n)).href);
const vdir = join(dir, "node_modules/valkey-wasm");
const pick = (e) => typeof e === "string" ? e : pick(e["."] ?? e.import ?? e.node ?? e.default);
const { ValkeyServer } = await import(pathToFileURL(join(vdir, pick(JSON.parse(readFileSync(join(vdir, "package.json"))).exports))).href);
const r = await load("@redis/client"); const { createClient, ErrorReply } = r.createClient ? r : r.default;
const server = await new ValkeyServer({ host: "127.0.0.1", port: 0 }).start();
const client = createClient({ url: `redis://127.0.0.1:${server.port}`, RESP: 2 });
client.on("error", (e) => console.error("client", e.message));
await client.connect();
const enc = (v, b) => Array.isArray(v) ? v.map((x) => enc(x, b)) : typeof v === "string" && b && v !== "OK" ? Buffer.from(v).toString("base64") : v;
const send = (c) => client.sendCommand(c.map((p) => (typeof p === "object" && p !== null ? JSON.stringify(p) : String(p)).replace(/^#!lua flags=allow-key-locking\n/, "")));
const answer = async (p, b) => { try { const v = await p; return v instanceof ErrorReply ? { error: v.message } : { result: enc(v, b) }; } catch (e) { return { error: e.message }; } };
createServer(async (q, s) => {
  let body = ""; for await (const c of q) body += c;
  const reply = (code, v) => { s.writeHead(code, { "content-type": "application/json" }); s.end(JSON.stringify(v)); };
  if (q.headers.authorization !== `Bearer ${process.env.UPSTASH_REDIS_REST_TOKEN}`) return reply(401, { error: "Unauthorized" });
  const b = q.headers["upstash-encoding"] === "base64";
  try {
    const cmd = JSON.parse(body);
    if (q.url.endsWith("/pipeline")) return reply(200, await Promise.all(cmd.map((c) => answer(send(c), b))));
    if (q.url.endsWith("/multi-exec")) { const all = await Promise.all([["MULTI"], ...cmd, ["EXEC"]].map(send)); return reply(200, all.at(-1).map((v) => v instanceof ErrorReply ? { error: v.message } : { result: enc(v, b) })); }
    const a = await answer(send(cmd), b); if (a.error) console.error(a.error); reply(a.error ? 400 : 200, a);
  } catch (e) { console.error(e); reply(400, { error: e.message }); }
}).listen(Number(port), "127.0.0.1", () => console.log("redis up"));
