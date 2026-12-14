import { RECORDING_COMPARISON_LABEL, type RecordingMark } from "@repo/features/recording-wire";
import { MAX_MEDIA_FILE_BYTES, streamableMp4 } from "@repo/features/video-signature";
import type { CommandAsk, CommandRun } from "@repo/sandbox";
import { BURN_LAYOUT, BURN_PALETTE, COMPARISON_BURN_LAYOUT } from "../recording-burn.js";
import {
  type SandboxUpload,
  UPLOAD_FUNCTION,
  UPLOAD_URL_VARIABLE,
  uploadCommandParts,
} from "./sandbox-upload.js";

const BURN_EXIT = {
  NO_FILE: 3,
  NO_ENCODER: 4,
  ENCODER: 5,
  TOO_LARGE: 6,
} as const;

const BURN_SCRIPT_NAME = "recording-burn";
const ENCODE_SECONDS = 180;
const GIF_SIGNATURE_89A = [0x47, 0x49, 0x46, 0x38, 0x39, 0x61] as const;
const GIF_SIGNATURE_87A = [0x47, 0x49, 0x46, 0x38, 0x37, 0x61] as const;

const MP4_PASSES = [
  { crf: 26, scale: "" },
  { crf: 32, scale: "scale=-2:'min(720,trunc(ih/2)*2)'" },
  { crf: 38, scale: "scale=-2:'min(480,trunc(ih/2)*2)'" },
] as const;

const GIF_PASSES = [
  { width: BURN_LAYOUT.GIF_WIDTH, fps: BURN_LAYOUT.GIF_FPS, colors: 128 },
  { width: 760, fps: 6, colors: 96 },
  { width: 640, fps: 5, colors: 64 },
] as const;

