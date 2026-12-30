export function bridgePeerSource(messageBytes: number): string {
  return `const MESSAGE_BYTES = ${messageBytes};
const OP = { TEXT: 1, CLOSE: 8, PING: 9, PONG: 10 };
const frameOf = (opcode, payload) => {
  const size = payload.length;
  const head = Buffer.alloc(size < 126 ? 2 : size < 65536 ? 4 : 10);
  head[0] = 0x80 | opcode;
  if (size < 126) head[1] = size;
  else if (size < 65536) { head[1] = 126; head.writeUInt16BE(size, 2); }
  else { head[1] = 127; head.writeBigUInt64BE(BigInt(size), 2); }
  return Buffer.concat([head, payload]);
};
const peerOf = (socket, heard, ended) => {
  let held = Buffer.alloc(0);
  let parts = [];
  let size = 0;
  let open = true;
  const write = (opcode, payload) => {
    if (open && socket.writable) socket.write(frameOf(opcode, payload));
  };
  const finish = () => {
    if (!open) return;
    open = false;
    ended();
  };
  const close = () => {
    write(OP.CLOSE, Buffer.alloc(0));
    finish();
    socket.end();
  };
  const take = () => {
    while (open && held.length >= 2) {
      const fin = (held[0] & 0x80) !== 0;
      const opcode = held[0] & 0x0f;
      const masked = (held[1] & 0x80) !== 0;
      let length = held[1] & 0x7f;
      let at = 2;
      if (length === 126) { if (held.length < 4) return; length = held.readUInt16BE(2); at = 4; }
      else if (length === 127) { if (held.length < 10) return; length = Number(held.readBigUInt64BE(2)); at = 10; }
      if (length > MESSAGE_BYTES) return close();
      const mask = at;
      if (masked) at += 4;
      if (held.length < at + length) return;
      const payload = Buffer.from(held.subarray(at, at + length));
      if (masked) for (let i = 0; i < payload.length; i++) payload[i] ^= held[mask + (i % 4)];
      held = held.subarray(at + length);
      if (opcode === OP.CLOSE) return close();
      if (opcode === OP.PING) { write(OP.PONG, payload); continue; }
      if (opcode === OP.PONG) continue;
      parts.push(payload);
      size += length;
      if (size > MESSAGE_BYTES) return close();
      if (!fin) continue;
      const message = Buffer.concat(parts).toString("utf8");
      parts = [];
      size = 0;
      heard(message);
    }
  };
  socket.on("data", (chunk) => {
    held = held.length === 0 ? chunk : Buffer.concat([held, chunk]);
    take();
  });
  // Note that a connection can end with no close frame, and an HTTP server's socket then stays half open, so the end of what the far side sends is its leaving.
  socket.on("end", close);
  socket.on("close", finish);
  socket.on("error", () => socket.destroy());
  const sayText = (text) => write(OP.TEXT, Buffer.from(text));
  return { say: (frame) => sayText(JSON.stringify(frame)), sayText, close };
};
const linesOf = (stream, heard) => {
  let held = "";
  stream.setEncoding("utf8");
  stream.on("data", (chunk) => {
    held += chunk;
    for (let at = held.indexOf("\\n"); at >= 0; at = held.indexOf("\\n")) {
      const line = held.slice(0, at);
      held = held.slice(at + 1);
      if (line !== "") heard(line);
    }
  });
};`;
}
