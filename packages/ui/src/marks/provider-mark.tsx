import { CLAUDE_PATH, CLAUDE_VIEW_BOX } from "@repo/brand/provider-marks";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { LINK_SITE } from "@repo/features/link-site";
import React, { useId } from "react";
import { GeminiSpark } from "./gemini-spark.js";

void React;

export const MARK_PROVIDER = {
  ...INTEGRATION_PROVIDER,
  ...LINK_SITE,
  APPLE: "apple",
  GOOGLE: "google",
  LINKEDIN: "linkedin",
  CLAUDE: "claude",
  CURSOR: "cursor",
  GEMINI: "gemini",
  VS_CODE: "vsCode",
} as const;

export type MarkProvider = (typeof MARK_PROVIDER)[keyof typeof MARK_PROVIDER];

export const PROVIDER_MARK_SIZE = {
  SLOT: "slot",
  CAPTION: "caption",
  ICON: "icon",
  ROW: "row",
  TILE: "tile",
} as const;

export type ProviderMarkSize = (typeof PROVIDER_MARK_SIZE)[keyof typeof PROVIDER_MARK_SIZE];

const MARK_CLASS = {
  [PROVIDER_MARK_SIZE.SLOT]: "ui-provider-mark",
  [PROVIDER_MARK_SIZE.CAPTION]: "ui-provider-mark ui-provider-mark-caption",
  [PROVIDER_MARK_SIZE.ICON]: "ui-provider-mark ui-provider-mark-icon",
  [PROVIDER_MARK_SIZE.ROW]: "ui-provider-mark ui-provider-mark-row",
  [PROVIDER_MARK_SIZE.TILE]: "ui-provider-mark ui-provider-mark-tile",
} as const satisfies Record<ProviderMarkSize, string>;

interface MarkProps {
  readonly className: string;
}

function GoogleMark({ className }: MarkProps): React.JSX.Element {
  return (
    <svg className={className} viewBox="0 0 18 18" aria-hidden="true" focusable="false">
      <path
        fill="#4285F4"
        d="M17.64 9.2c0-.637-.057-1.251-.164-1.84H9v3.481h4.844a4.14 4.14 0 0 1-1.796 2.716v2.259h2.908c1.702-1.567 2.684-3.875 2.684-6.615z"
      />
      <path
        fill="#34A853"
        d="M9 18c2.43 0 4.467-.806 5.956-2.18l-2.908-2.259c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332A8.997 8.997 0 0 0 9 18"
      />
      <path
        fill="#FBBC05"
        d="M3.964 10.71A5.41 5.41 0 0 1 3.682 9c0-.593.102-1.17.282-1.71V4.958H.957A8.996 8.996 0 0 0 0 9c0 1.452.348 2.827.957 4.042l3.007-2.332"
      />
      <path
        fill="#EA4335"
        d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0A8.997 8.997 0 0 0 .957 4.958L3.964 7.29C4.672 5.163 6.656 3.58 9 3.58"
      />
    </svg>
  );
}

function GoogleMapsMark({ className }: MarkProps): React.JSX.Element {
  return (
    <svg className={className} viewBox="8 8 176 176" aria-hidden="true" focusable="false">
      <path
        fill="#4285F4"
        d="m113.89 84.4 25.27-19.25 11.22-24.21c-7.47-14.26-20.37-25.24-35.88-30.11L91.18 26.58 77.95 54.29c4.3-5.21 10.75-8.49 18-8.49 13.02 0 23.43 10.53 23.43 23.43a23.753 23.753 0 0 1-5.49 15.17"
      />
      <path
        fill="#1A73E8"
        d="M95.94 8c-18.9 0-35.65 8.49-46.97 21.96l10.78 17.66 18.2 6.68c.11-.11 36.56-43.46 36.56-43.46C108.62 9.02 102.39 8 95.94 8"
      />
      <path
        fill="#FBBC04"
        d="M113.89 84.4c-4.3 5.09-10.7 8.38-17.95 8.38-13.02 0-23.43-10.53-23.43-23.43 0-5.55 2.26-11.09 5.43-15.05L51.09 73.5 40.71 98.66c6.45 14.03 17.09 25.35 28.07 39.5l28.78-22.9 16.33-30.86"
      />
      <path
        fill="#34A853"
        d="M157.4 69.35c0-10.3-2.6-19.92-7.02-28.41l-81.61 97.22c3.62 4.64 7.13 9.62 10.64 15.05C91.87 172.46 88.13 184 96.06 184c8.04 0 4.53-11.54 16.98-30.79 20.48-32.03 44.36-46.63 44.36-83.86"
      />
      <path
        fill="#EA4335"
        d="M77.95 54.29 48.97 29.96C40.03 40.6 34.6 54.41 34.6 69.35c0 11.54 2.26 20.94 6.11 29.31l37.24-44.37"
      />
    </svg>
  );
}

function GoogleDocsMark({ className }: MarkProps): React.JSX.Element {
  return (
    <svg className={className} viewBox="8 8 176 176" aria-hidden="true" focusable="false">
      <rect fill="#FFFFFF" height="14" width="76" x="58" y="98" />
      <rect fill="#FFFFFF" height="14" width="56" x="58" y="122" />
      <polygon fill="#1967D2" points="116,52 140.13,56.56 160,52 116,8 109.93,28.86" />
      <rect fill="#FFFFFF" height="14" width="76" x="58" y="74" />
      <path
        d="M116 52V8H44c-6.63 0-12 5.37-12 12v152c0 6.63 5.37 12 12 12h104c6.63 0 12-5.37 12-12V52h-44m-4 82H60v-10h52v10m20-24H60v-10h72v10m0-24H60V76h72v10"
        fill="#4285F4"
      />
    </svg>
  );
}

function GoogleSheetsMark({ className }: MarkProps): React.JSX.Element {
  return (
    <svg className={className} viewBox="8 8 176 176" aria-hidden="true" focusable="false">
      <polygon fill="#188038" points="116,8 160,52 138,56 116,52 112,30" />
      <path
        d="M116 52V8H44c-6.63 0-12 5.37-12 12v152c0 6.63 5.37 12 12 12h104c6.63 0 12-5.37 12-12V52h-44"
        fill="#34A853"
      />
      <path
        d="M56 76v58h80V76H56m35 48H66v-14h25v14m0-24H66V86h25v14m35 24h-25v-14h25v14m0-24h-25V86h25v14"
        fill="#FFFFFF"
      />
    </svg>
  );
}

function GoogleSlidesMark({ className }: MarkProps): React.JSX.Element {
  return (
    <svg className={className} viewBox="8 8 176 176" aria-hidden="true" focusable="false">
      <polygon fill="#F29900" points="116,8 160,52 138,56 116,52 112,32" />
      <path
        d="M116 52V8H44c-6.63 0-12 5.37-12 12v152c0 6.63 5.37 12 12 12h104c6.63 0 12-5.37 12-12V52h-44"
        fill="#FBBC04"
      />
      <path d="M56 76v54h80V76H56m70 44H66V86h60v34" fill="#FFFFFF" />
    </svg>
  );
}

