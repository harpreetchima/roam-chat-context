// Stable desktop entry. No server, Roam credentials, or account data are needed.
(() => {
  "use strict";
  const bridge = window.desktopBridge;
  const hex = /^[0-9a-f]{64}$/;
  const nightly = /^v[0-9]+\.[0-9]+\.[0-9]+-nightly\.[0-9]{8}\.[0-9]+$/;
  const prefix = "roam-chat-context:boot:";
  let tag, active, fallbackTimer, finished = false;
  const limit = (promise, ms) => Promise.race([promise, new Promise((_, reject) =>
    setTimeout(() => reject(new Error("Startup timed out")), ms))]);

  async function read(path, hash) {
    const response = await fetch(path, {cache:"no-store", credentials:"omit",
      redirect:"error", signal:AbortSignal.timeout(8000)});
    if (!response.ok) throw new Error("Missing resource");
    const bytes = await response.arrayBuffer();
    if (hash !== undefined) {
      if (!hex.test(hash)) throw new Error("Invalid digest");
      const sum = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
      if (Array.from(sum, b => b.toString(16).padStart(2,"0")).join("") !== hash)
        throw new Error("Damaged build");
    }
    return new TextDecoder().decode(bytes);
  }
  function recovery() {
    if (finished) return;
    finished = true;
    document.title = "Roam Chat Context — recovery";
    const panel = document.createElement("main");
    panel.style.cssText = "max-width:32rem;margin:15vh auto;padding:2rem;font:15px/1.5 system-ui";
    panel.innerHTML = '<h1 style="font-size:1.3rem">Roam frontend unavailable</h1>' +
      '<p role="alert"></p><button type="button">Use bundled T3 now</button> ' +
      '<button type="button">Retry</button><p>After the matching build is ready, select the managed folder again under View → Use Custom Frontend.</p>';
    document.body.replaceChildren(panel);
    const [bundled, retry] = panel.querySelectorAll("button");
    const message = panel.querySelector("p");
    message.textContent = "No working build for this desktop. Bundled T3 will open in 8 seconds. Your connections are saved.";
    async function restore() {
      clearTimeout(fallbackTimer);
      message.textContent = "Opening bundled T3…";
      try { await limit(bridge.restoreBundledFrontend(), 5000); }
      catch { message.textContent = "Choose View → Restore Bundled Frontend to continue."; }
    }
    bundled.onclick = restore;
    retry.onclick = () => {
      clearTimeout(fallbackTimer);
      try { if (tag) sessionStorage.removeItem(prefix+tag); } catch {}
      location.reload();
    };
    retry.focus();
    fallbackTimer = setTimeout(restore, 8000);
  }
  async function start() {
    const state = await limit(bridge.getUpdateState(), 5000);
    tag = "v" + String(state.currentVersion).replace(/^v/, "");
    if (!nightly.test(tag)) return recovery();
    const pointer = JSON.parse(await read("/versions/"+tag+".json"));
    if (pointer.tag !== tag || pointer.version !== 1 || !pointer.current) return recovery();
    const key = prefix+tag;
    const failed = new Set(JSON.parse(sessionStorage.getItem(key) || "[]"));
    const choices = [pointer.current, pointer.previous].filter(p => p && hex.test(p.id) && hex.test(p.manifest));
    const fail = () => {
      if (finished) return;
      if (choices.some(p => !failed.has(p.id))) {
        finished = true;
        location.reload();
      } else recovery();
    };
    for (const item of choices) {
      if (failed.has(item.id)) continue;
      active = item.id;
      failed.add(active);
      sessionStorage.setItem(key, JSON.stringify([...failed].slice(-4)));
      const root = "/builds/"+active+"/";
      let dom, main;
      try {
        const receipt = JSON.parse(await read(root+"connector.json", item.manifest));
        if (receipt.tag !== tag || receipt.id !== active || receipt.protocol !== 2 ||
            receipt.catalog !== 2 || !receipt.checks?.web || !hex.test(receipt.assets?.["entry.txt"])) throw new Error("Wrong version");
        const entry = await read(root+"entry.txt", receipt.assets["entry.txt"]);
        dom = new DOMParser().parseFromString(entry, "text/html");
        const scripts = dom.querySelectorAll("script[src]");
        main = scripts[0];
        if (scripts.length !== 1 || main.type !== "module" || !dom.getElementById("root"))
          throw new Error("Unsupported entry");
        const path = main.getAttribute("src");
        if (!path.startsWith(root+"assets/") || path.includes("..")) throw new Error("Invalid entry");
        const hash = receipt.assets[path.slice(root.length)];
        if (!hex.test(hash)) throw new Error("Missing checksum");
        await read(path, hash);
      } catch { continue; }
      if (finished) return;
      // Keep the original location and thread hash. Parsed scripts are inert.
      // Recreate the reviewed inline boot scripts, then load the one verified module.
      main.remove();
      const entryScripts = [...dom.querySelectorAll("script")];
      document.head.replaceChildren(...dom.head.childNodes);
      document.body.replaceChildren(...dom.body.childNodes);
      const ready = new MutationObserver(() => {
        const root = document.getElementById("root");
        if (!finished && root?.firstElementChild && !root.querySelector("#boot-shell") &&
            root.querySelector("[data-slot], [data-chat-composer-form], [data-sidebar], [role=dialog], [data-workspace-area]")) {
          finished = true;
          ready.disconnect();
          clearTimeout(timer);
          failed.delete(active);
          sessionStorage.setItem(key, JSON.stringify([...failed]));
          document.documentElement.dataset.roamBuild = active;
          document.documentElement.dataset.roamVersion = tag;
        }
      });
      ready.observe(document.body, {childList:true, subtree:true});
      const timer = setTimeout(() => {ready.disconnect(); fail();}, 45000);
      for (const old of entryScripts) {
        const live = document.createElement("script");
        live.textContent = old.textContent;
        old.replaceWith(live);
      }
      const module = document.createElement("script");
      module.type = "module";
      module.src = main.getAttribute("src");
      module.onerror = fail;
      document.head.append(module);
      return;
    }
    recovery();
  }
  start().catch(recovery);
})();
