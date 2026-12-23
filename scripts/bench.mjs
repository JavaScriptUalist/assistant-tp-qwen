// Banc d'essai : appelle Ollama directement avec une consigne donnée et affiche les réponses.
// Usage : node scripts/bench.mjs <modele> <fichier-consigne|-> [exemples...]
import fs from "node:fs";
const [model, promptFile, ...exs] = process.argv.slice(2);
const prompt = promptFile === "-" ? null : fs.readFileSync(promptFile, "utf8");
const schema = { type: "object", properties: { resume: { type: "string" }, etapes: { type: "array", items: { type: "string" } }, questions: { type: "array", items: { type: "string" } } }, required: ["resume", "etapes", "questions"] };
const files = exs.length ? exs : fs.readdirSync("exemples").sort().map((f) => "exemples/" + f);
for (const f of files) {
  const text = fs.readFileSync(f, "utf8");
  const t0 = Date.now();
  const r = await fetch("http://127.0.0.1:11434/api/chat", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model, stream: false, think: false, format: schema, options: { temperature: 0.4, num_ctx: 8192 },
      messages: [{ role: "system", content: prompt }, { role: "user", content: "Voici le texte de l'étudiant :\n\n" + text }] }) });
  const d = await r.json();
  console.log("########", model, f, ((Date.now() - t0) / 1000).toFixed(1) + "s", "tokens:", d.eval_count, "prompt tokens:", d.prompt_eval_count);
  console.log(d.message?.content ?? JSON.stringify(d));
}