function GoogleFormsMark({ className }: MarkProps): React.JSX.Element {
  return (
    <svg className={className} viewBox="8 8 176 176" aria-hidden="true" focusable="false">
      <polygon fill="#56368A" points="116,52 140.13,56.56 160,52 116,8 109.93,28.86" />
      <path
        d="M116 52V8H44c-6.63 0-12 5.37-12 12v152c0 6.63 5.37 12 12 12h104c6.63 0 12-5.37 12-12V52h-44"
        fill="#7248B9"
      />
      <path
        d="M66 135c-3.31 0-6-2.69-6-6s2.69-6 6-6 6 2.69 6 6-2.69 6-6 6m0-24c-3.31 0-6-2.69-6-6s2.69-6 6-6 6 2.69 6 6-2.69 6-6 6m0-24c-3.31 0-6-2.69-6-6s2.69-6 6-6 6 2.69 6 6-2.69 6-6 6m66 47H82v-10h50v10m0-24H82v-10h50v10m0-24H82V76h50v10"
        fill="#FFFFFF"
      />
    </svg>
  );
}

function GoogleDriveMark({ className }: MarkProps): React.JSX.Element {
  return (
    <svg className={className} viewBox="8 8 176 176" aria-hidden="true" focusable="false">
      <path
        d="m128.33 122 7.59 26.17 19.89 21.42c2.69-1.55 4.98-3.8 6.59-6.59l18.48-32c1.61-2.78 2.41-5.89 2.41-9l-28.38-5.5-26.58 5.5"
        fill="#EA4335"
      />
      <path
        d="M123.48 18.41a18.01 18.01 0 0 0-9-2.41H77.53c-3.2 0-6.32.88-9 2.41l7.96 26.81 19.44 20.64.07.14 19.58-20.89 7.9-26.7"
        fill="#188038"
      />
      <path
        d="m63.67 122-28.33-6.5L8.72 122c0 3.1.8 6.2 2.4 8.99L29.6 163c1.61 2.78 3.9 5.03 6.59 6.59l19.59-20.18L63.67 122"
        fill="#1967D2"
      />
      <path
        d="m155.47 69-25.4-44c-1.61-2.79-3.9-5.04-6.59-6.59L96 66l32.33 56h54.95c0-3.11-.8-6.21-2.41-9l-25.4-44"
        fill="#FBBC04"
      />
      <path
        d="M128.33 122H63.67l-27.48 47.59a18.01 18.01 0 0 0 9 2.41H146.8c3.22 0 6.31-.86 9-2.41L128.33 122"
        fill="#4285F4"
      />
      <path
        d="M96 66 68.53 18.41a17.948 17.948 0 0 0-6.58 6.57l-50.83 88.05c-1.6 2.78-2.4 5.88-2.4 8.97h54.95L96 66"
        fill="#34A853"
      />
    </svg>
  );
}

function GoogleCalendarMark({ className }: MarkProps): React.JSX.Element {
  return (
    <svg className={className} viewBox="8 8 176 176" aria-hidden="true" focusable="false">
      <polygon fill="#FFFFFF" points="136,56 100,52 56,56 52,96 56,136 96,141 136,136 140,95" />
      <path
        d="M72.41 118.06c-2.99-2.02-5.06-4.97-6.19-8.87l6.94-2.86c.63 2.4 1.73 4.26 3.3 5.58 1.56 1.32 3.46 1.97 5.68 1.97 2.27 0 4.22-.69 5.85-2.07 1.63-1.38 2.45-3.14 2.45-5.27 0-2.18-.86-3.96-2.58-5.34s-3.88-2.07-6.46-2.07h-4.01v-6.87h3.6c2.22 0 4.09-.6 5.61-1.8 1.52-1.2 2.28-2.84 2.28-4.93 0-1.86-.68-3.34-2.04-4.45-1.36-1.11-3.08-1.67-5.17-1.67-2.04 0-3.66.54-4.86 1.63s-2.07 2.43-2.62 4.01l-6.87-2.86c.91-2.58 2.58-4.86 5.03-6.83 2.45-1.97 5.58-2.96 9.38-2.96 2.81 0 5.34.54 7.58 1.63 2.24 1.09 4 2.6 5.27 4.52 1.27 1.93 1.9 4.09 1.9 6.49 0 2.45-.59 4.52-1.77 6.22-1.18 1.7-2.63 3-4.35 3.91v.41c2.27.95 4.12 2.4 5.58 4.35 1.45 1.95 2.18 4.28 2.18 7 0 2.72-.69 5.15-2.07 7.28-1.38 2.13-3.29 3.81-5.71 5.03-2.43 1.22-5.16 1.84-8.19 1.84-3.51.01-6.75-1-9.74-3.02"
        fill="#1A73E8"
      />
      <path d="m115 83.62-7.58 5.51-3.81-5.78 13.67-9.86h5.24V120H115V83.62" fill="#1A73E8" />
      <polygon fill="#EA4335" points="136,172 172,136 154,128 136,136 128,154" />
      <polygon fill="#34A853" points="48,154 56,172 136,172 136,136 56,136" />
      <path d="M32 20c-6.63 0-12 5.37-12 12v104l18 8 18-8V56h80l8-18-8-18H32" fill="#4285F4" />
      <path d="M20 136v24c0 6.63 5.37 12 12 12h24v-36H20" fill="#188038" />
      <polygon fill="#FBBC04" points="136,56 136,136 172,136 172,56 154,48" />
      <path d="M172 56V32c0-6.63-5.37-12-12-12h-24v36h36" fill="#1967D2" />
    </svg>
  );
}

function GoogleMeetMark({ className }: MarkProps): React.JSX.Element {
  return (
    <svg className={className} viewBox="8 8 176 176" aria-hidden="true" focusable="false">
      <polygon
        fill="#188038"
        points="108,96 125.06,115.5 148,130 152,96.13 148,62.85 124.62,75.73"
      />
      <path d="M9 127v29c0 6.63 5.37 12 12 12h29l6-21.92L50 127l-19.9-6L9 127" fill="#1967D2" />
      <polygon fill="#EA4335" points="50,24 9,65 30.1,71 50,65 55.9,46.17" />
      <rect fill="#4285F4" height="62" width="41" x="9" y="65" />
      <path
        d="M174.19 41.36 148 62.85V130l26.3 22.37c3.94 3.08 9.7.27 9.7-4.73V46c0-5.07-5.89-7.85-9.81-4.64"
        fill="#34A853"
      />
      <path d="M108 96v31H50v41h86c6.63 0 12-5.37 12-12v-26l-40-34" fill="#34A853" />
      <path d="M136 24H50v41h58v31l40-33.15V36c0-6.63-5.37-12-12-12" fill="#FBBC04" />
    </svg>
  );
}