const BURN_RENDERER_NODE_SOURCE = `"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const [mode, src, outFile, marksJson, maxBytesArg, workDir] = process.argv.slice(1);
const maxBytes = Number(maxBytesArg);
const marks = JSON.parse(marksJson || "[]");
const P = ${JSON.stringify(BURN_PALETTE)};
const L = ${JSON.stringify(BURN_LAYOUT)};
const MP4_PASSES = ${JSON.stringify(MP4_PASSES)};
const GIF_PASSES = ${JSON.stringify(GIF_PASSES)};
const FONT = "Geist, 'Liberation Sans', 'DejaVu Sans', sans-serif";

const even = (n) => {
  const r = Math.max(2, Math.round(n));
  return r % 2 === 0 ? r : r - 1;
};

const esc = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

const fmtTime = (ms) => {
  const s = Math.floor(Math.max(0, ms) / 1000);
  return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
};

const trunc = (text, maxChars) => {
  if (maxChars <= 1) return "";
  const clean = String(text).replace(/\\s+/gu, " ").trim();
  return clean.length <= maxChars ? clean : clean.slice(0, maxChars - 1) + "\\u2026";
};

const probe = (file) => {
  const raw = execFileSync("ffprobe", [
    "-v", "error",
    "-select_streams", "v:0",
    "-show_entries", "stream=width,height:format=duration",
    "-of", "json",
    file,
  ], { encoding: "utf8" });
  const parsed = JSON.parse(raw);
  const stream = (parsed.streams && parsed.streams[0]) || {};
  const width = Number(stream.width) || 1280;
  const height = Number(stream.height) || 720;
  const durationSec = Number(parsed.format && parsed.format.duration) || 1;
  return { width, height, durationMs: Math.max(100, Math.round(durationSec * 1000)) };
};

const groupMarks = (list) => {
  const ordered = [...list].sort((a, b) => a.timeMs - b.timeMs);
  const groups = [];
  let current;
  let chapterIndex = 0;
  let stepIndex = 0;
  for (const mark of ordered) {
    if (mark.kind === "chapter") {
      current = { chapterIndex, chapter: mark, steps: [] };
      groups.push(current);
      chapterIndex += 1;
      continue;
    }
    if (!current) {
      current = { chapterIndex: -1, chapter: undefined, steps: [] };
      groups.push(current);
    }
    current.steps.push({ index: stepIndex, step: mark });
    stepIndex += 1;
  }
  return groups;
};

const stepH = (step) => (step.note && step.note.trim() !== "" ? L.STEP_NOTE_ROW_HEIGHT : L.STEP_ROW_HEIGHT);

const windowedSteps = (steps, activeStepIndex, maxH) => {
  if (steps.length === 0) return [];
  const total = steps.reduce((sum, item, idx) => sum + stepH(item.step) + (idx > 0 ? L.ROW_GAP : 0), 0);
  if (total <= maxH) return steps;
  const pos = Math.max(0, steps.findIndex((item) => item.index === activeStepIndex));
  let start = pos;
  let end = pos;
  let used = stepH(steps[pos].step);
  while (start > 0 || end < steps.length - 1) {
    let grew = false;
    if (end < steps.length - 1) {
      const h = stepH(steps[end + 1].step) + L.ROW_GAP;
      if (used + h <= maxH) { end += 1; used += h; grew = true; }
    }
    if (start > 0) {
      const h = stepH(steps[start - 1].step) + L.ROW_GAP;
      if (used + h <= maxH) { start -= 1; used += h; grew = true; }
    }
    if (!grew) break;
  }
  return steps.slice(start, end + 1);
};

const layoutRows = (groups, activeChapterIndex, activeStepIndex, railH) => {
  const usable = Math.max(L.STEP_ROW_HEIGHT, railH - L.RAIL_PAD_Y * 2);
  const totalSteps = groups.reduce((s, g) => s + g.steps.length, 0);
  const hasChapters = groups.some((g) => g.chapter !== undefined);
  const allH = groups.reduce((s, g, idx) => {
    const cg = idx > 0 && g.chapter ? L.CHAPTER_TOP_GAP : 0;
    const ch = g.chapter ? L.CHAPTER_ROW_HEIGHT + L.ROW_GAP : 0;
    const sh = g.steps.reduce((a, it) => a + stepH(it.step) + L.ROW_GAP, 0);
    return s + cg + ch + sh;
  }, 0);
  const foldOthers = hasChapters && (totalSteps > L.MAX_EXPANDED_STEPS || allH > usable);
  const rows = [];
  let y = L.RAIL_PAD_Y;

  if (!foldOthers) {
    if (!hasChapters && allH > usable) {
      const flat = groups.flatMap((g) => g.steps);
      for (const item of windowedSteps(flat, activeStepIndex, usable)) {
        const h = stepH(item.step);
        rows.push({ kind: "step", text: item.step.text, note: item.step.note, timestamp: fmtTime(item.step.timeMs), active: item.index === activeStepIndex, y, height: h });
        y += h + L.ROW_GAP;
      }
      return rows;
    }
    for (let gi = 0; gi < groups.length; gi += 1) {
      const g = groups[gi];
      if (gi > 0 && g.chapter) y += L.CHAPTER_TOP_GAP;
      if (g.chapter) {
        if (y + L.CHAPTER_ROW_HEIGHT > railH - L.RAIL_PAD_Y) break;
        rows.push({ kind: "chapter", text: g.chapter.text, active: g.chapterIndex === activeChapterIndex, y, height: L.CHAPTER_ROW_HEIGHT });
        y += L.CHAPTER_ROW_HEIGHT + L.ROW_GAP;
      }
      for (const item of g.steps) {
        const h = stepH(item.step);
        if (y + h > railH - L.RAIL_PAD_Y) break;
        rows.push({ kind: "step", text: item.step.text, note: item.step.note, timestamp: fmtTime(item.step.timeMs), active: item.index === activeStepIndex, y, height: h });
        y += h + L.ROW_GAP;
      }
    }
    return rows;
  }

  const effCh = activeChapterIndex >= 0 ? activeChapterIndex : ((groups.find((g) => g.chapter) || {}).chapterIndex ?? -1);
  const collapsedCount = groups.filter((g) => g.chapter && g.chapterIndex !== effCh).length;
  const reserved = collapsedCount * (L.CHAPTER_ROW_HEIGHT + L.ROW_GAP) + L.CHAPTER_ROW_HEIGHT + L.ROW_GAP + L.CHAPTER_TOP_GAP * 2;
  const budget = Math.max(L.STEP_ROW_HEIGHT, usable - reserved);

  for (let gi = 0; gi < groups.length; gi += 1) {
    const g = groups[gi];
    if (!g.chapter) continue;
    if (g.chapterIndex !== effCh) {
      if (y + L.CHAPTER_ROW_HEIGHT > railH - L.RAIL_PAD_Y) break;
      rows.push({ kind: "collapsed-chapter", text: g.chapter.text, timestamp: fmtTime(g.chapter.timeMs), y, height: L.CHAPTER_ROW_HEIGHT });
      y += L.CHAPTER_ROW_HEIGHT + L.ROW_GAP;
      continue;
    }
    if (gi > 0) y += L.CHAPTER_TOP_GAP;
    if (y + L.CHAPTER_ROW_HEIGHT > railH - L.RAIL_PAD_Y) break;
    rows.push({ kind: "chapter", text: g.chapter.text, active: true, y, height: L.CHAPTER_ROW_HEIGHT });
    y += L.CHAPTER_ROW_HEIGHT + L.ROW_GAP;
    for (const item of windowedSteps(g.steps, activeStepIndex, budget)) {
      const h = stepH(item.step);
      if (y + h > railH - L.RAIL_PAD_Y) break;
      rows.push({ kind: "step", text: item.step.text, note: item.step.note, timestamp: fmtTime(item.step.timeMs), active: item.index === activeStepIndex, y, height: h });
      y += h + L.ROW_GAP;
    }
    y += L.CHAPTER_TOP_GAP;
  }
  return rows;
};

const computeLayout = (srcW, srcH, durationMs, list) => {
  const scale = Math.min(1, L.MAX_VIDEO_WIDTH / Math.max(2, srcW), L.MAX_VIDEO_HEIGHT / Math.max(2, srcH));
  const videoWidth = even(Math.max(2, srcW) * scale);
  const videoHeight = even(Math.max(2, srcH) * scale);
  const ordered = [...list].sort((a, b) => a.timeMs - b.timeMs);
  const chapters = ordered.filter((m) => m.kind === "chapter");
  const steps = ordered.filter((m) => m.kind === "step");
  const groups = groupMarks(ordered);
  const hasChapters = chapters.length > 0;
  const scrubberHeight = hasChapters ? L.SCRUBBER_HEIGHT_WITH_CHAPTERS : L.SCRUBBER_HEIGHT_PLAIN;
  const canvasWidth = even(videoWidth + L.RAIL_WIDTH);
  const canvasHeight = even(videoHeight + scrubberHeight);
  const trackX = L.SCRUBBER_PAD_X;
  const trackY = videoHeight + L.SCRUBBER_TRACK_Y_OFFSET;
  const trackWidth = Math.max(20, videoWidth - L.SCRUBBER_PAD_X * 2);

  const segments = [];
  if (!hasChapters) {
    segments.push({ index: 0, label: "", startMs: 0, endMs: durationMs, x: trackX, width: trackWidth });
  } else {
    const spans = [];
    const firstStart = Math.min(durationMs, Math.max(0, chapters[0].timeMs));
    if (firstStart > 0) spans.push({ index: -1, label: "", startMs: 0, endMs: firstStart });
    for (let i = 0; i < chapters.length; i += 1) {
      const startMs = Math.min(durationMs, Math.max(0, chapters[i].timeMs));
      const next = chapters[i + 1];
      const endMs = next ? Math.min(durationMs, Math.max(startMs, next.timeMs)) : durationMs;
      spans.push({ index: i, label: chapters[i].text, startMs, endMs });
    }
    for (let i = 0; i < spans.length; i += 1) {
      const sp = spans[i];
      const x = trackX + Math.round((sp.startMs / durationMs) * trackWidth);
      const nextX = i === spans.length - 1 ? trackX + trackWidth : trackX + Math.round((sp.endMs / durationMs) * trackWidth) - L.SCRUBBER_GAP;
      segments.push({ index: sp.index, label: sp.label, startMs: sp.startMs, endMs: sp.endMs, x, width: Math.max(2, nextX - x) });
    }
  }

  const activeAt = (items, ms) => {
    let idx = -1;
    for (let i = 0; i < items.length; i += 1) { if (items[i].timeMs <= ms) idx = i; }
    return idx;
  };

  const bounds = [...new Set([0, ...ordered.map((m) => Math.max(0, Math.min(durationMs, Math.round(m.timeMs)))), durationMs])].sort((a, b) => a - b);
  const intervals = [];
  for (let i = 0; i < bounds.length - 1; i += 1) {
    if (bounds[i + 1] <= bounds[i]) continue;
    const ac = activeAt(chapters, bounds[i]);
    const as = activeAt(steps, bounds[i]);
    intervals.push({ index: intervals.length, startMs: bounds[i], endMs: bounds[i + 1], activeChapterIndex: ac, activeStepIndex: as, rows: layoutRows(groups, ac, as, canvasHeight) });
  }
  if (intervals.length === 0) {
    const ac = activeAt(chapters, 0);
    const as = activeAt(steps, 0);
    intervals.push({ index: 0, startMs: 0, endMs: durationMs, activeChapterIndex: ac, activeStepIndex: as, rows: layoutRows(groups, ac, as, canvasHeight) });
  }
  return { canvasWidth, canvasHeight, videoWidth, videoHeight, railX: videoWidth, railWidth: L.RAIL_WIDTH, scrubberY: videoHeight, scrubberHeight, trackX, trackY, trackWidth, trackHeight: L.SCRUBBER_TRACK_HEIGHT, durationMs, hasChapters, segments, intervals };
};

const renderSvg = (layout, state) => {
  const { canvasWidth, canvasHeight, videoWidth, videoHeight, railX, railWidth, scrubberY, trackY, trackHeight, hasChapters, segments } = layout;
  const segCutouts = segments.map((s) => '<rect x="' + s.x + '" y="' + trackY + '" width="' + s.width + '" height="' + trackHeight + '" rx="2" fill="#000000"/>').join("");
  const chLabels = hasChapters ? segments.map((s) => {
    const mc = Math.floor((s.width - 4) / 6.2);
    if (mc < 3) return "";
    const lbl = trunc(s.label, mc);
    if (!lbl) return "";
    const act = s.index === state.activeChapterIndex;
    return '<text x="' + s.x + '" y="' + (trackY + trackHeight + 16) + '" font-family="' + FONT + '" font-size="11" font-weight="' + (act ? "600" : "400") + '" fill="' + (act ? P.INK : P.INK_SUBTLE) + '">' + esc(lbl) + "</text>";
  }).join("") : "";

  const textLeft = railX + L.RAIL_PAD_X;
  const pillX = railX + L.RAIL_PAD_X - 6;
  const pillW = railWidth - (L.RAIL_PAD_X - 6) * 2;
  const timeRight = railX + railWidth - L.RAIL_PAD_X;

  const railEls = state.rows.map((r) => {
    if (r.kind === "chapter") {
      return '<text x="' + textLeft + '" y="' + (r.y + 16) + '" font-family="' + FONT + '" font-size="11.5" font-weight="600" fill="' + (r.active ? P.INK : P.INK_SUBTLE) + '">' + esc(trunc(r.text, 34)) + "</text>";
    }
    if (r.kind === "collapsed-chapter") {
      return '<text x="' + textLeft + '" y="' + (r.y + 16) + '" font-family="' + FONT + '" font-size="11.5" font-weight="500" fill="' + P.INK_SUBTLE + '">' + esc(trunc(r.text, 28)) + '</text><text x="' + timeRight + '" y="' + (r.y + 16) + '" text-anchor="end" font-family="' + FONT + '" font-size="10.5" fill="' + P.INK_SUBTLE + '">' + esc(r.timestamp) + "</text>";
    }
    const pill = r.active ? '<rect x="' + pillX + '" y="' + r.y + '" width="' + pillW + '" height="' + r.height + '" rx="6" fill="' + P.TINT + '"/>' : "";
    const title = '<text x="' + textLeft + '" y="' + (r.y + 18) + '" font-family="' + FONT + '" font-size="12.5" font-weight="' + (r.active ? "500" : "400") + '" fill="' + (r.active ? P.INK : P.INK_MUTED) + '">' + esc(trunc(r.text, 27)) + "</text>";
    const ts = '<text x="' + timeRight + '" y="' + (r.y + 18) + '" text-anchor="end" font-family="' + FONT + '" font-size="11" fill="' + P.INK_SUBTLE + '">' + esc(r.timestamp) + "</text>";
    const note = r.note && r.note.trim() !== "" ? '<text x="' + textLeft + '" y="' + (r.y + 33) + '" font-family="' + FONT + '" font-size="11" fill="' + P.INK_SUBTLE + '">' + esc(trunc(r.note, 34)) + "</text>" : "";
    return pill + title + ts + note;
  }).join("");

  return '<svg xmlns="http://www.w3.org/2000/svg" width="' + canvasWidth + '" height="' + canvasHeight + '" viewBox="0 0 ' + canvasWidth + " " + canvasHeight + '"><defs><mask id="cutout"><rect x="0" y="0" width="' + canvasWidth + '" height="' + canvasHeight + '" fill="#ffffff"/><rect x="0" y="0" width="' + videoWidth + '" height="' + videoHeight + '" fill="#000000"/>' + segCutouts + '</mask></defs><rect x="0" y="0" width="' + canvasWidth + '" height="' + canvasHeight + '" fill="' + P.SURFACE + '" mask="url(#cutout)"/><line x1="' + (videoWidth + 0.5) + '" y1="0" x2="' + (videoWidth + 0.5) + '" y2="' + canvasHeight + '" stroke="' + P.BORDER + '" stroke-width="1"/><line x1="0" y1="' + (scrubberY + 0.5) + '" x2="' + videoWidth + '" y2="' + (scrubberY + 0.5) + '" stroke="' + P.BORDER + '" stroke-width="1"/>' + chLabels + railEls + "</svg>";
};

const runFfmpeg = (args) => {
  execFileSync("ffmpeg", ["-nostdin", "-loglevel", "error", ...args], { stdio: "inherit" });
};

const info = probe(src);

if (marks.length === 0) {
  if (mode === "mp4") {
    for (const pass of MP4_PASSES) {
      const vf = pass.scale || "scale=trunc(iw/2)*2:trunc(ih/2)*2";
      runFfmpeg(["-i", src, "-map", "0:v:0", "-map", "0:a:0?", "-c:v", "libx264", "-preset", "veryfast", "-crf", String(pass.crf), "-pix_fmt", "yuv420p", "-vf", vf, "-c:a", "aac", "-b:a", "64k", "-movflags", "+faststart", "-f", "mp4", "-y", outFile]);
      if (fs.statSync(outFile).size <= maxBytes) process.exit(0);
    }
    process.exit(${BURN_EXIT.TOO_LARGE});
  } else {
    for (const pass of GIF_PASSES) {
      const filter = "fps=" + pass.fps + ",scale=" + pass.width + ":-1:flags=lanczos,split[s0][s1];[s0]palettegen=max_colors=" + pass.colors + ":stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=3:diff_mode=rectangle";
      runFfmpeg(["-i", src, "-vf", filter, "-loop", "0", "-y", outFile]);
      if (fs.statSync(outFile).size <= maxBytes) process.exit(0);
    }
    process.exit(${BURN_EXIT.TOO_LARGE});
  }
}

const layout = computeLayout(info.width, info.height, info.durationMs, marks);
const concatLines = ["ffconcat version 1.0"];
let lastPng = "";

for (const state of layout.intervals) {
  const svgFile = path.join(workDir, "state-" + state.index + ".svg");
  const pngFile = path.join(workDir, "state-" + state.index + ".png");
  fs.writeFileSync(svgFile, renderSvg(layout, state));
  runFfmpeg(["-i", svgFile, "-frames:v", "1", "-y", pngFile]);
  const durSec = Math.max(0.001, (state.endMs - state.startMs) / 1000).toFixed(3);
  concatLines.push("file '" + pngFile.replaceAll("'", "'\\\\''") + "'");
  concatLines.push("duration " + durSec);
  lastPng = pngFile;
}
if (lastPng) concatLines.push("file '" + lastPng.replaceAll("'", "'\\\\''") + "'");
const concatFile = path.join(workDir, "chrome.ffconcat");
fs.writeFileSync(concatFile, concatLines.join("\\n") + "\\n");

const durSec = (layout.durationMs / 1000).toFixed(3);
const fps = mode === "gif" ? L.GIF_FPS : 10;
const baseFilter = [
  "color=c=0xffffff:s=" + layout.canvasWidth + "x" + layout.canvasHeight + ":d=" + durSec + ":r=" + fps + "[bg]",
  "[0:v]scale=" + layout.videoWidth + ":" + layout.videoHeight + ":force_original_aspect_ratio=decrease,pad=" + layout.videoWidth + ":" + layout.videoHeight + ":(ow-iw)/2:(oh-ih)/2:color=0xffffff,setsar=1[vid]",
  "color=c=0xe6e6e6:s=" + layout.trackWidth + "x" + layout.trackHeight + ":d=" + durSec + ":r=" + fps + "[tbg]",
  "color=c=0x171717:s=" + layout.trackWidth + "x" + layout.trackHeight + ":d=" + durSec + ":r=" + fps + "[tfill]",
  "[tbg][tfill]overlay=x='round(-" + layout.trackWidth + "+" + layout.trackWidth + "*min(1,t/" + durSec + "))':y=0:shortest=1[track]",
  "[bg][vid]overlay=x=0:y=0:shortest=1[wvid]",
  "[wvid][track]overlay=x=" + layout.trackX + ":y=" + layout.trackY + ":shortest=1[wtrack]",
  "[wtrack][1:v]overlay=x=0:y=0:shortest=1[comp]",
].join(";");

if (mode === "mp4") {
  for (const pass of MP4_PASSES) {
    const outFilter = pass.scale ? baseFilter + ";[comp]" + pass.scale + "[outv]" : baseFilter + ";[comp]null[outv]";
    runFfmpeg([
      "-i", src,
      "-f", "concat", "-safe", "0", "-i", concatFile,
      "-filter_complex", outFilter,
      "-map", "[outv]", "-map", "0:a:0?",
      "-c:v", "libx264", "-preset", "veryfast", "-crf", String(pass.crf),
      "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "64k",
      "-movflags", "+faststart", "-f", "mp4", "-y", outFile,
    ]);
    if (fs.statSync(outFile).size <= maxBytes) process.exit(0);
  }
  process.exit(${BURN_EXIT.TOO_LARGE});
} else {
  for (const pass of GIF_PASSES) {
    const gifFilter = baseFilter + ";[comp]fps=" + pass.fps + ",scale=" + pass.width + ":-1:flags=lanczos,split[s0][s1];[s0]palettegen=max_colors=" + pass.colors + ":stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=3:diff_mode=rectangle[outv]";
    runFfmpeg([
      "-i", src,
      "-f", "concat", "-safe", "0", "-i", concatFile,
      "-filter_complex", gifFilter,
      "-map", "[outv]",
      "-loop", "0", "-y", outFile,
    ]);
    if (fs.statSync(outFile).size <= maxBytes) process.exit(0);
  }
  process.exit(${BURN_EXIT.TOO_LARGE});
}
`;

