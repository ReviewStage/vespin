import fs from "node:fs";
import { Option, Schema } from "effect";
import type { CallWindowPoint } from "./call-window-presence";

const decodePlacement = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Struct({ x: Schema.Finite, y: Schema.Finite })),
);

export class CallWindowPlacement {
  readonly #file: string;
  #latest: CallWindowPoint | undefined;
  #saving: Promise<void> | undefined;

  constructor(file: string) {
    this.#file = file;
  }

  read(): CallWindowPoint | undefined {
    if (this.#latest !== undefined) return this.#latest;
    let text: string;

    try {
      text = fs.readFileSync(this.#file, "utf8");
    } catch {
      return undefined;
    }

    return Option.getOrUndefined(decodePlacement(text));
  }

  keep(point: CallWindowPoint): void {
    this.#latest = point;
    this.#saving ??= this.#save();
  }

  async saved(): Promise<void> {
    await this.#saving;
  }

  async #save(): Promise<void> {
    let written: CallWindowPoint | undefined;

    while (written !== this.#latest) {
      written = this.#latest;

      try {
        await fs.promises.writeFile(this.#file, JSON.stringify(written));
      } catch {}
    }

    this.#saving = undefined;
  }
}