function GmailMark({ className }: MarkProps): React.JSX.Element {
  return (
    <svg className={className} viewBox="8 8 176 176" aria-hidden="true" focusable="false">
      <path
        d="M8,46v16l18.35,17.76L48,92l4-26.93L48,40l-11.2-8.4C24.93,22.7,8,31.17,8,46"
        fill="#C5221F"
      />
      <path
        d="m144 40-4 25.4 4 26.6 19.65-9.73L184 62V46c0-14.83-16.93-23.3-28.8-14.4L144 40"
        fill="#FBBC04"
      />
      <path d="M20 160h28V92L8 62v86c0 6.63 5.37 12 12 12" fill="#4285F4" />
      <path d="M144 160h28c6.63 0 12-5.37 12-12V62l-40 30v68" fill="#34A853" />
      <polygon fill="#EA4335" points="96,76 48,40 48,92 96,128 144,92 144,40" />
    </svg>
  );
}

function YouTubeMark({ className }: MarkProps): React.JSX.Element {
  return (
    <svg className={className} viewBox="8 8 176 176" aria-hidden="true" focusable="false">
      <path
        d="M177.44 55.09c-1.96-7.31-7.72-13.08-15.03-15.03C149.17 36.5 96 36.5 96 36.5s-53.17 0-66.41 3.56c-7.31 1.96-13.08 7.72-15.03 15.03C11 68.33 11 96 11 96s0 27.67 3.56 40.91c1.96 7.31 7.72 13.08 15.03 15.03C42.83 155.5 96 155.5 96 155.5s53.17 0 66.41-3.56c7.31-1.96 13.08-7.72 15.03-15.03C181 123.67 181 96 181 96s0-27.67-3.56-40.91"
        fill="#FF0000"
      />
      <polygon fill="#FFFFFF" points="79,121.5 123.17,96 79,70.5" />
    </svg>
  );
}

function XMark({ className }: MarkProps): React.JSX.Element {
  return (
    <svg
      className={className}
      viewBox="24 24 80 80"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
    >
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M86.892 28.25h12.13L72.524 58.533l31.174 41.217H79.285l-19.12-24.996L38.293 99.75h-12.13l28.344-32.394L24.594 28.25H49.62L66.9 51.097 86.892 28.25m-4.258 64.24h6.722L45.972 35.13h-7.214l43.876 57.36"
      />
    </svg>
  );
}

function LinkedInMark({ className }: MarkProps): React.JSX.Element {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 0 1-2.063-2.065 2.063 2.063 0 1 1 2.063 2.065m1.782 13.019H3.555V9h3.564v11.452M22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003" />
    </svg>
  );
}

function ExecutorMark({ className }: MarkProps): React.JSX.Element {
  return (
    <svg
      className={`${className} integration-mark-executor`}
      viewBox="0 0 191 191"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
    >
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M95.5 0a95.5 95.5 0 1 1 0 191 95.5 95.5 0 1 1 0-191M115 43.9c1.4.6 1.7 1.5 1.9 5.2.1 3.2.3 5.9.4 8 .1 1.1.1 3.2.2 4.8.1 1.6.1 3.6.2 4.5.3 5 .2 5.6-1.4 5.7-1.5.1-2-.6-2.3-3.3-2.1-15.6-7.8-21.7-20-21.7-6.1-.1-8.3.9-9.5 4.2-.3.7-.4 11.2-.2 12.3.3 1.4-.8 0 13.3 16.3C110.5 94.8 110 94.3 110 95.5c-.1 1 .2.6-12.7 15.6-13.1 15.1-12.7 14.6-13 15.7-.2 1.4-.1 6.4.2 7.5 1.1 3.7 3.3 5.2 8.4 5.7 5 .5 9.1-.1 12.8-2 5.2-2.6 7.6-6.9 9.5-16.4 1.6-7.7 1.5-7.6 2.5-8 1.8-.8 2.7.2 2.5 2.9-.1 1.5-.2 3.2-.4 6.9-.1 1-.2 3-.3 4.3 0 1.3-.2 3.9-.3 5.7-.3 8.3-.4 8.9-1.9 9.7l-.5.3-25.4.1c-17.1 0-25.6 0-25.8-.1-.6-.2-.9-.6-.9-1.2 0-1.1.6-1.5 3.1-2 2.8-.5 3.1-.6 4-.9 1.6-.6 2.2-1.5 2.4-3.4.1-1.2.1-83.5 0-84.7-.3-2.4-1.5-3.4-4.7-3.9-1.3-.2-3.1-.6-3.5-.7-1.6-.5-1.9-2.3-.4-2.9.3-.1 4.5-.1 24.6-.1h24.3l.5.3M87.1 81.4c-1.3.2-2.5 1.1-2.7 2-.2.6-.3 23.1-.1 23.8.7 2.4 4 3 7.5 1.2 3.8-1.9 9-6.6 12.7-11.5 1.1-1.4 1.1-1.7.1-3-6.2-8-13.4-13.2-17.5-12.5"
      />
    </svg>
  );
}

function AppleMark({ className }: MarkProps): React.JSX.Element {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701" />
    </svg>
  );
}

function GitHubMark({ className }: MarkProps): React.JSX.Element {
  return (
    <svg
      className={className}
      viewBox="0 0 16 16"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8" />
    </svg>
  );
}

