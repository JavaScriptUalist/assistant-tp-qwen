# Assistant TP Qwen

Petit assistant d'étude **en français**, basé sur un modèle **Qwen**, pour aider les étudiants à démarrer leurs TP.

L'étudiant colle le sujet d'un TP ou ses notes de cours, puis clique sur **M'aider**. L'assistant renvoie :

1. un **résumé simple** du sujet ;
2. des **étapes pour démarrer**, sans donner la solution ;
3. **3 à 5 questions** pour vérifier qu'il a compris.

L'idée n'est pas de faire le travail à la place de l'étudiant, mais de l'aider à comprendre le sujet et à savoir par où commencer.

> Prototype local : rien n'est déployé. Par défaut, le serveur n'est accessible que depuis la machine locale (`127.0.0.1`).

## Captures d'écran

Page d'accueil :

![Page d'accueil](screens/00-accueil.png)

Après les améliorations (consigne plus stricte et correction orthographique), sur trois sujets fictifs :

| SQL – bibliothèque | Python – notes | Réseaux – adressage IPv4 |
|---|---|---|
| ![SQL](screens/apres/11-apres-exemple-1-sql-bibliotheque.png) | ![Python](screens/apres/12-apres-exemple-2-python-notes.png) | ![Réseaux](screens/apres/13-apres-exemple-3-reseaux-adressage.png) |

Les captures d'avant les améliorations sont dans [`screens/avant/`](screens/avant/). La comparaison avant / après est détaillée plus bas.

## Contenu du dépôt

| Fichier | Rôle |
|---|---|
| `server.mjs` | Serveur Node.js (sans dépendance) : sert la page, appelle le modèle Qwen et lance la correction orthographique |
| `prompt-systeme.txt` | Consigne en français donnée au modèle |
| `orthographe.mjs` | Correction orthographique légère des réponses (hunspell + passe de correction par Qwen, limitée aux mots proches) |
| `public/` | Interface web (`index.html`, `style.css`, `app.js`) |
| `exemples/` | 3 sujets de TP fictifs, écrits pour tester l'assistant |
| `screens/` | Captures d'écran et réponses du modèle, avant et après les améliorations |
| `scripts/capture.mjs` | Script de capture d'écran (Chrome headless), seulement pour refaire les captures |
| `scripts/bench.mjs` | Script d'essai qui appelle Ollama directement avec une consigne donnée |
| `.env.example` | Exemple de configuration (à copier en `.env` si besoin) |

## Prérequis

- Node.js 18 ou plus récent (`node -v`)
- [Ollama](https://ollama.com) et un modèle Qwen (mode local, par défaut)
- Environ 4 Go de mémoire vive libres pour Qwen3-4B
- Facultatif : `hunspell` avec le dictionnaire français, pour la correction orthographique (`sudo apt install hunspell hunspell-fr` sous Debian/Ubuntu). Sans hunspell, l'application fonctionne quand même, simplement sans cette correction.

## Lancer en local avec Ollama (mode par défaut, sans clé API)

1. Installer Ollama : voir https://ollama.com/download (Linux, macOS, Windows).

2. Démarrer Ollama s'il ne tourne pas déjà :

   ```bash
   ollama serve
   ```

3. Télécharger le modèle Qwen :

   ```bash
   ollama pull qwen3:4b
   ```

   Si `ollama pull` échoue à cause du réseau, on peut importer le fichier GGUF officiel publié par Qwen sur Hugging Face :

   ```bash
   curl -L -o Qwen3-4B-Q4_K_M.gguf https://huggingface.co/Qwen/Qwen3-4B-GGUF/resolve/main/Qwen3-4B-Q4_K_M.gguf
   printf 'FROM ./Qwen3-4B-Q4_K_M.gguf\n' > Modelfile
   ollama create qwen3-4b-local -f Modelfile
   ```

   C'est cette méthode qui a servi pour les tests : le modèle s'appelle alors `qwen3-4b-local`, le nom utilisé par défaut.

4. Lancer l'application :

   ```bash
   cd assistant-tp-qwen
   node server.mjs                               # modèle par défaut : qwen3-4b-local
   # ou, si le modèle a été téléchargé avec « ollama pull qwen3:4b » :
   OLLAMA_MODEL=qwen3:4b node server.mjs
   ```

   Sous Windows (PowerShell) : `$env:OLLAMA_MODEL="qwen3:4b"; node server.mjs`

5. Ouvrir http://127.0.0.1:3000 dans le navigateur, coller un sujet (par exemple un fichier de `exemples/`) et cliquer sur **M'aider**.

Sur un ordinateur sans carte graphique, une réponse prend environ 25 à 60 secondes avec Qwen3-4B.

## Utiliser l'API Qwen d'Alibaba Cloud Model Studio (option)

1. Créer une clé API dans la console Alibaba Cloud Model Studio.
2. Copier `.env.example` en `.env` et renseigner la clé :

   ```bash
   cp .env.example .env
   ```

   ```dotenv
   QWEN_PROVIDER=dashscope
   DASHSCOPE_API_KEY=colle_ta_cle_ici
   DASHSCOPE_MODEL=qwen-plus
   DASHSCOPE_BASE_URL=https://dashscope-intl.aliyuncs.com/compatible-mode/v1
   ```

3. Lancer `node server.mjs`.

La clé est lue uniquement par le serveur, dans la variable d'environnement `DASHSCOPE_API_KEY`. Elle n'est jamais envoyée au navigateur ni écrite dans le code. Le fichier `.env` est exclu de git par `.gitignore`.

Selon la région du compte Alibaba Cloud, l'adresse de l'API peut être différente (par exemple `https://dashscope.aliyuncs.com/compatible-mode/v1` pour Pékin) : vérifier la documentation de Model Studio.

**Ce mode n'a pas été testé** : aucune clé API Qwen n'était disponible.

## Variables d'environnement

| Variable | Défaut | Description |
|---|---|---|
| `QWEN_PROVIDER` | `ollama` | `ollama` (local) ou `dashscope` (API Alibaba Cloud) |
| `OLLAMA_URL` | `http://127.0.0.1:11434` | Adresse d'Ollama |
| `OLLAMA_MODEL` | `qwen3-4b-local` | Nom du modèle Qwen dans Ollama |
| `DASHSCOPE_API_KEY` | – | Clé API Model Studio (mode `dashscope` uniquement) |
| `DASHSCOPE_MODEL` | `qwen-plus` | Modèle Qwen de l'API |
| `DASHSCOPE_BASE_URL` | `https://dashscope-intl.aliyuncs.com/compatible-mode/v1` | Point d'accès compatible OpenAI |
| `PORT` | `3000` | Port de l'application |
| `HOST` | `127.0.0.1` | Adresse d'écoute (laisser en local) |

## Améliorations de la qualité

- **Consigne plus stricte** (`prompt-systeme.txt`) : les étapes doivent dire à l'étudiant *comment chercher*, pas *quoi répondre*. Il est interdit de donner une définition, une explication ou une justification demandée par le sujet, même entre parenthèses, ou de recopier une méthode ou une formule déjà présente dans les notes. L'assistant tutoie l'étudiant.
- **Correction orthographique légère** (`orthographe.mjs`) :
  1. hunspell repère les mots français inconnus ;
  2. les fautes d'accent sans ambiguïté sont corrigées directement (par exemple « Revise » → « Révise ») ;
  3. s'il reste des fautes, le même modèle Qwen propose une version corrigée, mais seuls les changements de mots proches sont acceptés (par exemple « étrangge » → « étrangère »). Une reformulation, un ajout ou une suppression est ignoré ;
  4. quelques corrections sûres sont appliquées (« unement » → « uniquement », « te aidera » → « t'aidera »).

  Cette passe n'a lieu que si une faute est détectée : elle ajoute alors environ 5 à 10 secondes.
- **Modèle** : Qwen3-4B est conservé. Qwen2.5-3B, aussi testé en local, donnait des réponses moins fiables (questions remplacées par « ... », mention « exemple fictif » recopiée dans le résumé, étapes répétitives).

## Comparaison avant / après

Tests faits en local avec Qwen3-4B (via Ollama, sur processeur) et les 3 sujets fictifs de `exemples/`. Toutes les réponses citées sont de vraies réponses du modèle.

| Point | Avant | Après |
|---|---|---|
| Orthographe | Fautes visibles : « clé étrangge » (capture SQL avant), et dans d'autres essais « étrangre », « unement », « Revise », « selections » | Plus de faute de ce type dans les essais après amélioration. La correction a rattrapé « étrangge » → « étrangère », « étrangue » → « étrangère », « Determine » → « Détermine », « Etudie » → « Étudie » |
| Solution donnée | SQL, étape 4 : « Le champ id_livre dans la table EMPRUNT doit faire référence à un enregistrement existant dans la table LIVRE. Cela garantit l'intégrité des données… », ce qui répond presque à la question 4 | SQL : les étapes renvoient au cours (« Recherche dans ton cours la définition d'une clé étrangère et pense à son rôle… ») sans donner l'explication, sur les 4 réponses SQL obtenues après amélioration |
| Réseaux (notes de cours) | Les étapes recopiaient la méthode des notes (« en mettant à 1 tous les bits de la partie hôte », formule « 2^(nombre de bits hôte) − 2 ») | Mieux dans certaines réponses, mais pas toujours : une réponse recopie encore la méthode et la formule |
| Temps de réponse | 36 à 77 s | 25 à 58 s |

### Limites restantes

- Quelques formulations maladroites ou fautes de grammaire que la correction ne traite pas : « des ordonnements », « Quel est le mieux façon », « Coeur de la question 2 ».
- Pour les notes de cours qui contiennent déjà la méthode, l'assistant la recopie parfois au lieu de renvoyer l'étudiant aux notes.
- Les étapes restent parfois générales (« Relis dans ton cours… »).
- Les réponses varient d'un essai à l'autre, et le nombre d'étapes ou de questions aussi (parfois 3 questions seulement).
- Le temps de réponse sur processeur (25 à 60 s) reste long pour une utilisation en classe.
- Tests faits seulement sur 3 sujets fictifs : il reste à tester avec de vrais sujets de TP de Bachelor 1 et 2 SI, et avec des étudiants.