const BURN_SHELL_SCRIPT = [
  "set -u -o pipefail",
  'mode="$1" src="$2" marks="$3" max="$4" script="$5"; shift 5',
  'headers=(); for h in "$@"; do headers+=(-H "$h"); done',
  UPLOAD_FUNCTION,
  `deliver() { if [ -n "\${${UPLOAD_URL_VARIABLE}:-}" ]; then upload "$1" && stat -c %s -- "$1"; else base64 -w 0 <"$1"; fi; }`,
  `[ -f "$src" ] && [ -r "$src" ] || exit ${BURN_EXIT.NO_FILE}`,
  `command -v ffmpeg >/dev/null 2>&1 && command -v ffprobe >/dev/null 2>&1 && command -v node >/dev/null 2>&1 || exit ${BURN_EXIT.NO_ENCODER}`,
  "work=$(mktemp -d) || exit 1",
  "trap 'rm -rf \"$work\"' EXIT",
  'ext="mp4"; [ "$mode" = "gif" ] && ext="gif"',
  'out="$work/burned.$ext"',
  `timeout ${ENCODE_SECONDS} node --no-warnings -e "$script" "$mode" "$src" "$out" "$marks" "$max" "$work" || exit $?`,
  'deliver "$out"',
].join("\n");

export function burnRecordingMp4Ask(path: string, marks: readonly RecordingMark[]): CommandAsk {
  return {
    command: "bash",
    args: [
      "-c",
      BURN_SHELL_SCRIPT,
      BURN_SCRIPT_NAME,
      "mp4",
      path,
      JSON.stringify(marks),
      String(MAX_MEDIA_FILE_BYTES),
      BURN_RENDERER_NODE_SOURCE,
    ],
  };
}