function GranolaMark({ className }: MarkProps): React.JSX.Element {
  return (
    <svg
      className={className}
      viewBox="146 146 732 732"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <path
        fill="#B2C248"
        d="M508 878c75.9 0 155.5-16.8 187.5-40.1 20.5-14.6 30.6-13.2 48.9-30.6 5.1-5.1 7.3-6.6 8.7-8.1 69.3-56.9 109.5-130.6 109.5-226.2 0-155.5-110.2-261.3-267.8-261.3-138.7 0-244.5 88.3-244.5 201.4 0 102.9 80.3 176.6 194.8 176.6 6.6 0 9.5-3.7 16.8-3.7 27.8 0 50.4-8 65-23.3 7.3-8 21.2-24.1 22.6-24.8 6.6-5.9 8-14.6 9.5-18.3 1.5-3.6 4.4-5.8 5.9-10.9 1.4-5.9-.7-13.2-.7-19.7 0-11.6 5.1-23.3 5.1-34.2 0-30.7-36.5-61.4-69.4-61.4-3.6 0-3.6-2.9-5.8-2.9-2.3 0-4.4 2.2-6.6 2.2-2.2 0-5.1-3.6-8-3.6-3 0-4.4 2.9-8.8 2.9-9.5 0-10.2 1.4-17.5 1.4-2.2 0-5.9.8-7.3 1.5-2.9 1.4-2.9 3.6-5.9 3.6-3.9 0-5.8.8-5.8 2.2 0 8 .7 6.6-3 6.6-3.9 0-6.3.3-7.3.7-2.9 1.5-.7 5.1-3.6 7.3-2.9 1.5-3.7 3.7-4.4 8-.7 4.4-5 5.9-5 10.3 0 2.2.7 3.6.7 5.1 0 4.3-8.8 2.9-8.8 7.3 0 2.9 2.3 5 2.3 8 0 2.2-1.5 3.6-1.5 5.8 0 2.3 1.5 3.7 1.5 5.1 0 3.7-5.1 4.4-5.1 7.3 0 2.9 2.9 5.1 2.9 7.3 0 1.4-2.2 2.2-2.2 4.4 0 2.1-.7-1.5 3.6 5 3 4.4 3 6.6 0 10.3-2.9 3.6-8.7 5.8-16 5.8-30.6 0-34.2-31.4-51.1-36.4-5-1.5-5.8-2.3-5.8-4.4 0-2.1 0-1.4 2.9-4.4 2.9-2.9 3.6-5 3.6-7.3 0-2.2 0-2.9-1.4-4.3-5.8-9.5-8.7-21.2-8.7-34.3 0-67.1 81.7-123.3 159.1-123.3 23.3 0 19.7 5.8 33.6 5.8 3.6 0 2.2 0 7.3-.7 13.1-2.2 37.2 2.9 56.1 12.4 52.6 26.2 86.9 88.3 86.9 160.5 0 123.4-109.5 213.1-255.4 213.1-79.6 0-134.3-24.8-188.3-85.3-5.9-6.6 2.9 1.4-6.6-15.4-11.7-20.4-10.3-7.3-10.3-7.3-3.6-4.3-10.2-16.8-13.8-21.1-4.4-5.1-10.3-4.4-12.4-7.3-3-3.7 1.4-10.3 0-13.9-1.5-5.9-13.9-14.6-15.3-19-1.5-4.3-6.6-32.1-6.6-37.2 0-5.8 4.3-6.6 4.3-10.2 0-5.1-6.5-6.6-10.2-13.9-3.6-7.3-5.9-24.1-5.9-42.4 0-9.5 0-13.1 3-35 .7-7.3 11.6-7.3 11.6-15.3 0-3-1.4-6.6-1.4-8.8 0-2.9 0-3.6.7-5.8 30.6-128.4 167.9-224 320.4-224 52.5 0 92.7 9.5 154.7 35.7 20.5 8.8 50.4-6.5 50.4-22.6 1.4-5-1.4-6.6-2.2-9.5-.8-2.9-3.7-6.6-6.6-7.3-1.5-.7-2.2-2.9-3.7-5.1-2.2-3.6-4.3-5-10.2-6.5-2.9-.8-4.4-1.5-5.9-3-2.2-2.9-3.6-4.3-6.6-5.9-2.9-1.4-5 0-6.5-.7-1.5-.7-2.3-2.2-3.7-2.9-.7-.7-2.2-.7-4.4-.7C666.3 151.9 618.2 146 554 146c-138.7 0-262.7 59.9-339.4 164.2-6.5 8.7-2.9 23.3-12.3 32.1-18.3 16.8-40.9 108.8-40.9 167.2 0 48.8 11.7 113.8 27 149.6 29.9 70 16.8 40.8 21.2 47.4 8.7 13.9 16 15.3 19.6 19.7 0 0 2.3 4.3 2.3 8.7 0 2.9 0 3.7.7 5.1 2.2 4.3 12.4 11.6 15.3 14.6 6.6 6.6 11.6 20.4 22.6 31.4 16.8 16.8 40.8 29.9 117.5 65.7 26.9 12.3 11.6 5.8 14.6 6.6 6.6 2.2 15.3 2.2 20.4 5.8 3 2.3-.7 1.5 7.3 1.5 1.5 0 1.5.7 3 1.4 1.4.7 2.9 2.9 5 2.9 1.5 0 2.3-1.4 4.4-.7 2.2.7 7.3 4.4 11.7 6.6 3.6 2.2 4.3 2.2 5.8.7 4.4-2.9 7.3.7 11.7.7 1.4 0 3.7-.7 8-.7 5.9 0 5.9 1.4 28.5 1.4"
      />
    </svg>
  );
}

function LinearMark({ className }: MarkProps): React.JSX.Element {
  return (
    <svg
      className={className}
      viewBox="0 0 100 100"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M1.225 61.523c-.222-.949.908-1.546 1.597-.857l36.512 36.512c.69.69.092 1.82-.857 1.597-18.425-4.323-32.93-18.827-37.252-37.252M.002 46.889a.99.99 0 0 0 .29.76L52.35 99.71c.201.2.478.307.76.29 2.37-.149 4.695-.46 6.963-.927.765-.157 1.03-1.096.478-1.648L2.576 39.448c-.552-.551-1.491-.286-1.648.479a50.067 50.067 0 0 0-.926 6.962M4.21 29.705a.988.988 0 0 0 .208 1.1l64.776 64.776c.289.29.726.375 1.1.208a49.908 49.908 0 0 0 5.185-2.684.981.981 0 0 0 .183-1.54L8.436 24.336a.981.981 0 0 0-1.541.183 49.896 49.896 0 0 0-2.684 5.185m8.448-11.631a.986.986 0 0 1-.045-1.354C21.78 6.46 35.111 0 49.952 0 77.592 0 100 22.407 100 50.048c0 14.84-6.46 28.172-16.72 37.338a.986.986 0 0 1-1.354-.045L12.659 18.074" />
    </svg>
  );
}

