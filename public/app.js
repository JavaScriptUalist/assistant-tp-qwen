const $ = (id) => document.getElementById(id);
const texte = $("texte"), compteur = $("compteur"), erreur = $("erreur");

function majCompteur() { compteur.textContent = texte.value.length + " / 8000 caractères"; }
texte.addEventListener("input", majCompteur);

function montrerErreur(msg) { erreur.textContent = msg; erreur.hidden = !msg; }

function remplirListe(el, items) {
  el.innerHTML = "";
  for (const it of items) { const li = document.createElement("li"); li.textContent = it; el.appendChild(li); }
}

let timer = null;
async function analyser() {
  const t = texte.value.trim();
  montrerErreur("");
  if (t.length < 30) { montrerErreur("Colle d'abord un sujet de TP ou des notes de cours (au moins 30 caractères)."); return; }
  $("resultats").hidden = true;
  $("chargement").hidden = false;
  $("aider").disabled = true;
  const debut = Date.now();
  timer = setInterval(() => { $("chrono").textContent = Math.round((Date.now() - debut) / 1000) + " s"; }, 500);
  try {
    const res = await fetch("/api/analyser", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ texte: t }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.erreur || "Erreur " + res.status);
    $("resume").textContent = data.resume;
    remplirListe($("etapes"), data.etapes || []);
    remplirListe($("questions"), data.questions || []);
    $("meta").textContent = "Généré par " + data.modele + " · " + data.fournisseur + " · " + (data.dureeMs / 1000).toFixed(1) + " s";
    $("resultats").hidden = false;
    $("resultats").scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (e) {
    montrerErreur(e.message || "Une erreur est survenue.");
  } finally {
    clearInterval(timer);
    $("chrono").textContent = "";
    $("chargement").hidden = true;
    $("aider").disabled = false;
  }
}

$("aider").addEventListener("click", analyser);
$("effacer").addEventListener("click", () => { texte.value = ""; majCompteur(); montrerErreur(""); $("resultats").hidden = true; texte.focus(); });

fetch("/api/status").then((r) => r.json()).then((s) => { $("statut").textContent = "Modèle : " + s.modele + " (" + s.fournisseur + ")"; }).catch(() => {});