export function burnRecordingMp4UploadAsk(
  path: string,
  marks: readonly RecordingMark[],
  upload: SandboxUpload,
): CommandAsk {
  const parts = uploadCommandParts(upload);

  return {
    command: "bash",
    args: [
      "-c",
      BURN_SHELL_SCRIPT,
      BURN_SCRIPT_NAME,
      "mp4",
      path,
      JSON.stringify(marks),
      String(MAX_MEDIA_FILE_BYTES),
      BURN_RENDERER_NODE_SOURCE,
      ...parts.headers,
    ],
    env: parts.env,
  };
}

export function burnRecordingGifAsk(
  path: string,
  marks: readonly RecordingMark[],
  maxBytes: number = BURN_LAYOUT.GIF_MAX_BYTES,
): CommandAsk {
  return {
    command: "bash",
    args: [
      "-c",
      BURN_SHELL_SCRIPT,
      BURN_SCRIPT_NAME,
      "gif",
      path,
      JSON.stringify(marks),
      String(maxBytes),
      BURN_RENDERER_NODE_SOURCE,
    ],
  };
}

export function burnedMp4Of(run: Pick<CommandRun, "exitCode" | "stdout">): Uint8Array | undefined {
  if (run.exitCode !== 0) return undefined;
  const bytes = new Uint8Array(Buffer.from(run.stdout.trim(), "base64"));

  if (bytes.byteLength > MAX_MEDIA_FILE_BYTES || !streamableMp4(bytes)) return undefined;

  return bytes;
}