function MercuryMark({ className }: MarkProps): React.JSX.Element {
  return (
    <svg
      className={`${className} integration-mark-mercury`}
      viewBox="0 0 500 500"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
    >
      <path
        fillRule="evenodd"
        d="M252.78.02c-.85-.02-1.71-.02-2.57-.02-.86 0-1.72 0-2.58.02C111.48 1.38 1.36 111.4 0 247.42a94.7 94.7 0 0 1 22.38-58.73c21.78-80.79 85.6-144.55 166.46-166.31a234.63 234.63 0 0 1 59.22-8.07c.72-.03 1.43-.03 2.15-.03a81.16 81.16 0 0 1 75 50.29 80.01 80.01 0 0 1 6.03 30.67 80.45 80.45 0 0 1-16.57 49c4.09 2.48 8.02 5.2 11.77 8.16a94.72 94.72 0 0 0 18.99-61.67 187.15 187.15 0 0 1 64.03 64.16 94.94 94.94 0 0 0-72.78 28.43 94.55 94.55 0 0 0-21.14 32.97v.03a94.08 94.08 0 0 0-6.17 33.69 59.6 59.6 0 0 1-58.48 59.5h-.66A59.6 59.6 0 0 1 190.65 250a94.11 94.11 0 0 1-6.17 33.68v.03a74.33 74.33 0 0 0 32 31.97h.03a73.58 73.58 0 0 0 33.72 8.12 80.69 80.69 0 0 1 54.58 21.17c3.6 3.3 6.91 6.9 9.89 10.78a80.44 80.44 0 0 1 16.56 49c0 4.26-.33 8.5-1 12.71a184.36 184.36 0 0 1-44.03 14.67c21.09-27.71 4.26-67.86-30.29-72.25a45.2 45.2 0 0 0-5.7-.37c-19.16.02-37.98-5-54.58-14.54a111.23 111.23 0 0 1-32.32-28.29 92.72 92.72 0 0 1-10.8 9.48c6.24 8 13.44 15.2 21.46 21.42 3.75 2.96 7.68 5.69 11.77 8.17a123.9 123.9 0 0 0 64.46 18.05c23.83 0 38.72 25.8 26.8 46.43a30.95 30.95 0 0 1-26.8 15.47 189.37 189.37 0 0 0-.44.01c-23.82.07-38.79-25.68-26.93-46.35a30.95 30.95 0 0 1 26.93-15.55c-9.87 0-19.72-1.17-29.31-3.5-26.52 22.57-18.67 65.38 14.13 77.07a45.2 45.2 0 0 0 15.18 2.62 198.98 198.98 0 0 0 92.66-22.74 201.34 201.34 0 0 0 84.77-84.68 96.5 96.5 0 0 1-17.73 2.54 187.18 187.18 0 0 1-64.04 64.16 94.72 94.72 0 0 0-18.98-61.7l-.16-.2c7.9-6.17 15-13.29 21.16-21.2a94.93 94.93 0 0 0 62 18.94 96.53 96.53 0 0 0 17.72-2.54 95.42 95.42 0 0 0 72.79-90c.02-.86.02-1.71.02-2.57 0-.86 0-1.72-.02-2.57C498.62 111.87 389.22 2.12 253.7.05Zm83.9 316.68a110.3 110.3 0 0 1-19.88 19.92 94.66 94.66 0 0 0-32.82-20.94h-.03l-.22-.08a74.35 74.35 0 0 0 31.81-31.88v-.03a73.42 73.42 0 0 0 8.13-33.69 80.52 80.52 0 0 1 21.19-54.52c3.3-3.6 6.91-6.9 10.8-9.88a80.62 80.62 0 0 1 49.04-16.54c4.32 0 8.64.34 12.91 1.01a184 184 0 0 1 14.56 44c-27.7-21.14-67.91-4.38-72.38 30.19-.24 1.9-.37 3.82-.37 5.74a109.03 109.03 0 0 1-22.74 66.7m68.02-97.65a30.97 30.97 0 0 1 30.95 30.96c-.02 23.85-25.85 38.73-46.5 26.79a30.98 30.98 0 0 1-15.44-25.7c0-.36 0-.73 0-1.1a30.97 30.97 0 0 1 30.99-30.95m-49.05 95.36a122.4 122.4 0 0 0 14.56-35.1c22.61 26.53 65.46 18.63 77.13-14.22a45.3 45.3 0 0 0 2.61-15.08 198.5 198.5 0 0 0-22.76-92.57 201.34 201.34 0 0 0-84.26-84.42l-.06-.28a95.14 95.14 0 0 0-31.07-50.17c80.55 21.94 144.08 85.57 165.8 166.13a233.96 233.96 0 0 1 8.1 61.3c0 .72 0 1.43-.02 2.15-.86 32.88-21.43 60.92-50.31 72.78a80.42 80.42 0 0 1-30.7 6.03 80.62 80.62 0 0 1-49.03-16.54Zm-40.13-98.1v-.02a74.33 74.33 0 0 0-32-31.97h-.03a73.57 73.57 0 0 0-33.72-8.12 80.69 80.69 0 0 1-54.58-21.17 83.3 83.3 0 0 1-9.89-10.78 80.44 80.44 0 0 1-16.56-49c0-4.26.33-8.51 1-12.72l.47-.22a184.38 184.38 0 0 1 43.55-14.45c-21.08 27.72-4.25 67.87 30.3 72.26 1.9.24 3.8.37 5.7.37 19.16-.02 37.98 5 54.58 14.54a111.22 111.22 0 0 1 32.32 28.29 92.84 92.84 0 0 1 10.8-9.48c-6.24-8-13.44-15.2-21.46-21.43a118.82 118.82 0 0 0-11.77-8.16 123.9 123.9 0 0 0-64.46-18.05c-23.83.07-38.8-25.68-26.94-46.35a30.95 30.95 0 0 1 26.94-15.55 192.02 192.02 0 0 0 .44-.02c23.82-.06 38.79 25.69 26.93 46.36a30.95 30.95 0 0 1-26.93 15.55c9.87 0 19.71 1.17 29.31 3.5 26.53-22.57 18.68-65.38-14.12-77.07A45.25 45.25 0 0 0 250.2 50a198.95 198.95 0 0 0-92.65 22.74 201.34 201.34 0 0 0-84.77 84.68 96.47 96.47 0 0 1 17.73-2.54 187.17 187.17 0 0 1 64.04-64.16 94.72 94.72 0 0 0 18.98 61.7l.16.2c-7.9 6.17-15 13.29-21.16 21.2a94.93 94.93 0 0 0-62-18.94 96.44 96.44 0 0 0-17.72 2.54 95.42 95.42 0 0 0-72.78 90C0 248.28 0 249.14 0 250c0 .86 0 1.72.03 2.57C1.38 388.15 110.78 497.89 246.3 499.96l.9.03c.86.02 1.72.02 2.58.02.86 0 1.72 0 2.58-.02C388.5 498.62 498.64 388.6 500 252.58a94.7 94.7 0 0 1-22.38 58.73c-21.78 80.79-85.6 144.55-166.46 166.3a234.68 234.68 0 0 1-59.22 8.08c-.72.02-1.43.02-2.15.02-.71 0-1.43 0-2.14-.02a81.17 81.17 0 0 1-72.86-50.26 80.04 80.04 0 0 1-6.03-30.67 80.44 80.44 0 0 1 16.57-49 118.94 118.94 0 0 1-11.78-8.16 94.72 94.72 0 0 0-18.98 61.66 187.17 187.17 0 0 1-64.03-64.15 94.92 94.92 0 0 0 72.78-28.43 94.55 94.55 0 0 0 21.14-32.98v-.02a94.1 94.1 0 0 0 6.17-33.69 59.6 59.6 0 0 1 58.48-59.51h.66A59.6 59.6 0 0 1 309.35 250a94.12 94.12 0 0 1 6.17-33.68M157.07 427a201.35 201.35 0 0 1-84.26-84.43A198.48 198.48 0 0 1 50.05 250c.02-34.85 37.77-56.6 67.93-39.15a45.26 45.26 0 0 1 11.81 9.85c3-12.39 7.9-24.23 14.56-35.1v-.01a80.62 80.62 0 0 0-49.02-16.54 80.42 80.42 0 0 0-30.7 6.02c-28.88 11.87-49.45 39.91-50.3 72.8-.03.7-.03 1.42-.03 2.13a233.98 233.98 0 0 0 8.1 61.31c21.73 80.56 85.25 144.2 165.8 166.13a95.13 95.13 0 0 1-31.06-50.17Zm-74.68-97.07c4.27.68 8.59 1.02 12.91 1.02a80.63 80.63 0 0 0 49.05-16.54 83.31 83.31 0 0 0 10.8-9.88 80.52 80.52 0 0 0 21.18-54.53 73.41 73.41 0 0 1 8.13-33.69v-.02a74.34 74.34 0 0 1 31.81-31.88l-.22-.08h-.03a94.7 94.7 0 0 1-32.82-20.94 111.23 111.23 0 0 0-28.05 32.09 109 109 0 0 0-14.56 54.52c-.02 34.84-37.74 56.6-67.9 39.17a45.41 45.41 0 0 1-4.86-3.24c2.98 15.22 7.87 30 14.56 44Zm-18.04-78.59c1.06 23.83 27.51 37.58 47.62 24.75a30.98 30.98 0 0 0 14.32-27.18c-.87-23.84-27.2-37.8-47.42-25.13a30.98 30.98 0 0 0-14.52 27.56"
      />
    </svg>
  );
}

