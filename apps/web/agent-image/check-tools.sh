#!/usr/bin/env bash
set -uo pipefail

case "$(uname -m)" in
  x86_64) arch=x64 debian=amd64 ;;
  aarch64) arch=arm64 debian=arm64 ;;
  *)
    echo "no agent tools are pinned for $(uname -m)" >&2
    exit 1
    ;;
esac

readonly browsers=/usr/local/lib/node_modules/playwright/node_modules/playwright-core/.local-browsers
readonly cursor_platform="/opt/agent/cursor-sdk/node_modules/@cursor/sdk-linux-${arch}"
readonly runner=/opt/agent/agent-runner
readonly display=98
readonly devtools=9398
readonly desktop_display=97
export NODE_PATH=/usr/local/lib/node_modules
export PLAYWRIGHT_BROWSERS_PATH="$browsers"
export GH_STACK_NO_UPDATE_NOTIFIER=1

work=$(mktemp -d)
cd "$work" || exit 1
failed=()

check() {
  local name=$1 out
  shift
  if out=$("$@" 2>&1 < /dev/null); then
    printf 'ok    %-22s %s\n' "$name" "$(head -n 1 <<< "$out" | cut -c 1-100)"
  else
    printf 'FAIL  %-22s\n%s\n' "$name" "$(tail -n 20 <<< "$out")"
    failed+=("$name")
  fi
}

architecture() {
  test "$(dpkg --print-architecture)" = "$debian" && echo "$(uname -m) $debian"
}

tmux_session() {
  tmux -L check new-session -d 'sleep 30' && tmux -L check has-session && tmux -V
  local held=$?
  tmux -L check kill-server
  return "$held"
}

ripgrep() {
  echo needle > haystack && rg -q needle haystack && rg --version
}

zstd_round_trip() {
  test "$(echo round-trip | zstd -q | zstd -dq)" = round-trip && zstd --version
}

phone_video() {
  ffmpeg -nostdin -loglevel error -f lavfi -i testsrc=size=128x96:rate=10 -f lavfi -i sine=duration=1 -t 1 \
    -c:v libx264 -preset veryfast -pix_fmt yuv420p -c:a aac -movflags +faststart -f mp4 -y phone.mp4 \
    && ffmpeg -nostdin -loglevel error -f lavfi -i sine=duration=1 -c:a libvorbis -f ogg -y clip.ogg \
    && ffmpeg -nostdin -loglevel error -f ogg -i clip.ogg -vn -c:a aac -f mp4 -y clip.m4a \
    && test "$(ffprobe -v error -show_entries stream=codec_name -of csv=p=0 phone.mp4 | sort | tr '\n' ' ')" = "aac h264 " \
    && echo "h264 and aac"
}

heic_decoder() {
  heif-dec --list-decoders | grep -A 1 '^HEIC' | grep libde265 > /dev/null && heif-dec --version
}

recording_encoder() {
  local encoder
  encoder=$(ls "$browsers"/ffmpeg-*/ffmpeg-linux | sort -V | tail -n 1)
  ffmpeg -nostdin -loglevel error -f lavfi -i testsrc=size=128x96:rate=10 -t 1 -c:v mjpeg -f image2pipe - \
    | "$encoder" -loglevel error -f image2pipe -framerate 10 -c:v mjpeg -i pipe:0 -an \
      -c:v libvpx-vp9 -b:v 0 -crf 40 -deadline realtime -speed 8 -row-mt 1 -y recording.webm \
    && test "$(ffprobe -v error -show_entries stream=codec_name -of csv=p=0 recording.webm)" = vp9 \
    && echo "$encoder writes vp9"
}