function hasGifSignature(bytes: Uint8Array): boolean {
  if (bytes.byteLength < GIF_SIGNATURE_89A.length) return false;

  return (
    GIF_SIGNATURE_89A.every((byte, idx) => bytes[idx] === byte) ||
    GIF_SIGNATURE_87A.every((byte, idx) => bytes[idx] === byte)
  );
}

export function burnedGifOf(
  run: Pick<CommandRun, "exitCode" | "stdout">,
  maxBytes: number = BURN_LAYOUT.GIF_MAX_BYTES,
): Uint8Array | undefined {
  if (run.exitCode !== 0) return undefined;
  const bytes = new Uint8Array(Buffer.from(run.stdout.trim(), "base64"));

  if (bytes.byteLength === 0 || bytes.byteLength > maxBytes || !hasGifSignature(bytes)) {
    return undefined;
  }

  return bytes;
}

const COMPARISON_BURN_NODE_SOURCE = `"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const [mode, beforeSrc, afterSrc, outFile, payloadJson, maxBytesArg, workDir] = process.argv.slice(1);
const maxBytes = Number(maxBytesArg);
const payload = JSON.parse(payloadJson || "{}");
const beforeMarks = Array.isArray(payload.beforeMarks) ? payload.beforeMarks : [];
const afterMarks = Array.isArray(payload.afterMarks) ? payload.afterMarks : [];
const beforeLabel = payload.beforeLabel || ${JSON.stringify(RECORDING_COMPARISON_LABEL.BEFORE)};
const afterLabel = payload.afterLabel || ${JSON.stringify(RECORDING_COMPARISON_LABEL.AFTER)};
const P = ${JSON.stringify(BURN_PALETTE)};
const L = ${JSON.stringify(BURN_LAYOUT)};
const CL = ${JSON.stringify(COMPARISON_BURN_LAYOUT)};
const MP4_PASSES = ${JSON.stringify(MP4_PASSES)};
const GIF_PASSES = ${JSON.stringify(GIF_PASSES)};
const FONT = "Geist, 'Liberation Sans', 'DejaVu Sans', sans-serif";

const even = (n) => {
  const r = Math.max(2, Math.round(n));
  return r % 2 === 0 ? r : r - 1;
};

const esc = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

const fmtTime = (ms) => {
  const s = Math.floor(Math.max(0, ms) / 1000);
  return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
};

const trunc = (text, maxChars) => {
  if (maxChars <= 1) return "";
  const clean = String(text).replace(/\\s+/gu, " ").trim();
  return clean.length <= maxChars ? clean : clean.slice(0, maxChars - 1) + "\\u2026";
};

const sideHeading = (prefix, label) =>
  label.toLowerCase() === prefix.toLowerCase() ? prefix : prefix + " \\u00b7 " + label;

const probe = (file) => {
  const raw = execFileSync("ffprobe", [
    "-v", "error",
    "-select_streams", "v:0",
    "-show_entries", "stream=width,height:format=duration",
    "-of", "json",
    file,
  ], { encoding: "utf8" });
  const parsed = JSON.parse(raw);
  const stream = (parsed.streams && parsed.streams[0]) || {};
  const width = Number(stream.width) || 1280;
  const height = Number(stream.height) || 720;
  const durationSec = Number(parsed.format && parsed.format.duration) || 1;
  return { width, height, durationMs: Math.max(100, Math.round(durationSec * 1000)) };
};

const norm = (t) => String(t).replace(/\\s+/gu, " ").trim().toLowerCase();

const pairMarks = (bList, aList) => {
  const ob = [...bList].sort((x, y) => x.timeMs - y.timeMs);
  const oa = [...aList].sort((x, y) => x.timeMs - y.timeMs);
  const bCh = ob.filter((m) => m.kind === "chapter");
  const aCh = oa.filter((m) => m.kind === "chapter");
  const srcCh = aCh.length > 0 ? aCh : bCh;
  const chFromAfter = aCh.length > 0;
  const chapters = srcCh.map((c, index) => ({ index, text: c.text, timeMs: c.timeMs }));
  const bSt = ob.filter((m) => m.kind === "step");
  const aSt = oa.filter((m) => m.kind === "step");
  const rows = bSt.length;
  const cols = aSt.length;
  const dp = Array.from({ length: rows + 1 }, () => Array.from({ length: cols + 1 }, () => 0));
  for (let i = rows - 1; i >= 0; i -= 1) {
    for (let j = cols - 1; j >= 0; j -= 1) {
      dp[i][j] = norm(bSt[i].text) === norm(aSt[j].text)
        ? dp[i + 1][j + 1] + 1
        : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const anchors = [];
  let i = 0, j = 0;
  while (i < rows && j < cols) {
    if (norm(bSt[i].text) === norm(aSt[j].text)) { anchors.push([i, j]); i += 1; j += 1; continue; }
    if (dp[i + 1][j] >= dp[i][j + 1]) i += 1; else j += 1;
  }
  const pairs = [];
  let bc = 0, ac = 0;
  for (const [bi, ai] of anchors) {
    const bg = bi - bc, ag = ai - ac, g = Math.max(bg, ag);
    for (let k = 0; k < g; k += 1) {
      pairs.push({ before: k < bg ? bSt[bc + k] : undefined, after: k < ag ? aSt[ac + k] : undefined });
    }
    pairs.push({ before: bSt[bi], after: aSt[ai] });
    bc = bi + 1; ac = ai + 1;
  }
  const br = bSt.length - bc, ar = aSt.length - ac, r = Math.max(br, ar);
  for (let k = 0; k < r; k += 1) {
    pairs.push({ before: k < br ? bSt[bc + k] : undefined, after: k < ar ? aSt[ac + k] : undefined });
  }
  const steps = pairs.map(({ before, after }, index) => ({
    index,
    text: (after && after.text) || (before && before.text) || "",
    timeMs: after ? after.timeMs : (before ? before.timeMs : 0),
    beforeTimeMs: before ? before.timeMs : undefined,
    afterTimeMs: after ? after.timeMs : undefined,
    beforeNote: before && before.note ? before.note : "\\u2014",
    afterNote: after && after.note ? after.note : "\\u2014",
  }));
  if (chapters.length === 0) {
    return { chapters, steps, groups: steps.length === 0 ? [] : [{ chapter: undefined, steps }] };
  }
  const leading = [];
  const byCh = chapters.map(() => []);
  for (const st of steps) {
    const anchorMs = chFromAfter ? (st.afterTimeMs ?? st.beforeTimeMs ?? 0) : (st.beforeTimeMs ?? st.afterTimeMs ?? 0);
    let cIdx = -1;
    for (const c of chapters) { if (c.timeMs <= anchorMs) cIdx = c.index; }
    if (cIdx < 0) leading.push(st); else byCh[cIdx].push(st);
  }
  const groups = [];
  if (leading.length > 0) groups.push({ chapter: undefined, steps: leading });
  for (const c of chapters) groups.push({ chapter: c, steps: byCh[c.index] });
  return { chapters, steps, groups };
};

const bInfo = probe(beforeSrc);
const aInfo = probe(afterSrc);
const safeW = Math.max(2, bInfo.width, aInfo.width);
const safeH = Math.max(2, bInfo.height, aInfo.height);
const scale = Math.min(1, CL.MAX_SIDE_WIDTH / safeW, CL.MAX_SIDE_HEIGHT / safeH);
const sideWidth = even(safeW * scale);
const sideHeight = even(safeH * scale);
const durationMs = Math.max(100, Math.round(Math.max(bInfo.durationMs, aInfo.durationMs)));
const paired = pairMarks(beforeMarks, afterMarks);
const hasChapters = paired.chapters.length > 0;
const headerHeight = CL.HEADER_HEIGHT;
const videoY = headerHeight;
const afterX = sideWidth;
const scrubberY = videoY + sideHeight;
const scrubberHeight = hasChapters ? L.SCRUBBER_HEIGHT_WITH_CHAPTERS : L.SCRUBBER_HEIGHT_PLAIN;
const canvasWidth = even(sideWidth * 2);
const trackX = L.SCRUBBER_PAD_X;
const trackY = scrubberY + L.SCRUBBER_TRACK_Y_OFFSET;
const trackWidth = Math.max(20, canvasWidth - L.SCRUBBER_PAD_X * 2);
const trackHeight = L.SCRUBBER_TRACK_HEIGHT;

const segments = [];
if (!hasChapters) {
  segments.push({ index: 0, label: "", startMs: 0, endMs: durationMs, x: trackX, width: trackWidth });
} else {
  const spans = [];
  const firstStart = Math.min(durationMs, Math.max(0, paired.chapters[0].timeMs));
  if (firstStart > 0) spans.push({ index: -1, label: "", startMs: 0, endMs: firstStart });
  for (let i = 0; i < paired.chapters.length; i += 1) {
    const startMs = Math.min(durationMs, Math.max(0, paired.chapters[i].timeMs));
    const next = paired.chapters[i + 1];
    const endMs = next ? Math.min(durationMs, Math.max(startMs, next.timeMs)) : durationMs;
    spans.push({ index: i, label: paired.chapters[i].text, startMs, endMs });
  }
  for (let i = 0; i < spans.length; i += 1) {
    const sp = spans[i];
    const x = trackX + Math.round((sp.startMs / durationMs) * trackWidth);
    const nextX = i === spans.length - 1 ? trackX + trackWidth : trackX + Math.round((sp.endMs / durationMs) * trackWidth) - L.SCRUBBER_GAP;
    segments.push({ index: sp.index, label: sp.label, startMs: sp.startMs, endMs: sp.endMs, x, width: Math.max(2, nextX - x) });
  }
}

const tableY = scrubberY + scrubberHeight;
let rem = Math.min(paired.steps.length, CL.MAX_TABLE_STEPS);
const staticRows = [];
let cursorY = tableY + CL.TABLE_HEADER_HEIGHT + CL.TABLE_PAD_Y;
for (const g of paired.groups) {
  if (rem <= 0 && g.steps.length > 0) break;
  if (g.chapter) {
    staticRows.push({ kind: "chapter", chapterIndex: g.chapter.index, text: g.chapter.text, y: cursorY, height: CL.TABLE_CHAPTER_HEIGHT });
    cursorY += CL.TABLE_CHAPTER_HEIGHT + L.ROW_GAP;
  }
  for (const st of g.steps) {
    if (rem <= 0) break;
    staticRows.push({ kind: "step", stepIndex: st.index, timestamp: fmtTime(st.timeMs), text: st.text, beforeNote: st.beforeNote, afterNote: st.afterNote, y: cursorY, height: CL.TABLE_STEP_HEIGHT });
    cursorY += CL.TABLE_STEP_HEIGHT + L.ROW_GAP;
    rem -= 1;
  }
}
const tableHeight = staticRows.length === 0 ? 0 : cursorY - tableY + CL.TABLE_PAD_Y;
const canvasHeight = even(tableY + tableHeight);

const bounds = [...new Set([0, ...paired.chapters.map((c) => Math.max(0, Math.min(durationMs, Math.round(c.timeMs)))), ...paired.steps.map((s) => Math.max(0, Math.min(durationMs, Math.round(s.timeMs)))), durationMs])].sort((a, b) => a - b);
const activeCh = (ms) => { let a = -1; for (const c of paired.chapters) if (c.timeMs <= ms) a = c.index; return a; };
const activeSt = (ms) => { let a = -1; for (const s of paired.steps) if (s.timeMs <= ms) a = s.index; return a; };
const intervals = [];
for (let i = 0; i < bounds.length - 1; i += 1) {
  if (bounds[i + 1] <= bounds[i]) continue;
  intervals.push({ index: intervals.length, startMs: bounds[i], endMs: bounds[i + 1], ac: activeCh(bounds[i]), as: activeSt(bounds[i]) });
}
if (intervals.length === 0) intervals.push({ index: 0, startMs: 0, endMs: durationMs, ac: activeCh(0), as: activeSt(0) });

const beforeHeading = sideHeading("Before", beforeLabel);
const afterHeading = sideHeading("After", afterLabel);
const padX = CL.TABLE_PAD_X;
const usableW = Math.max(200, canvasWidth - padX * 2);
const timeX = padX;
const stepX = padX + 54;
const colSpan = Math.floor((usableW - 54) / 3);
const beforeX = stepX + colSpan + 12;
const afterXCol = beforeX + colSpan;
const stepMaxChars = Math.max(12, Math.floor((colSpan - 8) / 6.6));
const noteMaxChars = Math.max(12, Math.floor((colSpan - 12) / 6.4));
const pillX = padX - 6;
const pillW = canvasWidth - (padX - 6) * 2;

const renderSvg = (st) => {
  const segCutouts = segments.map((s) => '<rect x="' + s.x + '" y="' + trackY + '" width="' + s.width + '" height="' + trackHeight + '" rx="2" fill="#000000"/>').join("");
  const chLabels = hasChapters ? segments.map((s) => {
    const mc = Math.floor((s.width - 4) / 6.2);
    if (mc < 3) return "";
    const lbl = trunc(s.label, mc);
    if (!lbl) return "";
    const act = s.index === st.ac;
    return '<text x="' + s.x + '" y="' + (trackY + trackHeight + 16) + '" font-family="' + FONT + '" font-size="11" font-weight="' + (act ? "600" : "400") + '" fill="' + (act ? P.INK : P.INK_SUBTLE) + '">' + esc(lbl) + "</text>";
  }).join("") : "";
  const tableHeader = tableHeight > 0 ? (
    '<line x1="0" y1="' + (tableY + 0.5) + '" x2="' + canvasWidth + '" y2="' + (tableY + 0.5) + '" stroke="' + P.BORDER + '" stroke-width="1"/>' +
    '<rect x="0" y="' + (tableY + 1) + '" width="' + canvasWidth + '" height="' + (CL.TABLE_HEADER_HEIGHT - 1) + '" fill="' + P.TINT + '"/>' +
    '<text x="' + timeX + '" y="' + (tableY + 17) + '" font-family="' + FONT + '" font-size="11" font-weight="500" fill="' + P.INK_SUBTLE + '">Time</text>' +
    '<text x="' + stepX + '" y="' + (tableY + 17) + '" font-family="' + FONT + '" font-size="11" font-weight="500" fill="' + P.INK_SUBTLE + '">Step</text>' +
    '<text x="' + beforeX + '" y="' + (tableY + 17) + '" font-family="' + FONT + '" font-size="11" font-weight="500" fill="' + P.INK_SUBTLE + '">' + esc(trunc(beforeHeading, noteMaxChars)) + "</text>" +
    '<text x="' + afterXCol + '" y="' + (tableY + 17) + '" font-family="' + FONT + '" font-size="11" font-weight="500" fill="' + P.INK_SUBTLE + '">' + esc(trunc(afterHeading, noteMaxChars)) + "</text>" +
    '<line x1="0" y1="' + (tableY + CL.TABLE_HEADER_HEIGHT + 0.5) + '" x2="' + canvasWidth + '" y2="' + (tableY + CL.TABLE_HEADER_HEIGHT + 0.5) + '" stroke="' + P.BORDER + '" stroke-width="1"/>'
  ) : "";
  const tableRows = staticRows.map((r) => {
    if (r.kind === "chapter") {
      const act = r.chapterIndex === st.ac;
      return '<text x="' + timeX + '" y="' + (r.y + 16) + '" font-family="' + FONT + '" font-size="11.5" font-weight="600" fill="' + (act ? P.INK : P.INK_SUBTLE) + '">' + esc(trunc(r.text, 60)) + "</text>";
    }
    const act = r.stepIndex === st.as;
    const pill = act ? '<rect x="' + pillX + '" y="' + r.y + '" width="' + pillW + '" height="' + r.height + '" rx="6" fill="' + P.TINT + '"/>' : "";
    const ty = r.y + 18;
    return pill +
      '<text x="' + timeX + '" y="' + ty + '" font-family="' + FONT + '" font-size="11" fill="' + P.INK_SUBTLE + '">' + esc(r.timestamp) + "</text>" +
      '<text x="' + stepX + '" y="' + ty + '" font-family="' + FONT + '" font-size="12" font-weight="' + (act ? "500" : "400") + '" fill="' + (act ? P.INK : P.INK_MUTED) + '">' + esc(trunc(r.text, stepMaxChars)) + "</text>" +
      '<text x="' + beforeX + '" y="' + ty + '" font-family="' + FONT + '" font-size="11.5" fill="' + (act ? P.INK : P.INK_SUBTLE) + '">' + esc(trunc(r.beforeNote, noteMaxChars)) + "</text>" +
      '<text x="' + afterXCol + '" y="' + ty + '" font-family="' + FONT + '" font-size="11.5" fill="' + (act ? P.INK : P.INK_SUBTLE) + '">' + esc(trunc(r.afterNote, noteMaxChars)) + "</text>";
  }).join("");
  return '<svg xmlns="http://www.w3.org/2000/svg" width="' + canvasWidth + '" height="' + canvasHeight + '" viewBox="0 0 ' + canvasWidth + " " + canvasHeight + '"><defs><mask id="cutout"><rect x="0" y="0" width="' + canvasWidth + '" height="' + canvasHeight + '" fill="#ffffff"/><rect x="0" y="' + videoY + '" width="' + sideWidth + '" height="' + sideHeight + '" fill="#000000"/><rect x="' + afterX + '" y="' + videoY + '" width="' + sideWidth + '" height="' + sideHeight + '" fill="#000000"/>' + segCutouts + '</mask></defs><rect x="0" y="0" width="' + canvasWidth + '" height="' + canvasHeight + '" fill="' + P.SURFACE + '" mask="url(#cutout)"/><text x="' + padX + '" y="19" font-family="' + FONT + '" font-size="12" font-weight="600" fill="' + P.INK + '">' + esc(beforeHeading) + '</text><text x="' + (afterX + padX) + '" y="19" font-family="' + FONT + '" font-size="12" font-weight="600" fill="' + P.INK + '">' + esc(afterHeading) + '</text><line x1="0" y1="' + (headerHeight + 0.5) + '" x2="' + canvasWidth + '" y2="' + (headerHeight + 0.5) + '" stroke="' + P.BORDER + '" stroke-width="1"/><line x1="' + (afterX + 0.5) + '" y1="0" x2="' + (afterX + 0.5) + '" y2="' + scrubberY + '" stroke="' + P.BORDER + '" stroke-width="1"/><line x1="0" y1="' + (scrubberY + 0.5) + '" x2="' + canvasWidth + '" y2="' + (scrubberY + 0.5) + '" stroke="' + P.BORDER + '" stroke-width="1"/>' + chLabels + tableHeader + tableRows + "</svg>";
};

const runFfmpeg = (args) => {
  execFileSync("ffmpeg", ["-nostdin", "-loglevel", "error", ...args], { stdio: "inherit" });
};

const concatLines = ["ffconcat version 1.0"];
let lastPng = "";
for (const st of intervals) {
  const svgFile = path.join(workDir, "cmp-" + st.index + ".svg");
  const pngFile = path.join(workDir, "cmp-" + st.index + ".png");
  fs.writeFileSync(svgFile, renderSvg(st));
  runFfmpeg(["-i", svgFile, "-frames:v", "1", "-y", pngFile]);
  const durSec = Math.max(0.001, (st.endMs - st.startMs) / 1000).toFixed(3);
  concatLines.push("file '" + pngFile.replaceAll("'", "'\\\\''") + "'");
  concatLines.push("duration " + durSec);
  lastPng = pngFile;
}
if (lastPng) concatLines.push("file '" + lastPng.replaceAll("'", "'\\\\''") + "'");
const concatFile = path.join(workDir, "cmp.ffconcat");
fs.writeFileSync(concatFile, concatLines.join("\\n") + "\\n");

const durSec = (durationMs / 1000).toFixed(3);
const bPad = Math.max(0, (durationMs - bInfo.durationMs) / 1000).toFixed(3);
const aPad = Math.max(0, (durationMs - aInfo.durationMs) / 1000).toFixed(3);
const fps = mode === "gif" ? L.GIF_FPS : 10;
const baseFilter = [
  "color=c=0xffffff:s=" + canvasWidth + "x" + canvasHeight + ":d=" + durSec + ":r=" + fps + "[bg]",
  "[0:v]scale=" + sideWidth + ":" + sideHeight + ":force_original_aspect_ratio=decrease,pad=" + sideWidth + ":" + sideHeight + ":(ow-iw)/2:(oh-ih)/2:color=0xffffff,setsar=1,tpad=stop_mode=clone:stop_duration=" + bPad + "[bvid]",
  "[1:v]scale=" + sideWidth + ":" + sideHeight + ":force_original_aspect_ratio=decrease,pad=" + sideWidth + ":" + sideHeight + ":(ow-iw)/2:(oh-ih)/2:color=0xffffff,setsar=1,tpad=stop_mode=clone:stop_duration=" + aPad + "[avid]",
  "color=c=0xe6e6e6:s=" + trackWidth + "x" + trackHeight + ":d=" + durSec + ":r=" + fps + "[tbg]",
  "color=c=0x171717:s=" + trackWidth + "x" + trackHeight + ":d=" + durSec + ":r=" + fps + "[tfill]",
  "[tbg][tfill]overlay=x='round(-" + trackWidth + "+" + trackWidth + "*min(1,t/" + durSec + "))':y=0:shortest=1[track]",
  "[bg][bvid]overlay=x=0:y=" + videoY + ":shortest=1[w1]",
  "[w1][avid]overlay=x=" + afterX + ":y=" + videoY + ":shortest=1[w2]",
  "[w2][track]overlay=x=" + trackX + ":y=" + trackY + ":shortest=1[wtrack]",
  "[wtrack][2:v]overlay=x=0:y=0:shortest=1[comp]",
].join(";");

if (mode === "mp4") {
  for (const pass of MP4_PASSES) {
    const outFilter = pass.scale ? baseFilter + ";[comp]" + pass.scale + "[outv]" : baseFilter + ";[comp]null[outv]";
    runFfmpeg([
      "-i", beforeSrc,
      "-i", afterSrc,
      "-f", "concat", "-safe", "0", "-i", concatFile,
      "-filter_complex", outFilter,
      "-map", "[outv]",
      "-t", durSec,
      "-c:v", "libx264", "-preset", "veryfast", "-crf", String(pass.crf),
      "-pix_fmt", "yuv420p",
      "-movflags", "+faststart", "-f", "mp4", "-y", outFile,
    ]);
    if (fs.statSync(outFile).size <= maxBytes) process.exit(0);
  }
  process.exit(${BURN_EXIT.TOO_LARGE});
} else {
  for (const pass of GIF_PASSES) {
    const gifFilter = baseFilter + ";[comp]fps=" + pass.fps + ",scale=" + pass.width + ":-1:flags=lanczos,split[s0][s1];[s0]palettegen=max_colors=" + pass.colors + ":stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=3:diff_mode=rectangle[outv]";
    runFfmpeg([
      "-i", beforeSrc,
      "-i", afterSrc,
      "-f", "concat", "-safe", "0", "-i", concatFile,
      "-filter_complex", gifFilter,
      "-map", "[outv]",
      "-t", durSec,
      "-loop", "0", "-y", outFile,
    ]);
    if (fs.statSync(outFile).size <= maxBytes) process.exit(0);
  }
  process.exit(${BURN_EXIT.TOO_LARGE});
}
`;

