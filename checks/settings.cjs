// Run in the sandboxed, disposable desktop after reload. OS policy denies
// 39548 even if a live helper exists. Redirect just our synthetic renderer.
const assert = require("node:assert/strict");

module.exports = async function checkSettings(page) {
  const { connectGraph, demo } = await import("../helper/roam.ts");
  const { openCatalog } = await import("../helper/catalog.ts");
  const { listenV2 } = await import("../helper/listener.ts");
  const dir = require("node:path").join(process.env.HOME, ".local/state/roam-chat-context");
  require("node:fs").mkdirSync(dir, { recursive: true, mode: 0o700 });
  const keys = new Map();
  const catalog = openCatalog(dir, {
    get: async e => keys.get(e.slot),
    put: async (e, value) => keys.set(e.slot, value),
    clear: async e => keys.delete(e.slot),
  }, (name, token) => {
    if (token === "roam-graph-token-no") throw Error("rejected");
    if (token.startsWith("roam-graph-local-token-")) {
      return connectGraph(name, token, async (url, init) => {
        assert.equal(url, "http://127.0.0.1:3333/api/Demo");
        const { action } = JSON.parse(init.body);
        return Response.json({ success: true, result: action === "q" ? [] : { results: [] } });
      }, dir + "/absent.json");
    }
    return demo(name);
  });
  let code;
  let prompts = 0;
  const server = await listenV2(catalog, dir, {
    port: 0,
    onCode: value => { code = value; },
    approve: async fingerprint => {
      prompts++;
      await page.getByText(fingerprint, { exact: true }).waitFor();
      return true;
    },
  });
  try {
    page.setDefaultTimeout(12000);
    await page.evaluate(port => {
      const send = window.fetch.bind(window);
      window.roamCalls = 0;
      window.fetch = (url, init) => {
        if (typeof url === "string" && url.startsWith("http://127.0.0.1:39548/v2/")) {
          window.roamCalls++;
          return send(url.replace(":39548/", ":" + port + "/"), init);
        }
        return send(url, init);
      };
      location.hash = "/settings/roam";
    }, server.port);
    const button = name => page.getByRole("button", { name, exact: true });
    await button("Use a pairing code instead").click();
    const calls = () => page.evaluate(() => window.roamCalls);
    const before = await calls();
    await page.getByLabel("One-time pairing code").fill("example");
    await page.getByLabel("One-time pairing code").press("Enter");
    await page.getByText(/Enter the one-time code/).waitFor();
    const pairing = page.getByLabel("One-time pairing code");
    assert.equal(await pairing.inputValue(), "");
    await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "One-time pairing code");
    assert.equal(await calls(), before);
    await pairing.fill("x".repeat(43));
    await button("Connect Roam").click();
    await page.getByText(/Invalid or expired code/).waitFor();
    await button("Cancel").click();
    assert.equal(prompts, 0);
    await button("Connect this device").click();
    await button("Add graph").waitFor();
    assert.equal(prompts, 1);
    console.log("PASS packaged approval with matching fingerprint");
    await button("Add graph").click();
    const all = page.getByRole("checkbox", { name: "All local projects by default" });
    assert.equal(await all.isChecked(), true);
    await page.getByLabel("Graph name").fill("Demo");
    const input = page.getByLabel("API token", { exact: true });
    const prior = await calls();
    await input.fill("roam-graph-token-FAKEONLY");
    await page.getByText(/Roam Cloud ·/).waitFor();
    assert.equal(await calls(), prior);
    await button("Test connection").click();
    await page.getByText(/Demo · Read access verified/).waitFor();
    await button("Save").click();
    await button("Project access").waitFor();
    await page.getByText(/All local projects/).waitFor();
    const label = text => page.getByText(text, { exact: true }).first().waitFor();
    await label("Cloud");
    await button("Replace key").click();
    await input.fill("roam-graph-local-token-fixture");
    await page.getByText(/Roam Desktop ·/).waitFor();
    await button("Test connection").click();
    await page.getByRole("dialog").getByText(/Read access verified/).waitFor();
    await input.fill("invalid");
    assert.equal(await page.getByRole("dialog").getByText(/Read access verified/).count(), 0);
    await button("Cancel").click();
    assert.equal(catalog.list().graphs[0].connection, "cloud");
    await button("Replace key").click();
    await input.fill("roam-graph-token-no");
    await button("Save").click();
    await page.getByText(/Roam is unavailable/).waitFor();
    assert.equal(await input.inputValue(), "");
    assert.equal(catalog.list().graphs[0].connection, "cloud");
    assert.equal(keys.size, 1);
    await button("Cancel").click();
    for (const [token, connection] of [
      ["roam-graph-local-token-fixture", "Desktop"], ["roam-graph-token-FAKEONLY", "Cloud"],
    ]) {
      await button("Replace key").click();
      await input.fill(token);
      await button("Save").click();
      await input.waitFor({ state: "hidden" });
      await label(connection);
      assert.equal(catalog.list().graphs[0].connection, connection.toLowerCase());
    }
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
    await button("Forget this device").click();
    await page.getByRole("dialog").getByRole("button", { name: "Forget this device" }).click();
    await button("Use a pairing code instead").click();
    await server.issue();
    await page.getByLabel("One-time pairing code").fill(code);
    await button("Connect Roam").click();
    await button("Project access").waitFor();
    assert.equal(prompts, 1);
    console.log("PASS packaged Settings, pairing and local project defaults");
  } finally {
    await server.close();
  }
};