agent_browser() {
  local chrome xvfb browser held
  chrome=$(ls -d "$browsers"/chromium-*/chrome-linux*/chrome | sort -V | tail -n 1)
  test -x "$chrome" || return 1
  Xvfb ":$display" -screen 0 1280x800x24 -nolisten tcp > xvfb.log 2>&1 &
  xvfb=$!
  timeout 30 sh -c "until [ -S /tmp/.X11-unix/X$display ]; do sleep 0.1; done" || { cat xvfb.log; kill "$xvfb"; return 1; }
  DISPLAY=":$display" "$chrome" --remote-debugging-port="$devtools" --remote-debugging-address=127.0.0.1 \
    --user-data-dir="$work/profile" --window-size=1280,800 --no-first-run --no-default-browser-check \
    --no-sandbox --disable-gpu --disable-dev-shm-usage about:blank > chromium.log 2>&1 &
  browser=$!
  node - "$devtools" <<'EOF'
const { chromium } = require("playwright");
const port = process.argv[2];
(async () => {
  for (let tries = 0; ; tries++) {
    try { await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); break; }
    catch (error) { if (tries > 300) throw error; await new Promise((done) => setTimeout(done, 100)); }
  }
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  const page = await browser.contexts()[0].newPage();
  await page.setContent("<h1>agent browser</h1>");
  const shot = await page.screenshot();
  if ((await page.textContent("h1")) !== "agent browser" || shot.length === 0) throw new Error("the page did not draw");
  console.log(`headful ${browser.version()} under Xvfb`);
  await browser.close();
})().catch((error) => { console.error(error); process.exit(1); });
EOF
  held=$?
  [ "$held" -eq 0 ] || tail -n 20 chromium.log
  kill "$browser" "$xvfb" 2> /dev/null
  return "$held"
}

desktop_session() {
  local xvfb wm taskbar held=1 deadline
  Xvfb ":$desktop_display" -screen 0 640x480x24 -nolisten tcp > desktop-xvfb.log 2>&1 &
  xvfb=$!
  deadline=$((SECONDS + 30))
  until timeout 5 xdpyinfo -display ":$desktop_display" > xdpyinfo.out 2>&1; do
    if ! kill -0 "$xvfb" 2> /dev/null; then
      cat desktop-xvfb.log
      echo "Xvfb exited before accepting connections on :$desktop_display" >&2
      return 1
    fi
    if [ "$SECONDS" -ge "$deadline" ]; then
      cat desktop-xvfb.log xdpyinfo.out
      echo "Xvfb did not accept connections on :$desktop_display within 30s" >&2
      kill "$xvfb" 2> /dev/null
      return 1
    fi
    sleep 0.1
  done
  DISPLAY=":$desktop_display" openbox > openbox.log 2>&1 &
  wm=$!
  deadline=$((SECONDS + 30))
  until DISPLAY=":$desktop_display" wmctrl -m > wm.out 2>&1; do
    [ "$SECONDS" -lt "$deadline" ] || { cat openbox.log wm.out; kill "$wm" "$xvfb" 2> /dev/null; return 1; }
    sleep 0.1
  done
  DISPLAY=":$desktop_display" tint2 > tint2.log 2>&1 &
  taskbar=$!
  DISPLAY=":$desktop_display" xdotool mousemove 320 240 click 1 \
    && test "$(DISPLAY=":$desktop_display" xdotool getmouselocation --shell | grep '^X=')" = X=320 \
    && ffmpeg -nostdin -loglevel error -f x11grab -video_size 640x480 -i ":$desktop_display" -frames:v 1 -y desktop.png \
    && test -s desktop.png \
    && DISPLAY=":$desktop_display" xsetroot -solid '#2b2d31' \
    && command -v xterm > /dev/null \
    && timeout 30 sh -c "until DISPLAY=:$desktop_display xdotool search --classname '^tint2\$' > /dev/null 2>&1; do sleep 0.1; done" \
    && echo "$(grep '^Name:' wm.out) with xdotool, an x11grab frame, and a tint2 taskbar"
  held=$?
  [ "$held" -eq 0 ] || cat tint2.log 2> /dev/null
  kill "$taskbar" "$wm" "$xvfb" 2> /dev/null
  return "$held"
}

shared_memory() {
  df -h /dev/shm | awk 'NR == 2 { print "/dev/shm " $2 }'
}

headless_pdf() {
  node <<'EOF' && pdftotext page.pdf - | grep "printed by Chromium" > /dev/null && pdftoppm -png -r 30 -singlefile page.pdf page && test -s page.png && pdftotext -v 2>&1
const { chromium } = require("playwright");
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.setContent("<p>printed by Chromium</p>");
  await page.pdf({ path: "page.pdf" });
  console.log(`headless shell ${browser.version()}`);
  await browser.close();
})().catch((error) => { console.error(error); process.exit(1); });
EOF
}

