// Capture d'écran de l'application en cours d'exécution avec Chrome headless (protocole DevTools).
// Usage : node scripts/capture.mjs <fichier-exemple|-> <sortie.png> [url]
import { spawn } from "node:child_process";
import fs from "node:fs";

const [exemple, sortie, url = "http://127.0.0.1:3000/"] = process.argv.slice(2);
const texte = exemple && exemple !== "-" ? fs.readFileSync(exemple, "utf8") : "";
const port = 9333 + Math.floor(Math.random() * 500);
const chrome = spawn("google-chrome", ["--headless=new", "--no-sandbox", "--disable-gpu", "--hide-scrollbars",
  "--remote-debugging-port=" + port, "--user-data-dir=/tmp/chrome-capture-" + port, "--window-size=1100,900", "about:blank"], { stdio: "ignore" });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let targets;
for (let i = 0; i < 50; i++) {
  try { targets = await (await fetch("http://127.0.0.1:" + port + "/json")).json(); if (targets.find((t) => t.type === "page")) break; } catch {}
  await sleep(200);
}
const page = targets.find((t) => t.type === "page");
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const pending = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.method === "Runtime.consoleAPICalled" || d.method === "Runtime.exceptionThrown" || d.method === "Log.entryAdded") console.log("BROWSER", JSON.stringify(d.params).slice(0,400)); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const evaluate = async (expr) => (await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;

await send("Page.enable"); await send("Runtime.enable"); await send("Log.enable");
await send("Page.navigate", { url });
await sleep(1500);
if (texte) {
  await evaluate("(() => { const t = document.getElementById('texte'); t.value = " + JSON.stringify(texte) + "; t.dispatchEvent(new Event('input')); document.getElementById('aider').click(); return true; })()");
  const t0 = Date.now();
  let state;
  while (Date.now() - t0 < 400000) {
    await sleep(1000);
    state = await evaluate("JSON.stringify({done: !document.getElementById('resultats').hidden, err: document.getElementById('erreur').hidden ? '' : document.getElementById('erreur').textContent, loading: !document.getElementById('chargement').hidden})");
    const st = JSON.parse(state);
    if (st.done || st.err) break;
  }
  console.log("état :", state, "après", ((Date.now() - t0) / 1000).toFixed(0), "s");
  const contenu = await evaluate("document.getElementById('resultats').hidden ? '' : document.getElementById('resultats').innerText");
  if (contenu) console.log(contenu);
  await sleep(1200);
}
const h = await evaluate("document.documentElement.scrollHeight");
await send("Emulation.setDeviceMetricsOverride", { width: 1100, height: Math.min(Math.max(h, 900), 4000), deviceScaleFactor: 1, mobile: false });
await evaluate("window.scrollTo(0,0)");
await sleep(400);
const shot = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true });
fs.writeFileSync(sortie, Buffer.from(shot.result.data, "base64"));
console.log("capture :", sortie);
ws.close(); chrome.kill();
process.exit(0);
