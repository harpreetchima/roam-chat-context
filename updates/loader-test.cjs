// Run only in a disposable desktop profile inside the platform test sandbox.
const fs = require("node:fs");
const assert = require("node:assert/strict");
const mac = process.platform === "darwin";
const { chromium } = require(mac ? "playwright-core" : "/pw");
const tag = process.argv[2];
const scenario = process.argv[3];
const home = mac ? process.env.HOME : "/home/build";
if (mac && (!/^\/private\/tmp\/rcc-[\w-]+\/home$/.test(home) ||
            process.env.T3CODE_HOME !== home + "/.t3")) throw Error("Missing isolated profile");
const state = home + "/.t3/userdata";
const managed = mac ? process.argv[5] : "/managed";
fs.mkdirSync(state, { recursive: true });
const settings = state + "/desktop-settings.json";
fs.writeFileSync(settings, JSON.stringify({ customFrontend: { directory: managed } }));
async function run(){
  const exe = mac ? process.argv[4] + '/Contents/MacOS/T3 Code (Beta)' : '/desktop/t3code';
  const child = require('node:child_process').spawn(exe,[
    '--remote-debugging-port=0','--no-sandbox','--disable-gpu',
    ...(mac ? ['--use-mock-keychain', '--disable-background-networking',
               '--user-data-dir=' + home + '/Library/Application Support/t3code-v2'] : ['--ozone-platform=x11'])
  ],{cwd:home,env:mac ? process.env : {...process.env,T3CODE_HOME:"/home/build/.t3",APPIMAGE:"/desktop/T3.AppImage"},
     stdio:['ignore','ignore','pipe']});
  let browser;
  try {
    const address = await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(new Error("Packaged shell did not open")),15000);
      child.once('exit',(code,signal)=>{
        clearTimeout(timer);
        reject(new Error('Test desktop exited: '+(signal??code)));
      });
      child.stderr.on('data',chunk=>{
        if (String(chunk).includes("FATAL:")) console.error(String(chunk).split('FATAL:')[1].slice(0,135));
        const m=/DevTools listening on (ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser\/[a-f0-9-]+)/.exec(String(chunk));
        if(m){ clearTimeout(timer); resolve(m[1]); }
      });
    });
    browser = await chromium.connectOverCDP(address);
    const profile=browser.contexts()[0];
    const win=profile.pages()[0]||await profile.waitForEvent('page',{timeout:15000});
    win.on("pageerror",err=>console.error("Isolated shell error",err.message.slice(0,140)));
    if (scenario==="fallback") {
      await win.getByRole("heading",{name:"Roam frontend unavailable"}).waitFor({timeout:18000});
      assert.equal(await win.locator("[data-roam-build]").count(),0);
      await win.waitForFunction(()=>window.desktopBridge && !window.desktopBridge.isCustomFrontend(),null,{timeout:22000});
      await win.waitForFunction(()=>document.querySelector("#root")?.childElementCount>0&&!document.querySelector("#boot-shell"));
      assert(!JSON.parse(fs.readFileSync(settings,"utf8")).customFrontend);
    } else {
      await win.waitForFunction(tag=>document.documentElement.dataset.roamVersion===tag,tag,{timeout:30000});
      const data = await win.evaluate(async()=>({
        version: (await window.desktopBridge.getUpdateState()).currentVersion,
        build:document.documentElement.dataset.roamBuild,
        custom:window.desktopBridge.isCustomFrontend(),
        assets:document.querySelectorAll('script[src^="/builds/"],link[href^="/builds/"]').length,
        css: [...document.styleSheets].some(sheet=>sheet.href?.includes("/builds/") && sheet.cssRules.length>0),
        shell: !!document.querySelector('[data-slot="sidebar-wrapper"]')
      }));
      assert.equal("v"+data.version,tag);
      console.log("Boot check",data); assert(data.custom&&data.assets>=3&&data.shell&&data.css);
      const descriptor=JSON.parse(fs.readFileSync(managed+"/versions/"+tag+".json","utf8"));
      assert.equal(data.build,descriptor[scenario==="rollback"?"previous":"current"].id);
      await win.reload();
      await win.waitForFunction(tag=>document.documentElement.dataset.roamVersion===tag,tag,{timeout:30000});
      if (mac && scenario === "normal") await require("../checks/settings.cjs")(win);
      console.log("Matched",data.version,"with",data.assets,"loaded assets");
    }
    console.log("PASS packaged",tag,scenario);
  } catch (e) {
    if (mac) {
      for (const w of browser?.contexts()[0].pages() ?? []) {
        console.error("Test window state", await w.evaluate(() => ({
          protocol: location.protocol,
          bridge: !!window.desktopBridge,
          custom: window.desktopBridge?.isCustomFrontend(),
          recovery: !!document.querySelector("main [role=alert]"),
          booting: !!document.querySelector("#boot-shell"),
          loaded: !!document.documentElement.dataset.roamBuild,
        })).catch(() => null));
      }
      throw new Error("Isolated desktop check failed: " + e.name + " " + e.message.split("\n")[0].replace(/fill.*$/, "input"));
    }
    for(const w of browser?.contexts()[0].pages()??[]){
      console.error(await w.evaluate(()=>[location.pathname,document.title,
        document.body?.innerText.slice(0,240),document.querySelector("#root")?.firstElementChild?.outerHTML.slice(0,155)]).catch(()=>null));
    }
    throw e;
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = new Promise(resolve => child.once("exit", resolve));
      child.kill(mac ? "SIGTERM" : "SIGKILL");
      const timer = setTimeout(() => child.kill("SIGKILL"), 5000);
      await exited;
      clearTimeout(timer);
    }
    await browser?.close().catch(()=>{});
  }
}
run().catch(err=>{console.error(err);process.exitCode=1});
