import { createPicturePathCache } from "@repo/features/picture-chips";

const DATA_SCHEME = "data:";

export type PictureSource = {
  readonly uri: string;
  readonly headers?: Readonly<Record<string, string>>;
};

export type LiveHeaders = () => Promise<PictureSource["headers"] | undefined>;

export interface PictureDisk {
  readonly exists: (file: string) => boolean;
  readonly fileOf: (uri: string) => Promise<string | undefined>;
  readonly download: (source: PictureSource) => Promise<boolean>;
}

interface RunningRead {
  readonly file: Promise<string | undefined>;
  readonly downloads: boolean;
}

export function isDataPicture(uri: string): boolean {
  return uri.startsWith(DATA_SCHEME);
}

export function createKeptPictures(disk: PictureDisk) {
  const paths = createPicturePathCache();
  const reads = new Map<string, RunningRead>();
  let generation = 0;

  function keeper(): (uri: string, file: string) => void {
    const started = generation;

    return (uri, file) => {
      if (started === generation) paths.set(uri, file);
    };
  }

  function known(uri: string): string | undefined {
    const hit = paths.get(uri);

    if (hit === undefined) return undefined;

    if (disk.exists(hit)) return hit;
    paths.delete(uri);

    return undefined;
  }

  function shared(
    uri: string,
    downloads: boolean,
    start: () => Promise<string | undefined>,
  ): Promise<string | undefined> {
    const running = reads.get(uri);

    if (running !== undefined) return running.file;
    const started = generation;

    const file = start()
      .then((found) => {
        if (found === undefined || started !== generation || !disk.exists(found)) return undefined;
        paths.set(uri, found);

        return found;
      })
      .catch(() => undefined)
      .finally(() => {
        if (reads.get(uri)?.file === file) reads.delete(uri);
      });

    reads.set(uri, { file, downloads });

    return file;
  }

  function warm(uri: string): Promise<string | undefined> {
    if (isDataPicture(uri)) return Promise.resolve(undefined);
    const hit = known(uri);

    return hit === undefined ? shared(uri, false, () => disk.fileOf(uri)) : Promise.resolve(hit);
  }

  async function readAhead(uri: string, liveHeaders: LiveHeaders): Promise<void> {
    if (isDataPicture(uri) || reads.get(uri)?.downloads === true) return;
    const started = generation;
    const kept = await warm(uri);

    if (kept !== undefined || started !== generation) return;
    await shared(uri, true, async () => {
      const headers = await liveHeaders();

      if (headers === undefined) return undefined;

      return (await disk.download({ uri, headers })) ? disk.fileOf(uri) : undefined;
    });
  }

  function forget(): void {
    generation += 1;
    paths.clear();
    reads.clear();
  }

  return { keeper, known, warm, readAhead, forget };
}
