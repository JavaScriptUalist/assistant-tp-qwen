// Assistant TP Qwen — petit serveur Node.js sans dépendance.
// La clé API (si l'API Alibaba Cloud est utilisée) est lue dans une variable
// d'environnement et ne quitte jamais le serveur.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { correctSpelling } from "./orthographe.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Charge .env s'il existe (fichier local, jamais versionné).
function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m || line.trim().startsWith("#")) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (!(m[1] in process.env)) process.env[m[1]] = v;
  }
}
loadEnv(path.join(__dirname, ".env"));

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || "127.0.0.1";
const PROVIDER = (process.env.QWEN_PROVIDER || "ollama").toLowerCase(); // "ollama" ou "dashscope"
const OLLAMA_URL = (process.env.OLLAMA_URL || "http://127.0.0.1:11434").replace(/\/$/, "");
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || "qwen3-4b-local";
const DASHSCOPE_BASE_URL = (process.env.DASHSCOPE_BASE_URL || "https://dashscope-intl.aliyuncs.com/compatible-mode/v1").replace(/\/$/, "");
const DASHSCOPE_MODEL = process.env.DASHSCOPE_MODEL || "qwen-plus";
const MAX_CHARS = 8000;
const MIN_CHARS = 30;

const SYSTEM_PROMPT = fs.readFileSync(path.join(__dirname, "prompt-systeme.txt"), "utf8").trim();

const JSON_SCHEMA = {
  type: "object",
  properties: {
    resume: { type: "string" },
    etapes: { type: "array", items: { type: "string" } },
    questions: { type: "array", items: { type: "string" } },
  },
  required: ["resume", "etapes", "questions"],
};

function modelLabel() {
  return PROVIDER === "dashscope"
    ? { fournisseur: "Alibaba Cloud Model Studio (API Qwen)", modele: DASHSCOPE_MODEL }
    : { fournisseur: "Ollama (modèle Qwen en local)", modele: OLLAMA_MODEL };
}

async function ollamaChat(messages, extra = {}) {
  const res = await fetch(OLLAMA_URL + "/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: OLLAMA_MODEL,
      stream: false,
      think: false,
      options: { temperature: 0.4, num_ctx: 8192 },
      messages,
      ...extra,
    }),
    signal: AbortSignal.timeout(300000),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw Object.assign(new Error("Ollama a répondu " + res.status + " " + body.slice(0, 300)), { status: 502 });
  }
  const data = await res.json();
  return data?.message?.content ?? "";
}

async function callOllama(text) {
  return ollamaChat(
    [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: "Voici le texte de l'étudiant :\n\n" + text },
    ],
    { format: JSON_SCHEMA },
  );
}

// Appel texte libre (passe de correction orthographique), avec le même modèle Qwen.
async function freeTextCall(system, user) {
  const messages = [{ role: "system", content: system }, { role: "user", content: user }];
  if (PROVIDER === "dashscope") return callDashScopeMessages(messages);
  return ollamaChat(messages, { options: { temperature: 0, num_ctx: 8192 } });
}

async function callDashScope(text) {
  return callDashScopeMessages([
    { role: "system", content: SYSTEM_PROMPT },
    { role: "user", content: "Voici le texte de l'étudiant :\n\n" + text },
  ], { response_format: { type: "json_object" } });
}

async function callDashScopeMessages(messages, extra = {}) {
  const key = process.env.DASHSCOPE_API_KEY;
  if (!key) throw Object.assign(new Error("La variable DASHSCOPE_API_KEY n'est pas définie sur le serveur."), { status: 503 });
  const res = await fetch(DASHSCOPE_BASE_URL + "/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + key },
    body: JSON.stringify({
      model: DASHSCOPE_MODEL,
      temperature: 0.4,
      messages,
      ...extra,
    }),
    signal: AbortSignal.timeout(120000),
  });
  if (!res.ok) {
    // On ne renvoie jamais la clé ; le message d'erreur du fournisseur est tronqué.
    const body = (await res.text().catch(() => "")).replaceAll(key, "***");
    throw Object.assign(new Error("L'API Qwen a répondu " + res.status + " " + body.slice(0, 300)), { status: 502 });
  }
  const data = await res.json();
  return data?.choices?.[0]?.message?.content ?? "";
}

