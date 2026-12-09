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

readonly probe_seconds=300
export arch debian
declare -rx browsers=/usr/local/lib/node_modules/playwright/node_modules/playwright-core/.local-browsers
declare -rx cursor_platform="/opt/agent/cursor-sdk/node_modules/@cursor/sdk-linux-${arch}"
declare -rx runner=/opt/agent/agent-runner
declare -rx display=98
declare -rx devtools=9398
export NODE_PATH=/usr/local/lib/node_modules
export PLAYWRIGHT_BROWSERS_PATH="$browsers"
export GH_STACK_NO_UPDATE_NOTIFIER=1

work=$(mktemp -d) || exit 1
outputs=$(mktemp -d) || exit 1
export work
cd "$work" || exit 1
failed=()

check() {
  local shown= name out status
  if [ "$1" = --log ]; then
    shown=$2
    shift 2
  fi
  name=$1
  shift
  out="$outputs/$name"
  timeout --verbose --kill-after=10 "$probe_seconds" bash -u -o pipefail -c '"$@"' "$name" "$@" > "$out" 2>&1 < /dev/null
  status=$?
  if [ "$status" -eq 0 ]; then
    printf 'ok    %-22s %s\n' "$name" "$(head -n 1 "$out" | cut -c 1-100)"
    return
  fi
  printf 'FAIL  %-22s exit %s\n%s\n' "$name" "$status" "$(tail -n 20 "$out")"
  if [ -n "$shown" ] && [ -f "$shown" ]; then
    echo "$shown:"
    tail -n 10 "$shown"
  fi
  failed+=("$name")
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
  local exited
  env -u APP_RUNNER_TOKEN timeout 60 node "$runner/agent-runner.mjs" < /dev/null > runner.out 2>&1
  exited=$?
  if [ "$exited" -ne 1 ] || ! grep 'APP_RUNNER_TOKEN is not set' runner.out > /dev/null; then
    echo "runner exited $exited"
    cat runner.out
    return 1
  fi
  echo "bundle starts and the ${arch} profiler loads"
}

export -f architecture tmux_session ripgrep zstd_round_trip phone_video heic_decoder recording_encoder \
  agent_browser headless_pdf gtk docker_engine cursor_sdk codex_sandbox runner_unit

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
check --log /var/log/dockerd.log docker docker_engine
check playwright playwright --version
check playwright-ffmpeg recording_encoder
check agent-browser agent_browser
check headless-shell-pdf headless_pdf
check gtk3 gtk
check claude claude --version
check codex codex --version
check codex-sandbox codex_sandbox
check cursor-sdk cursor_sdk
check agy agy --version
check agent-runner runner_unit

rm -rf "$work" "$outputs"
if [ "${#failed[@]}" -gt 0 ]; then
  echo "agent tools that do not run on $(uname -m): ${failed[*]}" >&2
  exit 1
fi
echo "every agent tool runs on $(uname -m)"