const COMPARISON_BURN_SHELL_SCRIPT = [
  "set -u -o pipefail",
  'mode="$1" before="$2" after="$3" payload="$4" max="$5" script="$6"; shift 6',
  'headers=(); for h in "$@"; do headers+=(-H "$h"); done',
  UPLOAD_FUNCTION,
  `deliver() { if [ -n "\${${UPLOAD_URL_VARIABLE}:-}" ]; then upload "$1" && stat -c %s -- "$1"; else base64 -w 0 <"$1"; fi; }`,
  `[ -f "$before" ] && [ -r "$before" ] && [ -f "$after" ] && [ -r "$after" ] || exit ${BURN_EXIT.NO_FILE}`,
  `command -v ffmpeg >/dev/null 2>&1 && command -v ffprobe >/dev/null 2>&1 && command -v node >/dev/null 2>&1 || exit ${BURN_EXIT.NO_ENCODER}`,
  "work=$(mktemp -d) || exit 1",
  "trap 'rm -rf \"$work\"' EXIT",
  'ext="mp4"; [ "$mode" = "gif" ] && ext="gif"',
  'out="$work/comparison.$ext"',
  `timeout ${ENCODE_SECONDS} node --no-warnings -e "$script" "$mode" "$before" "$after" "$out" "$payload" "$max" "$work" || exit $?`,
  'deliver "$out"',
].join("\n");