function parseModelJson(raw) {
  let s = String(raw).trim();
  s = s.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
  s = s.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "").trim();
  const start = s.indexOf("{");
  const end = s.lastIndexOf("}");
  if (start === -1 || end === -1) throw new Error("Le modèle n'a pas renvoyé de JSON.");
  const obj = JSON.parse(s.slice(start, end + 1));
  const toList = (v) => (Array.isArray(v) ? v : typeof v === "string" ? v.split(/\n+/) : [])
    .map((x) => String(typeof x === "object" && x ? (x.etape ?? x.texte ?? x.question ?? JSON.stringify(x)) : x).replace(/^\s*(?:\d+[.)]|[-*•])\s*/, "").trim())
    .filter(Boolean);
  const out = { resume: String(obj.resume ?? "").trim(), etapes: toList(obj.etapes), questions: toList(obj.questions).slice(0, 5) };
  if (!out.resume || out.etapes.length === 0) throw new Error("La réponse du modèle est incomplète.");
  return out;
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(body);
}

const MIME = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".svg": "image/svg+xml", ".json": "application/json; charset=utf-8" };

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (req.method === "GET" && url.pathname === "/api/status") {
    return sendJson(res, 200, { ...modelLabel(), fournisseurId: PROVIDER, cleApiConfiguree: PROVIDER === "dashscope" ? Boolean(process.env.DASHSCOPE_API_KEY) : undefined });
  }
  if (req.method === "POST" && url.pathname === "/api/analyser") {
    let body = "";
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 100000) return sendJson(res, 413, { erreur: "Texte trop long." });
    }
    let texte = "";
    try { texte = String(JSON.parse(body || "{}").texte ?? "").trim(); } catch { return sendJson(res, 400, { erreur: "Requête invalide." }); }
    if (texte.length < MIN_CHARS) return sendJson(res, 400, { erreur: "Colle un sujet de TP ou des notes de cours (au moins " + MIN_CHARS + " caractères)." });
    if (texte.length > MAX_CHARS) return sendJson(res, 400, { erreur: "Le texte dépasse " + MAX_CHARS + " caractères. Colle seulement la partie utile." });
    const t0 = Date.now();
    try {
      const raw = PROVIDER === "dashscope" ? await callDashScope(texte) : await callOllama(texte);
      const parsed = parseModelJson(raw);
      const spelling = await correctSpelling(parsed, texte, freeTextCall);
      if (spelling.corrections.length) console.log("[orthographe]", JSON.stringify(spelling.corrections));
      return sendJson(res, 200, { ...spelling.answer, ...modelLabel(), dureeMs: Date.now() - t0, correctionsOrthographe: spelling.corrections.length });
    } catch (e) {
      const cause = e?.cause?.code || e?.name || "";
      let msg = e.message || "Erreur inconnue.";
      if (cause === "ECONNREFUSED") msg = PROVIDER === "dashscope" ? "Impossible de joindre l'API Qwen." : "Impossible de joindre Ollama sur " + OLLAMA_URL + ". Vérifie qu'Ollama est démarré.";
      if (cause === "TimeoutError") msg = "Le modèle a mis trop de temps à répondre. Réessaie avec un texte plus court.";
      console.error("[analyser]", msg);
      return sendJson(res, e.status || 502, { erreur: msg });
    }
  }
  if (req.method === "GET") {
    const rel = url.pathname === "/" ? "index.html" : url.pathname.replace(/^\/+/, "");
    const file = path.join(__dirname, "public", rel);
    if (file.startsWith(path.join(__dirname, "public")) && fs.existsSync(file) && fs.statSync(file).isFile()) {
      res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream" });
      return fs.createReadStream(file).pipe(res);
    }
  }
  sendJson(res, 404, { erreur: "Introuvable" });
});

server.listen(PORT, HOST, () => {
  const m = modelLabel();
  console.log("Assistant TP Qwen : http://" + HOST + ":" + PORT + "  (" + m.fournisseur + ", modèle " + m.modele + ")");
});