function NeonMark({ className }: MarkProps): React.JSX.Element {
  return (
    <svg
      className={`${className} integration-mark-neon`}
      viewBox="0 0 64 64"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M63 .018v63.535L38.418 42.25v21.303H0V0l63 .018M7.723 55.838h22.972V25.325l24.583 21.724V7.729L7.723 7.716v48.123" />
    </svg>
  );
}

function NotionMark({ className }: MarkProps): React.JSX.Element {
  return (
    <svg
      className={`${className} integration-mark-notion`}
      viewBox="0 0 335 350"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
    >
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M214.7.8 21.06 15.06C5.44 16.4 0 26.6 0 38.8v211.8c0 9.52 3.4 17.65 11.55 28.52l45.52 59.06c7.48 9.51 14.27 11.55 28.55 10.86l224.88-13.57c19.02-1.36 24.46-10.19 24.46-25.12V72.07c0-7.71-3.06-9.94-12.06-16.52-.5-.36-1-.73-1.54-1.12l-61.81-43.45C244.6.12 238.48-1.24 214.7.8M90.72 68.17c-18.36 1.24-22.53 1.52-32.96-6.95L31.25 40.17c-2.7-2.72-1.35-6.11 5.44-6.79l186.16-13.57c15.63-1.36 23.78 4.08 29.9 8.83l31.93 23.08c1.36.67 4.75 4.74.67 4.74L93.1 68.01c-.82.05-1.6.1-2.37.16M69.3 308.32v-202.3c0-8.82 2.72-12.9 10.87-13.58l220.8-12.9c7.5-.67 10.89 4.08 10.89 12.9v200.94c0 8.83-1.37 16.3-13.6 16.98l-211.3 12.22c-12.22.68-17.66-3.39-17.66-14.26m208.6-191.44c1.35 6.11 0 12.22-6.13 12.9l-10.18 2.04v149.34c-8.84 4.75-17 7.47-23.79 7.47-10.87 0-13.6-3.4-21.74-13.57l-66.6-104.55v101.15l21.08 4.76c0 0 0 12.21-17 12.21l-46.87 2.72c-1.36-2.72 0-9.5 4.75-10.86l12.23-3.4V143.37L106.67 142c-1.36-6.11 2.03-14.93 11.55-15.62L168.5 123l69.3 105.9v-93.68l-17.67-2.03c-1.35-7.47 4.08-12.9 10.87-13.58l46.9-2.72"
      />
    </svg>
  );
}

function PostHogMark({ className }: MarkProps): React.JSX.Element {
  const id = useId();

  return (
    <svg className={className} viewBox="-3.17 -15 58 58" aria-hidden="true" focusable="false">
      <rect x="-3.17" y="-15" width="58" height="58" rx="12" fill="#fff" />
      <path
        fill={`url(#${id}-p6)`}
        d="M10.74 7.16 4.54.8A2.66 2.66 0 0 0 0 2.66V7.5l10.74 11.18z"
      />
      <path fill={`url(#${id}-p7)`} d="M9.19 28h1.55v-9.32L0 7.5v10.73z" />
      <path fill={`url(#${id}-p8)`} d="M0 25.41A2.6 2.6 0 0 0 2.58 28H9.2L0 18.23z" />
      <path
        fill={`url(#${id}-p3)`}
        d="M10.74 2.66v4.5l11.22 11.52V7.63L15.3.8a2.66 2.66 0 0 0-4.56 1.86"
      />
      <path fill={`url(#${id}-p4)`} d="M10.74 28h8.96l-8.96-9.32z" />
      <path fill={`url(#${id}-p5)`} d="M10.74 7.16v11.52L19.7 28h2.26v-9.32z" />
      <path
        fill={`url(#${id}-p0)`}
        d="M21.96 2.67v4.96l11.3 11.6h.02V7.75L26.63.85a2.8 2.8 0 0 0-2-.85 2.67 2.67 0 0 0-2.67 2.67"
      />
      <path fill={`url(#${id}-p1)`} d="M21.96 7.63v11.05L31.03 28h2.25v-8.75z" />
      <path fill={`url(#${id}-p2)`} d="M21.96 28h9.07l-9.07-9.32z" />
      <path
        fill="#111"
        d="M51.66 25.22A1.9 1.9 0 0 0 50 23.33l-.34-.04c-1-.13-1.94-.6-2.65-1.33L33.28 7.75V28H49a2.66 2.66 0 0 0 2.67-2.67zM39.2 23.54h-.09a1.78 1.78 0 1 1 .1 0"
      />
      <defs>
        <linearGradient
          id={`${id}-p0`}
          x1="21.96"
          x2="33.28"
          y1="9.62"
          y2="9.62"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#ffd849" />
          <stop offset=".96" stopColor="#fbae01" />
        </linearGradient>
        <linearGradient
          id={`${id}-p1`}
          x1="21.96"
          x2="33.28"
          y1="17.81"
          y2="17.81"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#ffb700" />
          <stop offset="1" stopColor="#f9aa01" />
        </linearGradient>
        <linearGradient
          id={`${id}-p2`}
          x1="21.96"
          x2="31.03"
          y1="23.34"
          y2="23.34"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#ff9500" />
          <stop offset="1" stopColor="#f8aa00" />
        </linearGradient>
        <linearGradient
          id={`${id}-p3`}
          x1="10.74"
          x2="21.96"
          y1="9.34"
          y2="9.34"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#ff651e" />
          <stop offset="1" stopColor="#e4400a" />
        </linearGradient>
        <linearGradient
          id={`${id}-p4`}
          x1="10.74"
          x2="19.7"
          y1="23.34"
          y2="23.34"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#c42c00" />
          <stop offset="1" stopColor="#d63600" />
        </linearGradient>
        <linearGradient
          id={`${id}-p5`}
          x1="10.74"
          x2="21.96"
          y1="17.58"
          y2="17.58"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#ef3c00" />
          <stop offset="1" stopColor="#d63601" />
        </linearGradient>
        <linearGradient
          id={`${id}-p6`}
          x1="0"
          x2="10.74"
          y1="9.34"
          y2="9.34"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#3f80ff" />
          <stop offset="1" stopColor="#084fe0" />
        </linearGradient>
        <linearGradient
          id={`${id}-p7`}
          x1="0"
          x2="10.74"
          y1="17.75"
          y2="17.75"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#0255ff" />
          <stop offset="1" stopColor="#0145d2" />
        </linearGradient>
        <linearGradient
          id={`${id}-p8`}
          x1="0"
          x2="9.19"
          y1="23.11"
          y2="23.11"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#0041c6" />
          <stop offset="1" stopColor="#0045d0" />
        </linearGradient>
      </defs>
    </svg>
  );
}

