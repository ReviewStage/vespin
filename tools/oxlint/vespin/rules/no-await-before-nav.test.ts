import path from "node:path";

import { RuleTester } from "oxlint/plugins-dev";
import { describe, it } from "vitest";

import { REPOSITORY_ROOT } from "../shared/repository-path.ts";
import { noAwaitBeforeNavRule } from "./no-await-before-nav.ts";

const MOBILE_FILE = path.join(REPOSITORY_ROOT, "apps/mobile/src/screens/example.tsx");
const PANEL_FILE = path.join(REPOSITORY_ROOT, "packages/panel/src/tasks/example.tsx");
const UI_NATIVE_FILE = path.join(REPOSITORY_ROOT, "packages/ui-native/src/example.tsx");
const HOST_FILE = path.join(REPOSITORY_ROOT, "packages/host/src/example.tsx");

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester();

function screen(body: string, press = "onPress={open}"): string {
  return `function Example() {\n  const router = useRouter();\n  const navigate = useNavigate();\n  ${body}\n  return <Row ${press} />;\n}`;
}

const waits = [{ messageId: "waits" as const }];

tester.run("no-await-before-nav", noAwaitBeforeNavRule, {
  valid: [
    {
      name: "navigates, then waits",
      code: screen("const open = async () => { router.push(to); await markRead(id); };"),
      filename: MOBILE_FILE,
    },
    {
      name: "the answer names the place",
      code: screen(
        "const open = async () => { const { taskId } = await create(); router.push(taskRoute(taskId)); };",
      ),
      filename: MOBILE_FILE,
    },
    {
      name: "the answer names the place through a value",
      code: screen(
        "const open = async () => { const made = await create(); const to = taskRoute(made.id); router.push(to); };",
      ),
      filename: MOBILE_FILE,
    },
    {
      name: "the answer decides the move",
      code: screen(
        'const open = async () => { const answer = await revoke(id); if ("failure" in answer) return; router.navigate(LIST); };',
      ),
      filename: MOBILE_FILE,
    },
    {
      name: "the wait is itself the test",
      code: screen(
        "const open = async () => { if (!(await save())) return; router.replace(LIST); };",
      ),
      filename: MOBILE_FILE,
    },
    {
      name: "a chained answer names the place",
      code: screen(
        "const open = () => { void create().then((made) => router.push(made.route)); };",
      ),
      filename: MOBILE_FILE,
    },
    {
      name: "the wait is on a branch that leaves",
      code: screen(
        "const open = async () => { if (locked) { await unlock(); return; } router.push(to); };",
      ),
      filename: MOBILE_FILE,
    },
    {
      name: "the wait is on the other branch",
      code: screen(
        "const open = async () => { if (locked) { await unlock(); } else { router.push(to); } };",
      ),
      filename: MOBILE_FILE,
    },
    {
      name: "a sheet closes after its write",
      code: screen("const open = async () => { await save(); router.back(); };"),
      filename: MOBILE_FILE,
    },
    {
      name: "the move itself is awaited",
      code: screen("const open = async () => { await navigate({ to }); };"),
      filename: PANEL_FILE,
    },
    {
      name: "the answer is the move's own argument",
      code: screen("const open = async () => { router.push(await create()); };"),
      filename: MOBILE_FILE,
    },
    {
      name: "an array is pushed to",
      code: screen("const open = async () => { await save(); rows.push(row); };"),
      filename: MOBILE_FILE,
    },
    {
      name: "no press reaches it",
      code: screen(
        "const land = async () => { await ready(); router.push(to); };",
        "onPress={close}",
      ),
      filename: MOBILE_FILE,
    },
    {
      name: "outside the watched roots",
      code: screen("const open = async () => { await markRead(id); router.push(to); };"),
      filename: HOST_FILE,
    },
  ],
  invalid: [
    {
      name: "a write is awaited first",
      code: screen("const open = async () => { await markRead(id); router.push(to); };"),
      filename: MOBILE_FILE,
      errors: waits,
    },
    {
      name: "a read is awaited first, though its answer is handed on",
      code: screen(
        "const open = async () => { const task = await client.fetchQuery(taskQuery(id)); router.push({ pathname, params: { title: task.title } }); };",
      ),
      filename: MOBILE_FILE,
      errors: waits,
    },
    {
      name: "beside another component whose press has the same name",
      code: `${screen("const open = () => router.push(to);")}\n${screen("const open = async () => { await markRead(id); router.push(to); };")}`,
      filename: MOBILE_FILE,
      errors: waits,
    },
    {
      name: "the answer is only recorded",
      code: screen(
        "const open = async () => { const saved = await save(); track(saved); router.push(to); };",
      ),
      filename: MOBILE_FILE,
      errors: waits,
    },
    {
      name: "inline, in a ui-native press",
      code: screen(
        "",
        "onLongPress={async () => { const answer = await markRead(id); router.navigate(to); }}",
      ),
      filename: UI_NATIVE_FILE,
      errors: waits,
    },
    {
      name: "through useNavigate and a callback",
      code: screen(
        "const open = useCallback(async () => { await markRead(id); void navigate({ to }); }, []);",
        "onClick={open}",
      ),
      filename: PANEL_FILE,
      errors: waits,
    },
    {
      name: "through a panel opener and a menu item",
      code: screen(
        "const items = [{ label, onSelect: async () => { await markRead(id); tasks.openTask(id); } }];",
        "items={items}",
      ),
      filename: PANEL_FILE,
      errors: waits,
    },
    {
      name: "through a function that navigates",
      code: screen(
        "const go = () => router.push(to);\n  const open = async () => { try { await markRead(id); go(); } catch { fail(); } };",
      ),
      filename: MOBILE_FILE,
      errors: waits,
    },
    {
      name: "chained, with an answer nothing reads",
      code: screen("const open = () => { void markRead(id).then(() => router.push(to)); };"),
      filename: MOBILE_FILE,
      errors: waits,
    },
  ],
});
