// Correction orthographique légère des réponses du modèle.
// 1) Repère avec hunspell (dictionnaire français) les mots probablement mal orthographiés.
// 2) Corrige directement les fautes d'accent quand la correction est sans ambiguïté (ex. « Revise » -> « Révise »).
// 3) S'il reste des fautes, demande au même modèle Qwen une version corrigée, puis n'accepte que les
//    changements de mots qui ressemblent à une correction orthographique (mots proches). Tout le reste
//    (reformulation, ajout, suppression) est ignoré : le contenu de la réponse ne change pas.
import { spawnSync } from "node:child_process";

const WORD_RE = /[\p{L}][\p{L}'’\-]*/gu;
const stripAccents = (s) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const escapeRe = (s) => s.replace(/[.*+?^$\x7b\x7d()|[\]\\]/g, "\\$&");

let hunspellOk = null;
export function hunspellAvailable() {
  if (hunspellOk === null) {
    const r = spawnSync("hunspell", ["-d", "fr", "-a"], { input: "test\n", encoding: "utf8", timeout: 5000 });
    hunspellOk = !r.error && r.status === 0;
  }
  return hunspellOk;
}

function hunspellCheck(lines) {
  const input = lines.map((l) => "^" + l.replace(/[\r\n]/g, " ")).join("\n") + "\n";
  const r = spawnSync("hunspell", ["-d", "fr", "-a"], { input, encoding: "utf8", timeout: 10000 });
  if (r.error || r.status !== 0) return lines.map(() => []);
  const blocks = r.stdout.split(/\r?\n/).slice(1).join("\n").split(/\n\s*\n/);
  return lines.map((_, i) => {
    const out = [];
    for (const line of (blocks[i] || "").split("\n")) {
      const m = line.match(/^[&?] (\S+) \d+ \d+: (.*)$/);
      if (m) out.push({ mot: m[1], suggestions: m[2].split(", ").map((s) => s.trim()).filter(Boolean) });
    }
    return out;
  });
}

function knownWords(words) {
  if (!words.length) return new Set();
  const r = spawnSync("hunspell", ["-d", "fr", "-l"], { input: words.join("\n") + "\n", encoding: "utf8", timeout: 10000 });
  if (r.error || r.status !== 0) return new Set();
  const bad = new Set(r.stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean));
  return new Set(words.filter((w) => !bad.has(w)));
}

function levenshtein(a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur.push(Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] !== b[j - 1] ? 1 : 0)));
    prev = cur;
  }
  return prev[b.length];
}

function isTechnical(word, sourceText) {
  if (/[A-Z]/.test(word.slice(1)) || /^[A-Z0-9_]+$/.test(word)) return true; // SQL, IPv4, EMPRUNT…
  if (/[_\d]/.test(word)) return true;
  if (sourceText && new RegExp("(^|[^\\p{L}])" + escapeRe(word) + "([^\\p{L}]|$)", "u").test(sourceText)) return true; // mot repris du sujet
  return false;
}

function replaceWord(text, from, to) {
  const re = new RegExp("(^|[^\\p{L}'’-])" + escapeRe(from) + "(?=$|[^\\p{L}'’-])", "gu");
  return text.replace(re, (_, p) => p + to);
}

// Corrige les fautes d'accent évidentes. Renvoie les textes corrigés et les fautes restantes.
function accentPass(texts, sourceText) {
  if (!hunspellAvailable()) return { texts, remaining: [], corrections: [], actif: false };
  const checked = hunspellCheck(texts);
  const corrections = [];
  const remaining = [];
  const out = texts.map((t, i) => {
    let s = t;
    for (const { mot, suggestions } of checked[i]) {
      if (mot.length < 3 || isTechnical(mot, sourceText)) continue;
      const accentOnly = suggestions.filter((g) => !/\s/.test(g) && stripAccents(g) === stripAccents(mot) && g.toLowerCase() !== mot.toLowerCase());
      // en cas de plusieurs propositions, garder celle qui ajoute le moins d'accents (ex. « Revise » -> « Révise », pas « Révisé »)
      const nAcc = (g) => [...g.normalize("NFD")].filter((ch) => /\p{M}/u.test(ch)).length;
      let distinct = [...new Set(accentOnly.map((g) => g.toLowerCase()))];
      if (distinct.length > 1) {
        const scored = distinct.map((g) => [nAcc(g), g]).sort((a, b) => a[0] - b[0]);
        if (scored[0][0] < scored[1][0]) distinct = [scored[0][1]];
      }
      if (distinct.length === 1) {
        const to = accentOnly.find((g) => g.toLowerCase() === distinct[0]);
        s = replaceWord(s, mot, to);
        corrections.push([mot, to]);
      } else {
        remaining.push(mot);
      }
    }
    return s;
  });
  return { texts: out, remaining: [...new Set(remaining)], corrections, actif: true };
}