export interface ComparisonBurnOptions {
  readonly beforeMarks: readonly RecordingMark[];
  readonly afterMarks: readonly RecordingMark[];
  readonly beforeLabel?: string | undefined;
  readonly afterLabel?: string | undefined;
}

export function burnComparisonMp4Ask(
  beforePath: string,
  afterPath: string,
  options: ComparisonBurnOptions,
): CommandAsk {
  return {
    command: "bash",
    args: [
      "-c",
      COMPARISON_BURN_SHELL_SCRIPT,
      BURN_SCRIPT_NAME,
      "mp4",
      beforePath,
      afterPath,
      JSON.stringify(options),
      String(MAX_MEDIA_FILE_BYTES),
      COMPARISON_BURN_NODE_SOURCE,
    ],
  };
}

export function burnComparisonMp4UploadAsk(
  beforePath: string,
  afterPath: string,
  options: ComparisonBurnOptions,
  upload: SandboxUpload,
): CommandAsk {
  const parts = uploadCommandParts(upload);

  return {
    command: "bash",
    args: [
      "-c",
      COMPARISON_BURN_SHELL_SCRIPT,
      BURN_SCRIPT_NAME,
      "mp4",
      beforePath,
      afterPath,
      JSON.stringify(options),
      String(MAX_MEDIA_FILE_BYTES),
      COMPARISON_BURN_NODE_SOURCE,
      ...parts.headers,
    ],
    env: parts.env,
  };
}

export function burnComparisonGifAsk(
  beforePath: string,
  afterPath: string,
  options: ComparisonBurnOptions,
  maxBytes: number = BURN_LAYOUT.GIF_MAX_BYTES,
): CommandAsk {
  return {
    command: "bash",
    args: [
      "-c",
      COMPARISON_BURN_SHELL_SCRIPT,
      BURN_SCRIPT_NAME,
      "gif",
      beforePath,
      afterPath,
      JSON.stringify(options),
      String(maxBytes),
      COMPARISON_BURN_NODE_SOURCE,
    ],
  };
}
