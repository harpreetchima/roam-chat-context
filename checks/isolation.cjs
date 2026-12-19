// The real helper and external network must be denied by the OS even with no listener.
const assert = require("node:assert/strict");
const net = require("node:net");
const fs = require("node:fs");
async function denied(host, port) {
  const result = await new Promise((resolve) => {
    const socket = net.connect(port, host);
    socket.on("error", error => resolve(error.code));
    socket.setTimeout(1000, () => { socket.destroy(); resolve("timeout"); });
    socket.on("connect", () => { socket.destroy(); resolve("connected"); });
  });
  assert.equal(result, "EPERM");
}
(async () => {
  assert(!process.env.SSH_AUTH_SOCK && !process.env.OPENAI_API_KEY);
  assert.equal(process.env.T3CODE_HOME, process.env.HOME + "/.t3");
  assert.throws(() => fs.readFileSync(__dirname + "/../README.md"), {code:"EPERM"});
  await denied("192.0.2.1", 443);
  await denied("127.0.0.1", 39548);
  console.log("PASS isolated macOS network and files");
})().catch(error => { console.error(error); process.exitCode = 1; });
