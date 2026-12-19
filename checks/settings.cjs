// Run in the sandboxed, disposable desktop after reload. OS policy denies
// 39548 even if a live helper exists. Redirect just our synthetic renderer.
const assert = require("node:assert/strict");

module.exports = async function checkSettings(page) {
  const { demo } = await import("../helper/roam.ts");
  const { openCatalog } = await import("../helper/catalog.ts");
  const { listenV2 } = await import("../helper/listener.ts");
  const dir = process.env.HOME;
  const keys = new Map();
  const catalog = openCatalog(dir, {
    get: async e => keys.get(e.slot),
    put: async (e, value) => keys.set(e.slot, value),
    clear: async e => keys.delete(e.slot),
  }, demo);
  let code;
  const server = await listenV2(catalog, dir, { port: 0, onCode: value => { code = value; } });
  try {
    await server.issue();
    page.setDefaultTimeout(12000);
    await page.evaluate(port => {
      const send = window.fetch.bind(window);
      window.fetch = (url, init) => send(
        typeof url === "string" && url.startsWith("http://127.0.0.1:39548/v2/")
          ? url.replace(":39548/", ":" + port + "/") : url, init);
      location.hash = "/settings/roam";
    }, server.port);
    const button = name => page.getByRole("button", { name, exact: true });
    await page.getByLabel("One-time pairing code").fill(code);
    await button("Connect Roam").click();
    await button("Add graph").click();
    await page.getByLabel("Graph name").fill("Demo");
    await page.getByLabel("API key").fill("roam-graph-token-FAKEONLY");
    await button("Test connection").click();
    await page.getByText(/Demo · Read access verified/).waitFor();
    await button("Save").click();
    await page.getByText("No projects selected", {exact:false}).waitFor();
    assert.deepEqual(catalog.list().graphs[0].scopes, []);
    assert.equal(keys.size, 1);
    console.log("PASS packaged Settings, pairing and isolated graph");
  } finally {
    await server.close();
  }
};
