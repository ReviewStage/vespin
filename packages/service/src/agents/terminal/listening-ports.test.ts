import { expect, it } from "vitest";
import { listeningPortsOf } from "./listening-ports.js";

const TABLE = [
  "  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode",
  "   0: 00000000:32C8 00000000:0000 0A 00000000:00000000 00:00000000 00000000     0        0 6372 1",
  "   1: 00000000:5BA0 00000000:0000 0A 00000000:00000000 00:00000000 00000000     0        0 2218 1",
  "   2: 00000000:1004 00000000:0000 0A 00000000:00000000 00:00000000 00000000  1001        0 7001 1",
  "   3: 00000000:24BA 00000000:0000 0A 00000000:00000000 00:00000000 00000000  1001        0 7002 1",
].join("\n");

const LISTENERS = [
  JSON.stringify({
    inode: "6372",
    command: ["/usr/bin/docker-proxy", "-host-port", "13000"],
    listener: ["/usr/bin/docker-proxy", "-host-port", "13000"],
    container: "quilt-web",
  }),
  JSON.stringify({ inode: "2218", command: ["/usr/sbin/sshd"], listener: ["/usr/sbin/sshd"] }),
  JSON.stringify({
    inode: "7001",
    command: ["python3", "-m", "http.server"],
    listener: ["python3", "-m", "http.server"],
  }),
].join("\n");

it("lists a root port only when Docker publishes it, named for its container, and never its own desktop bridge", () => {
  const stdout = `${TABLE}\nvespin-listeners\n${LISTENERS}\n`;

  expect(listeningPortsOf({ exitCode: 0, stdout, stderr: "" })).toEqual({
    ports: [4100, 13000],
    labels: [
      { port: 4100, label: "http.server" },
      { port: 13000, label: "quilt-web" },
    ],
  });
});
