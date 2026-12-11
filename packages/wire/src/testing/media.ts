export function pngBytes(width: number, height: number, mark = 0): Uint8Array {
  const header = new Uint8Array(33);
  header.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(header.buffer).setUint32(16, width);
  new DataView(header.buffer).setUint32(20, height);
  header[32] = mark;

  return header;
}

function mp4Box(type: string, payload: readonly number[]): number[] {
  const size = 8 + payload.length;

  return [
    size >>> 24,
    (size >>> 16) & 0xff,
    (size >>> 8) & 0xff,
    size & 0xff,
    ...ascii(type),
    ...payload,
  ];
}

function ascii(word: string): number[] {
  return [...word].map((letter) => letter.charCodeAt(0));
}

export function mp4Bytes(width: number, height: number, mediaFirst = false): Uint8Array {
  const header = new Uint8Array(84);
  new DataView(header.buffer).setUint32(76, width * 0x10000);
  new DataView(header.buffer).setUint32(80, height * 0x10000);

  const track = mp4Box("trak", [
    ...mp4Box("tkhd", [...header]),
    ...mp4Box("stsd", mp4Box("avc1", [])),
  ]);

  const index = mp4Box("moov", track);
  const media = mp4Box("mdat", [0, 0, 0, 0]);

  return new Uint8Array([
    ...mp4Box("ftyp", ascii("isom")),
    ...(mediaFirst ? [...media, ...index] : [...index, ...media]),
  ]);
}

export function m4aBytes(): Uint8Array {
  const handler = mp4Box("hdlr", [0, 0, 0, 0, 0, 0, 0, 0, ...ascii("soun"), 0, 0, 0]);

  return new Uint8Array([
    ...mp4Box("ftyp", ascii("M4A ")),
    ...mp4Box("mdat", [0, 0, 0, 0]),
    ...mp4Box("moov", mp4Box("trak", mp4Box("mdia", handler))),
  ]);
}

export function mp4Padded(mp4: Uint8Array, byteCount: number): Uint8Array {
  const padded = new Uint8Array(byteCount);
  padded.set(mp4);
  new DataView(padded.buffer).setUint32(mp4.length, byteCount - mp4.length);
  padded.set(ascii("free"), mp4.length + 4);

  return padded;
}