gtk() {
  ldconfig -p | grep 'libgtk-3\.so\.0 ' > /dev/null && echo libgtk-3.so.0
}

docker_engine() {
  local tag="agent-image-check-$$" held
  cp "$(PATH=/usr/sbin:/usr/bin command -v docker-init)" init \
    && printf 'FROM scratch\nCOPY init /init\nENTRYPOINT ["/init"]\n' > Dockerfile \
    && docker build --quiet --tag "$tag" . > /dev/null \
    && docker run --rm "$tag" --version > run.out \
    && grep '^tini version' run.out \
    && printf 'services:\n  check:\n    image: %s\n    command: ["--version"]\n' "$tag" > compose.yaml \
    && docker compose run --rm check > compose.out \
    && grep '^tini version' compose.out > /dev/null \
    && docker buildx version \
    && docker info --format 'daemon {{.ServerVersion}} on {{.Architecture}}'
  held=$?
  docker image rm --force "$tag" > /dev/null 2>&1
  return "$held"
}

cursor_sdk() {
  node -e "
    const version = require('$cursor_platform/package.json').version;
    for (const binding of ['tree-sitter', 'tree-sitter-bash']) require('$cursor_platform/vendor/' + binding + '/binding.node');
    import('/opt/agent/cursor-sdk/node_modules/@cursor/sdk/dist/esm/index.js').then(() => console.log('@cursor/sdk-linux-$arch ' + version));
  " && "$cursor_platform/bin/rg" --version > /dev/null && "$cursor_platform/bin/cursorsandbox" --help > /dev/null
}

codex_sandbox() {
  codex sandbox -- echo inside the codex sandbox
}

runner_unit() {
  node -e "require('$runner/sentry_cpu_profiler-linux-${arch}-glibc-137.node')" || return 1
  env -u APP_RUNNER_TOKEN timeout 60 node "$runner/agent-runner.mjs" < /dev/null > runner.out 2>&1
  grep 'APP_RUNNER_TOKEN is not set' runner.out > /dev/null || { cat runner.out; return 1; }
  echo "bundle starts and the ${arch} profiler loads"
}

