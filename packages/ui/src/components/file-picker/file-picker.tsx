import { type JSX, useRef } from "react";
import { REPLAY_LEFT_OUT } from "../../session-replay-marks.js";

export interface FilePickerOptions {
  accept?: string | undefined;
  multiple?: boolean;
  onFiles: (files: readonly File[]) => void;
}

export interface FilePicker {
  open: () => void;
  input: JSX.Element;
}

export function useFilePicker({
  accept,
  multiple = false,
  onFiles,
}: FilePickerOptions): FilePicker {
  const element = useRef<HTMLInputElement>(null);

  return {
    open: () => element.current?.click(),
    input: (
      <input
        ref={element}
        type="file"
        className={REPLAY_LEFT_OUT}
        accept={accept}
        multiple={multiple}
        hidden
        onChange={(event) => {
          const picked = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = "";
          onFiles(picked);
        }}
      />
    ),
  };
}