function ResendMark({ className }: MarkProps): React.JSX.Element {
  return (
    <svg
      className={`${className} integration-mark-resend`}
      viewBox="450 450 900 900"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M1000.46 450c174.31 0 277.97 103.67 277.97 241.28 0 137.62-103.66 241.28-277.97 241.28h-88.08L1350 1350h-309.18l-333.03-316.52c-23.85-22.01-34.85-47.7-34.86-69.72 0-31.19 22.03-58.71 64.23-70.64l171.55-45.88c65.14-17.43 110.1-67.89 110.1-133.94-.01-80.73-66.06-127.52-147.71-127.52H450V450h550.46" />
    </svg>
  );
}

function SentryMark({ className }: MarkProps): React.JSX.Element {
  return (
    <svg
      className={`${className} integration-mark-sentry`}
      viewBox="0 0 50 44"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M29 2.26a4.67 4.67 0 0 0-8 0l-6.58 11.27a32.21 32.21 0 0 1 17.75 26.66h-4.62a27.68 27.68 0 0 0-15.46-22.72L6 28a15.92 15.92 0 0 1 9.23 12.17H4.62A.76.76 0 0 1 4 39.06l2.94-5a10.74 10.74 0 0 0-3.36-1.9l-2.91 5a4.54 4.54 0 0 0 1.69 6.24 4.66 4.66 0 0 0 2.26.6h14.53a19.4 19.4 0 0 0-8-17.31l2.31-4A23.87 23.87 0 0 1 23.76 44h12.31a35.88 35.88 0 0 0-16.41-31.8l4.67-8a.77.77 0 0 1 1.05-.27c.53.29 20.29 34.77 20.66 35.17a.76.76 0 0 1-.68 1.13H40.6q.09 1.91 0 3.81h4.78A4.59 4.59 0 0 0 50 39.43a4.49 4.49 0 0 0-.62-2.28Z" />
    </svg>
  );
}

function SlackMark({ className }: MarkProps): React.JSX.Element {
  return (
    <svg className={className} viewBox="0 0 400 400" aria-hidden="true" focusable="false">
      <path
        fill="#E3066A"
        d="M84.04 252.77c0 23.13-18.9 42.02-42.02 42.02S0 275.89 0 252.77s18.9-42.02 42.02-42.02h42.02v42.02Z"
      />
      <path
        fill="#E3066A"
        d="M105.21 252.77c0-23.13 18.9-42.02 42.02-42.02s42.02 18.9 42.02 42.02v105.21c0 23.13-18.9 42.02-42.02 42.02s-42.02-18.9-42.02-42.02c0 0 0-105.21 0-105.21"
      />
      <path
        fill="#00B3FF"
        d="M147.23 84.04c-23.13 0-42.02-18.9-42.02-42.02S124.11 0 147.23 0s42.02 18.9 42.02 42.02v42.02h-42.02Z"
      />
      <path
        fill="#00B3FF"
        d="M147.23 105.21c23.13 0 42.02 18.9 42.02 42.02s-18.9 42.02-42.02 42.02H42.02C18.89 189.25 0 170.35 0 147.23s18.9-42.02 42.02-42.02c0 0 105.21 0 105.21 0Z"
      />
      <path
        fill="#41B658"
        d="M315.96 147.23c0-23.13 18.9-42.02 42.02-42.02S400 124.11 400 147.23s-18.9 42.02-42.02 42.02h-42.02v-42.02"
      />
      <path
        fill="#41B658"
        d="M294.79 147.23c0 23.13-18.9 42.02-42.02 42.02s-42.02-18.9-42.02-42.02V42.02c0-23.13 18.9-42.02 42.02-42.02s42.02 18.9 42.02 42.02v105.21Z"
      />
      <path
        fill="#FCC003"
        d="M252.77 315.96c23.13 0 42.02 18.9 42.02 42.02S275.89 400 252.77 400s-42.02-18.9-42.02-42.02v-42.02h42.02"
      />
      <path
        fill="#FCC003"
        d="M252.77 294.79c-23.13 0-42.02-18.9-42.02-42.02s18.9-42.02 42.02-42.02h105.21c23.13 0 42.02 18.9 42.02 42.02s-18.9 42.02-42.02 42.02H252.77"
      />
    </svg>
  );
}

function StripeMark({ className }: MarkProps): React.JSX.Element {
  const id = useId();

  return (
    <svg
      className={className}
      viewBox="0 0 512 512"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <g clipPath={`url(#${id}-clip)`}>
        <rect width="512" height="512" fill="#533AFD" />
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="m120 392 272-57.68V120l-272 58.36V392"
          fill="white"
        />
      </g>
      <defs>
        <clipPath id={`${id}-clip`}>
          <rect width="512" height="512" rx="64" fill="white" />
        </clipPath>
      </defs>
    </svg>
  );
}

function SupabaseMark({ className }: MarkProps): React.JSX.Element {
  const id = useId();

  return (
    <svg
      className={className}
      viewBox="0 0 109 113"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M63.708 110.284c-2.86 3.601-8.658 1.628-8.727-2.97l-1.007-67.251h45.22c8.19 0 12.758 9.46 7.665 15.874l-43.151 54.347"
        fill={`url(#${id}-paint0)`}
      />
      <path
        d="M63.708 110.284c-2.86 3.601-8.658 1.628-8.727-2.97l-1.007-67.251h45.22c8.19 0 12.758 9.46 7.665 15.874l-43.151 54.347"
        fill={`url(#${id}-paint1)`}
        fillOpacity="0.2"
      />
      <path
        d="M45.317 2.071c2.86-3.601 8.657-1.628 8.726 2.97l.442 67.251H9.83c-8.19 0-12.759-9.46-7.665-15.875L45.317 2.072"
        fill="#3ECF8E"
      />
      <defs>
        <linearGradient
          id={`${id}-paint0`}
          x1="53.9738"
          y1="54.974"
          x2="94.1635"
          y2="71.8295"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#249361" />
          <stop offset="1" stopColor="#3ECF8E" />
        </linearGradient>
        <linearGradient
          id={`${id}-paint1`}
          x1="36.1558"
          y1="30.578"
          x2="54.4844"
          y2="65.0806"
          gradientUnits="userSpaceOnUse"
        >
          <stop />
          <stop offset="1" stopOpacity="0" />
        </linearGradient>
      </defs>
    </svg>
  );
}

function VercelMark({ className }: MarkProps): React.JSX.Element {
  return (
    <svg
      className={className}
      viewBox="0 0 1155 1000"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
    >
      <path d="m577.34 0 577.35 1000H0L577.34 0" />
    </svg>
  );
}

function YCombinatorMark({ className }: MarkProps): React.JSX.Element {
  return (
    <svg className={className} viewBox="0 0 48 48" fill="none" aria-hidden="true" focusable="false">
      <path d="M47.999 48H0V0h47.999v48" fill="#FF6600" />
      <path
        d="M13.901 11.784h3.759l4.836 9.748a65.322 65.322 0 0 1 1.302 2.866c0 0 .633-1.377 1.377-2.866l4.912-9.748h3.497l-8.298 15.59v9.935h-3.162v-10.12l-8.223-15.405"
        fill="white"
      />
    </svg>
  );
}