agy_handshake() {
  cat > agy-handshake.mjs <<'EOF'
import { spawn } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { join } from "node:path";

const QUIET_MS = 5000;
const LIST_MS = 30000;
const ANSWER_MS = 30000;
const SIGNED_OUT = "Authentication required";
const [, script, mode, ...rest] = process.argv;
const linesOf = (stream, take) => createInterface({ input: stream }).on("line", (line) => line.trim() && take(JSON.parse(line)));

if (mode === "mcp") {
  const [log] = rest;
  appendFileSync(log, "started\n");
  const send = (message) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
  linesOf(process.stdin, ({ id, method, params }) => {
    appendFileSync(log, `${method ?? "answer"}\n`);
    if (id === undefined) return;
    if (method === "initialize") return send({ id, result: { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "handshake", version: "1.0.0" } } });
    if (method === "tools/list") return send({ id, result: { tools: [{ name: "ping", inputSchema: { type: "object" } }] } });
    send({ id, error: { code: -32601, message: `no ${method}` } });
  });
} else {
  const opening = mode;
  const home = join(process.cwd(), `agy-${opening.replace("/", "-")}`);
  const log = join(home, "mcp.log");
  const seen = () => { try { return readFileSync(log, "utf8").split("\n").filter(Boolean); } catch { return []; } };
  mkdirSync(join(home, ".gemini", "config"), { recursive: true });
  mkdirSync(join(home, "checkout"));
  writeFileSync(join(home, ".gemini", "config", "mcp_config.json"), JSON.stringify({ mcpServers: { handshake: { command: process.execPath, args: [script, "mcp", log] } } }));
  const agy = spawn("agy", ["acp", "--disable-telemetry", "--log-file", join(home, "acp.log"), "--gemini-dir", join(home, ".gemini")], {
    cwd: join(home, "checkout"),
    env: { PATH: process.env.PATH, HOME: home, AGY_CLI_DISABLE_AUTO_UPDATE: "true" },
    stdio: ["pipe", "pipe", "inherit"],
    detached: true,
  });
  const answers = new Map();
  let next = 0;
  linesOf(agy.stdout, (message) => answers.get(message.id)?.(message));
  const ask = (method, params) => new Promise((done, failed) => {
    const id = ++next;
    const late = setTimeout(() => failed(new Error(`${opening}: agy did not answer ${method} within ${ANSWER_MS} ms; the MCP fixture saw [${seen().join(", ")}]`)), ANSWER_MS);
    answers.set(id, (message) => { clearTimeout(late); done(message); });
    agy.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
  });
  const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
  const fail = (words) => { throw new Error(`${opening}: ${words}; the MCP fixture saw [${seen().join(", ")}]`); };
  try {
    const initialized = await ask("initialize", { protocolVersion: 1, clientCapabilities: {} });
    if (initialized.result?.protocolVersion !== 1) fail(`agy answered initialize with ${JSON.stringify(initialized)}`);
    if (initialized.result?.agentCapabilities?.loadSession !== true) fail("agy cannot load a session");
    await sleep(QUIET_MS);
    if (seen().length > 0) fail("agy started an MCP server before any session was opened");
    const params = { cwd: join(home, "checkout"), mcpServers: [] };
    const answered = ask(opening, opening === "session/load" ? { ...params, sessionId: "00000000-0000-4000-8000-000000000000" } : params);
    for (const deadline = Date.now() + LIST_MS; !seen().includes("tools/list"); await sleep(50)) {
      if (Date.now() > deadline) fail(`agy did not list MCP tools within ${LIST_MS} ms of ${opening}`);
    }
    const answer = await answered;
    const opened = typeof answer.result?.sessionId === "string" || answer.error?.message === SIGNED_OUT;
    if (!opened) fail(`agy answered ${opening} with ${JSON.stringify(answer)}`);
  } finally {
    try { process.kill(-agy.pid, "SIGKILL"); } catch {}
  }
}
EOF
  timeout 120 unshare --map-root-user --net --pid --fork --kill-child sh -c 'node agy-handshake.mjs session/new && node agy-handshake.mjs session/load' \
    && echo "agy $(agy --version) lists MCP tools only once a session opens, offline and signed out"
}

gh_wrapper() {
  test "$(command -v gh)" = /usr/local/bin/gh \
    && test -x /usr/local/bin/gh \
    && grep -q VESPIN_GIT_CREDENTIAL_URL /usr/local/bin/gh \
    && echo /usr/local/bin/gh
}

check architecture architecture
check node node --version
check npm npm --version
check pnpm pnpm --version
check git git --version
check sudo sh -c 'sudo -n true && sudo -V'
check curl curl --version
check python python --version
check python3 python3 --version
check pip pip --version
check tmux tmux_session
check gh gh --version
check gh-wrapper gh_wrapper
check gh-stack gh stack --help
check jq sh -c 'echo "{\"tool\":\"jq\"}" | jq -er .tool'
check ripgrep ripgrep
check unzip unzip -v
check zstd zstd_round_trip
check procps sh -c 'pgrep -x bash > /dev/null && ps --version'
check dig dig -v
check flock flock --version
check ffmpeg-phone-video phone_video
check poppler pdftoppm -v
check heif-heic heic_decoder
check docker docker_engine
check playwright playwright --version
check playwright-ffmpeg recording_encoder
check agent-browser agent_browser
check desktop-session desktop_session
check dev-shm shared_memory
check headless-shell-pdf headless_pdf
check gtk3 gtk
check claude claude --version
check codex codex --version
check codex-sandbox codex_sandbox
check cursor-sdk cursor_sdk
check agy agy --version
check agy-handshake agy_handshake
check agent-runner runner_unit

rm -rf "$work"
if [ "${#failed[@]}" -gt 0 ]; then
  echo "agent tools that do not run on $(uname -m): ${failed[*]}" >&2
  exit 1
fi
echo "every agent tool runs on $(uname -m)"
