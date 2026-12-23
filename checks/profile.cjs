// Electron origin/CORS probe in a disposable user-data directory. No T3 account is involved.
const { app, BrowserWindow, protocol } = require("electron");

const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");

const { join } = require("node:path");
const [dir, scheme, phase, port] = process.argv.slice(-4);
app.setPath("userData", join(dir, scheme));
app.disableHardwareAcceleration();
protocol.registerSchemesAsPrivileged(
  ["t3code", "t3code-dev"].map((scheme) => ({
    scheme,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
      codeCache: true,
    },
  })),
);
async function check() {
  await app.whenReady();
  const win = new BrowserWindow({
    show: false,
    webPreferences: { sandbox: true, contextIsolation: true },
  });

  {
    protocol.handle(
      scheme,
      () =>
        new Response("<!doctype html><title>Roam fixture</title>", {
          headers: {
            "Content-Type": "text/html",
            "Content-Security-Policy":
              "default-src 'self'; connect-src 'self' blob: http: https: ws: wss:",
          },
        }),
    );
    const origin = scheme + "://app";
    if (scheme === "t3code") {
      // The packaged main window installs RemoteRequestHeaders.ts. A plain
      // BrowserWindow retains the origin and misses a production-only failure.
      win.webContents.setUserAgent(
        "Mozilla/5.0 T3Code/0.1.17 Electron/" + process.versions.electron,
      );
      win.webContents.session.webRequest.onBeforeSendHeaders(
        { urls: ["http://127.0.0.1/*"] },
        (request, done) => {
          const headers = request.requestHeaders;
          if (request.webContentsId === win.webContents.id && headers.Origin === origin) {
            for (const k of Object.keys(headers)) {
              if (k.toLowerCase() === "origin" || k.toLowerCase().startsWith("sec-fetch-"))
                delete headers[k];
            }
          }
          done({ requestHeaders: headers });
        },
      );
    }
    await win.loadURL(origin + "/");
    const native = scheme === "t3code" && phase !== "restore";
    const descriptor = native ? readFileSync(join(dir, "approval.json"), "utf8") : "";
    const code = phase === "enroll" && !native ? readFileSync(join(dir, "code"), "utf8") : "";
    const input = JSON.stringify({ port, phase, code, descriptor });
    const script = readFileSync(join(dir, "transport.js"), "utf8");
    const result = await win.webContents.executeJavaScript(
      script + "\n(" + probe.toString() + ")(" + input + ")",
    );
    assert.equal(result.word, phase === "storage" ? "storage" : "Monday.");
    if (native) {
      assert.equal(result.fingerprint, readFileSync(join(dir, "fingerprint"), "utf8"));
      assert.equal(result.lostReply, phase === "enroll");
    }
    console.log("PASS profile", scheme, phase);
  }
  win.destroy();
}
async function probe({ port, phase, code, descriptor }) {
  let fingerprint;
  let lostReply = false;
  window.desktopBridge = { getLocalEnvironmentEnabled: () => true };
  const real = window.fetch;
  const token = "roam-graph-token-FAKEONLY";
  let requests = 0;
  window.fetch = (url, init) => {
    if (
      !String(url).startsWith("http://127.0.0.1:39548/v2/") ||
      init.body.includes(token) ||
      init.body.includes("Other")
    )
      throw new Error("Unsafe fixture transfer");
    requests++;
    const pending = real(url.replace(":39548/", ":" + port + "/"), init);
    // Lose the actual confirmation response after the helper commits.
    if (descriptor && !lostReply && url.endsWith("/rpc")) {
      return pending.then(async response => {
        if (!response.ok) throw new Error("Confirmation failed");
        await response.text();
        lostReply = true;
        throw new TypeError("Lost reply");
      });
    }
    return pending;
  };
  const scope = JSON.stringify(["env", "project"]);
  if (descriptor) {
    if (phase === "storage") {
      IDBObjectStore.prototype.put = () => { throw new DOMException("Full", "QuotaExceededError"); };
    }
    try {
      await connector.connect(descriptor, value => { fingerprint = value; }, AbortSignal.timeout(8000));
    } catch (error) {
      if (phase !== "storage" || error.message !== "storage") throw error;
      return { word: error.message, fingerprint, lostReply };
    }
  } else if (phase === "enroll") await connector.authorize(code);
  let state = await connector.graphTransport.manage({ action: "list" });
  if (!state.graphs.length)
    state = await connector.graphTransport.manage({
      action: "save",
      name: "Other",
      token,
      environment: "env",
      revision: state.revision,
    });
  const db = await new Promise((resolve) => {
    const r = indexedDB.open("roam-chat-context-profile", 1);
    r.onsuccess = () => resolve(r.result);
  });
  const profile = await new Promise((resolve) => {
    const r = db.transaction("identity").objectStore("identity").get("current");
    r.onsuccess = () => resolve(r.result);
  });
  db.close();
  if (profile.key.extractable !== false || JSON.stringify(localStorage).includes(token))
    throw new Error("Unexpected persistence");
  const session = { scope, graphs: state.graphs, revision: state.revision };
  const body = {
    action: "resolve",
    id: state.graphs[0].id,
    refs: [{ kind: "block", uid: "TEST-0001" }],
  };
  const before = requests;
  const [first] = await Promise.all([connector.graphTransport.read(session, body), connector.graphTransport.read(session, body)]);
  if (requests - before !== 6) throw new Error("Expected one shared session");
  const now = Date.now;
  Date.now = () => now() + 901000;
  const renewing = connector.graphTransport.read(session, body);
  queueMicrotask(() => {
    Date.now = now;
  });
  await renewing;
  if (requests - before !== 10) throw new Error("Expiry did not renew exactly once");
  const page = await connector.graphTransport.read(session, {
    action: "search", kind: "page", fragment: "Pag", id: state.graphs[0].id,
  });
  if (page.hits[0]?.title !== "Page A") throw new Error("Page search failed");
  if (phase === "restore") {
    await connector.forget();
    try {
      await connector.graphTransport.read(session, body);
      throw new Error("Session survived forget");
    } catch (err) {
      if (err.message !== "authorize") throw err;
    }
  }
  return { word: first.hits[0].text.split(" ").at(-1), fingerprint, lostReply };
}
check().then(
  () => app.quit(),
  (err) => {
    console.error(err);
    app.exit(1);
  },
);