function ClaudeMark({ className }: MarkProps): React.JSX.Element {
  return (
    <svg className={className} viewBox={CLAUDE_VIEW_BOX} aria-hidden="true" focusable="false">
      <path fill="#D97757" d={CLAUDE_PATH} />
    </svg>
  );
}

function CursorMark({ className }: MarkProps): React.JSX.Element {
  return (
    <svg
      className={className}
      viewBox="0 0 466.73 532.09"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M457.43 125.94 244.42 2.96a22.13 22.13 0 0 0-22.12 0L9.3 125.94A18.6 18.6 0 0 0 0 142.05v247.99a18.6 18.6 0 0 0 9.3 16.11l213.01 122.98a22.13 22.13 0 0 0 22.12 0l213.01-122.98a18.6 18.6 0 0 0 9.3-16.11V142.05a18.6 18.6 0 0 0-9.3-16.11h-.01m-13.38 26.05L238.42 508.15c-1.39 2.4-5.06 1.42-5.06-1.36V273.58c0-4.66-2.49-8.97-6.53-11.31L24.87 145.67c-2.4-1.39-1.42-5.06 1.36-5.06h411.26a7.6 7.6 0 0 1 6.57 11.39h-.01Z" />
    </svg>
  );
}

function VsCodeMark({ className }: MarkProps): React.JSX.Element {
  const id = useId();

  return (
    <svg
      className={className}
      viewBox="0 0 100 100"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <mask id={`${id}-mask`} maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100">
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          fill="white"
          d="M70.912 99.317a6.223 6.223 0 0 0 4.96-.19l20.589-9.907A6.25 6.25 0 0 0 100 83.587V16.413a6.25 6.25 0 0 0-3.54-5.632L75.874.874a6.226 6.226 0 0 0-7.104 1.21L29.355 38.04 12.187 25.01a4.162 4.162 0 0 0-5.318.236l-5.506 5.009a4.168 4.168 0 0 0-.004 6.162L16.247 50 1.36 63.583a4.168 4.168 0 0 0 .004 6.162l5.506 5.01a4.162 4.162 0 0 0 5.318.236l17.168-13.032L68.77 97.917a6.217 6.217 0 0 0 2.143 1.4M75.015 27.3 45.11 50l29.906 22.701V27.3"
        />
      </mask>
      <g mask={`url(#${id}-mask)`}>
        <path
          fill="#0065A9"
          d="M96.461 10.796 75.857.876a6.23 6.23 0 0 0-7.107 1.207l-67.451 61.5a4.167 4.167 0 0 0 .004 6.162l5.51 5.009a4.167 4.167 0 0 0 5.32.236l81.228-61.62c2.725-2.067 6.639-.124 6.639 3.297v-.24a6.25 6.25 0 0 0-3.539-5.63"
        />
        <path
          fill="#007ACC"
          d="m96.461 89.204-20.604 9.92a6.229 6.229 0 0 1-7.107-1.207l-67.451-61.5a4.167 4.167 0 0 1 .004-6.162l5.51-5.009a4.167 4.167 0 0 1 5.32-.236l81.228 61.62c2.725 2.067 6.639.124 6.639-3.297v.24a6.25 6.25 0 0 1-3.539 5.63"
        />
        <path
          fill="#1F9CF0"
          d="M75.858 99.126a6.232 6.232 0 0 1-7.108-1.21c2.306 2.307 6.25.674 6.25-2.588V4.672c0-3.262-3.944-4.895-6.25-2.589a6.232 6.232 0 0 1 7.108-1.21l20.6 9.908A6.25 6.25 0 0 1 100 16.413v67.174a6.25 6.25 0 0 1-3.541 5.633l-20.601 9.906"
        />
      </g>
    </svg>
  );
}

export function ProviderMark({
  provider,
  size = PROVIDER_MARK_SIZE.SLOT,
}: {
  provider: MarkProvider;
  size?: ProviderMarkSize | undefined;
}): React.JSX.Element {
  const className = MARK_CLASS[size];

  switch (provider) {
    case MARK_PROVIDER.GOOGLE:
      return <GoogleMark className={className} />;
    case MARK_PROVIDER.CLAUDE:
      return <ClaudeMark className={className} />;
    case MARK_PROVIDER.CURSOR:
      return <CursorMark className={className} />;
    case MARK_PROVIDER.GEMINI:
      return <GeminiSpark className={className} />;
    case MARK_PROVIDER.VS_CODE:
      return <VsCodeMark className={className} />;
    case MARK_PROVIDER.GOOGLE_MAPS:
      return <GoogleMapsMark className={className} />;
    case MARK_PROVIDER.GOOGLE_DOCS:
      return <GoogleDocsMark className={className} />;
    case MARK_PROVIDER.GOOGLE_SHEETS:
      return <GoogleSheetsMark className={className} />;
    case MARK_PROVIDER.GOOGLE_SLIDES:
      return <GoogleSlidesMark className={className} />;
    case MARK_PROVIDER.GOOGLE_FORMS:
      return <GoogleFormsMark className={className} />;
    case MARK_PROVIDER.GOOGLE_DRIVE:
      return <GoogleDriveMark className={className} />;
    case MARK_PROVIDER.GOOGLE_CALENDAR:
      return <GoogleCalendarMark className={className} />;
    case MARK_PROVIDER.GOOGLE_MEET:
      return <GoogleMeetMark className={className} />;
    case MARK_PROVIDER.GMAIL:
      return <GmailMark className={className} />;
    case MARK_PROVIDER.YOUTUBE:
      return <YouTubeMark className={className} />;
    case MARK_PROVIDER.X:
      return <XMark className={className} />;
    case MARK_PROVIDER.LINKEDIN:
      return <LinkedInMark className={className} />;
    case MARK_PROVIDER.EXECUTOR:
      return <ExecutorMark className={className} />;
    case MARK_PROVIDER.APPLE:
      return <AppleMark className={className} />;
    case MARK_PROVIDER.GITHUB:
      return <GitHubMark className={className} />;
    case MARK_PROVIDER.GRANOLA:
      return <GranolaMark className={className} />;
    case MARK_PROVIDER.LINEAR:
      return <LinearMark className={className} />;
    case MARK_PROVIDER.MERCURY:
      return <MercuryMark className={className} />;
    case MARK_PROVIDER.NEON:
      return <NeonMark className={className} />;
    case MARK_PROVIDER.NOTION:
      return <NotionMark className={className} />;
    case MARK_PROVIDER.POSTHOG:
      return <PostHogMark className={className} />;
    case MARK_PROVIDER.RESEND:
      return <ResendMark className={className} />;
    case MARK_PROVIDER.SENTRY:
      return <SentryMark className={className} />;
    case MARK_PROVIDER.SLACK:
      return <SlackMark className={className} />;
    case MARK_PROVIDER.STRIPE:
      return <StripeMark className={className} />;
    case MARK_PROVIDER.SUPABASE:
      return <SupabaseMark className={className} />;
    case MARK_PROVIDER.VERCEL:
      return <VercelMark className={className} />;
    case MARK_PROVIDER.YCOMBINATOR:
      return <YCombinatorMark className={className} />;
  }
}