// Aligne les mots de l'original et de la version corrigée ; n'accepte que les remplacements « proches ».
function mergeCorrection(original, corrected, sourceText, corrections) {
  const tokA = [...original.matchAll(WORD_RE)].map((m) => m[0]);
  const tokB = [...corrected.matchAll(WORD_RE)].map((m) => m[0]);
  const n = tokA.length, m = tokB.length;
  if (!n || !m || Math.abs(n - m) > 3) return original;
  const A = tokA.map(stripAccents), B = tokB.map(stripAccents);
  const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = 0; i <= n; i++) dp[i][0] = i;
  for (let j = 0; j <= m; j++) dp[0][j] = j;
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++)
    dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (A[i - 1] === B[j - 1] ? 0 : 1));
  const pairs = [];
  let i = n, j = m;
  while (i > 0 && j > 0) {
    if (dp[i][j] === dp[i - 1][j - 1] + (A[i - 1] === B[j - 1] ? 0 : 1)) { pairs.push([i - 1, j - 1]); i--; j--; }
    else if (dp[i][j] === dp[i - 1][j] + 1) i--;
    else j--;
  }
  let result = original;
  const known = knownWords([...new Set(pairs.map(([, b]) => tokB[b]))]);
  for (const [a, b] of pairs) {
    const wa = tokA[a], wb = tokB[b];
    if (wa === wb || isTechnical(wa, sourceText)) continue;
    const sa = stripAccents(wa), sb = stripAccents(wb);
    if (sa === sb) { // accents ou casse seulement
      result = replaceWord(result, wa, wb);
      corrections.push([wa, wb]);
      continue;
    }
    const d = levenshtein(sa, sb);
    const close = d <= Math.max(1, Math.floor(Math.max(sa.length, sb.length) / 4)) && Math.abs(sa.length - sb.length) <= 2;
    if (close && known.has(wb)) { result = replaceWord(result, wa, wb); corrections.push([wa, wb]); }
  }
  return result;
}

async function askCorrection(texts, callModel) {
  const numbered = texts.map((t, i) => (i + 1) + ". " + t).join("\n");
  const sys = "Tu es un correcteur de français. Corrige uniquement les fautes d'orthographe, d'accents, de grammaire et d'accord. Ne reformule pas, ne change pas le sens, n'ajoute rien, ne supprime rien, ne réponds pas au contenu. Garde les noms de tables, de colonnes, de fonctions et les mots techniques tels quels. Garde la même numérotation et le même nombre de lignes. Réponds uniquement avec les lignes corrigées.";
  const raw = await callModel(sys, numbered);
  const lines = String(raw).replace(/<think>[\s\S]*?<\/think>/g, "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const map = new Map();
  for (const l of lines) {
    const mm = l.match(/^(\d+)[.)]\s*(.*)$/);
    if (mm) map.set(Number(mm[1]), mm[2].trim());
  }
  if (map.size !== texts.length) return null;
  return texts.map((_, i) => map.get(i + 1) ?? null);
}

/**
 * answer : {resume, etapes, questions} ; sourceText : texte fourni par l'étudiant ;
 * callModel(system, user) : appel texte libre au modèle Qwen.
 */
export async function correctSpelling(answer, sourceText, callModel) {
  const texts = [answer.resume, ...answer.etapes, ...answer.questions];
  const corrections = [];
  const first = accentPass(texts, sourceText);
  let current = first.texts;
  corrections.push(...first.corrections);
  let passeModele = false;
  if (first.actif && first.remaining.length && callModel) {
    try {
      const fixed = await askCorrection(current, callModel);
      if (fixed) {
        passeModele = true;
        current = current.map((t, i) => (fixed[i] ? mergeCorrection(t, fixed[i], sourceText, corrections) : t));
        current = accentPass(current, sourceText).texts;
      }
    } catch (e) {
      console.error("[orthographe] passe de correction ignorée :", e?.message || e);
    }
  }
  // fautes connues du petit modèle que hunspell ne repère pas toujours, ou que la passe modèle ne corrige pas
  const known = { unement: "uniquement" };
  current = current.map((t) => {
    for (const [bad, good] of Object.entries(known)) {
      const re = new RegExp("(^|[^\\p{L}'’-])" + bad + "(?=$|[^\\p{L}'’-])", "giu");
      t = t.replace(re, (m, p) => { corrections.push([bad, good]); return p + (m[p.length] === m[p.length].toUpperCase() && /\p{Lu}/u.test(m[p.length]) ? good[0].toUpperCase() + good.slice(1) : good); });
    }
    return t;
  });
  current = current.map((t) => t.replace(/(?<!\p{L})ne utilisant(?!\p{L})/giu, "n'utilisant"));
  // petites corrections d'élision sûres
  current = current.map((t) => t.replace(/(?<!\p{L})te ([aeiouéèê])/giu, "t'$1").replace(/(?<!\p{L})que (il|elle|on|ils|elles)(?!\p{L})/giu, "qu'$1"));
  return {
    answer: { resume: current[0], etapes: current.slice(1, 1 + answer.etapes.length), questions: current.slice(1 + answer.etapes.length) },
    corrections,
    passeModele,
    hunspell: first.actif,
  };
}
