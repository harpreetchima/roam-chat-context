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
      window.__roamPairingResponses = 0;
      window.fetch = (url, init) => send(
        typeof url === "string" && url.startsWith("http://127.0.0.1:39548/v2/")
          ? url.replace(":39548/", ":" + port + "/") : url, init);
      const redirect = window.fetch;
      window.fetch = async (url, init) => {
        const response = await redirect(url, init);
        if (typeof url === "string" && url.endsWith("/v2/rpc"))
          window.__roamPairingResponses++;
        return response;
      };
      location.hash = "/settings/roam";
    }, server.port);
    const button = name => page.getByRole("button", { name, exact: true });
    const input = page.getByLabel("One-time pairing code");
    const alert = page.getByRole("alert");
    const pairingError = async (responses) => {
      if (responses !== undefined)
        await page.waitForFunction(expected => window.__roamPairingResponses > expected, responses);
      await page.waitForFunction(() =>
        document.querySelector('[role="alert"]')?.textContent?.includes(
          "Pairing code is invalid or expired",
        ),
      );
      const recovery = await alert.textContent();
      assert.match(recovery, /\.\/roam\.sh connect/);
      assert.equal(await input.inputValue(), "");
    };
    await input.fill("example");
    await button("Connect Roam").click();
    await pairingError();

    const stale = code;
    await server.issue();
    const responses = await page.evaluate(() => window.__roamPairingResponses);
    await input.fill(stale);
    await button("Connect Roam").click();
    await pairingError(responses);

    await input.fill(code);
    await button("Connect Roam").click();
    await button("Add graph").click();
    const all = page.getByRole("checkbox", { name: "All local projects by default" });
    assert.equal(await all.isChecked(), true);
    await page.getByLabel("Graph name").fill("Demo");
    await page.getByLabel("API key").fill("roam-graph-token-FAKEONLY");
    await button("Test connection").click();
    await page.getByText(/Demo · Read access verified/).waitFor();
    await button("Save").click();
    await button("Project access").waitFor();
    await page.getByText(/All local projects/).waitFor();
    const { environment } = catalog.list().graphs[0].allProjects;
    const future = JSON.stringify([environment, "future"]);
    assert.equal(catalog.access(future).graphs.length, 1);
    assert.equal(catalog.access(JSON.stringify(["other", "future"])).graphs.length, 0);
    await button("Project access").click();
    await all.click();
    await page.getByRole("checkbox", { name: "All local projects by default", checked: false }).waitFor();
    await button("Done").click();
    await page.getByText(/No projects selected/).waitFor();
    assert.equal(catalog.access(future).graphs.length, 0);
    await button("Project access").click();
    await all.click();
    await page.getByRole("checkbox", { name: "All local projects by default", checked: true }).waitFor();
    await button("Done").click();
    await page.getByText(/All local projects/).waitFor();
    assert.equal(catalog.access(future).graphs.length, 1);
    assert.equal(keys.size, 1);
    console.log("PASS packaged Settings, pairing and local project defaults");
  } finally {
    await server.close();
  }
};
