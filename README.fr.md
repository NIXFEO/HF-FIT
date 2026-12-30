# HF Fit

**Quels modèles Hugging Face tournent sur quelle machine — et quoi de neuf ?**

HF Fit lit votre matériel (RAM, VRAM, disque, bande passante mémoire), importe les
modèles Hugging Face et calcule pour chacun : est-ce que ça rentre, à quelle
quantification, avec quelle vitesse estimée. Il surveille aussi les nouveautés et vous
alerte.

C'est une application web locale : un petit serveur Node.js et une interface React. Pas
de compte, pas de télémétrie : rien ne quitte votre machine, sauf les appels à l'API
Hugging Face.

![Catalogue HF Fit](docs/screenshot.png)

> HF Fit est un projet indépendant de Nixfeo, sans lien avec Hugging Face.
> Les vitesses sont des **estimations** calculées à partir de la bande passante mémoire,
> pas des benchmarks.

[English version](README.md)

## Démarrage

Il faut **Node.js 22** ou plus récent.

```
git clone https://github.com/NIXFEO/HF-FIT.git
cd HF-FIT
npm install
npm run build
npm start          # http://localhost:8787
```

Au premier lancement, HF Fit détecte votre machine et commence à importer le catalogue
populaire de Hugging Face. Le token Hugging Face est facultatif.

Développement, avec rechargement à chaud :

```
npm run dev        # interface http://localhost:5173 · API http://localhost:8787
```

## Pourquoi HF Fit

- **Tailles réelles des fichiers.** Les tailles GGUF, safetensors et MLX sont lues dans
  le dépôt ; les fragments (`-00001-of-0000N`) sont cumulés, les projecteurs (`mmproj`)
  et adaptateurs LoRA ignorés. `paramètres × bits` n'est qu'un repli, et il est signalé.
- **Cache KV lu dans le `config.json` du modèle**, y compris les configs imbriquées
  `text_config` et, pour un dépôt GGUF, la config de son modèle de base.
- **Une veille, pas un contrôle ponctuel.** Suivre des modèles ou des auteurs, scanner
  les nouveautés à intervalle régulier, recevoir une notification.
- **Il voit ce que vous avez déjà.** Les modèles installés avec Ollama ou LM Studio sont
  associés à leur dépôt Hugging Face et marqués *installé*.
- **Plusieurs machines côte à côte.** La vôtre est détectée ; ajoutez d'autres PC à la
  main pour comparer.
- **Une vraie interface** — fenêtres flottantes, comparaison côte à côte, thèmes clair
  et sombre — et une ligne de commande.

## Ce que fait l'app

- **Compatibilité** : chaque modèle est évalué en BF16, Q8, Q6, Q5, Q4 et Q3.
- **Verdicts** : *Tient en VRAM* · *Juste en VRAM* · *Mémoire unifiée* (Apple Silicon) ·
  *Hybride (offload)* · *CPU seulement* · *Trop gros*.
- **Vitesse** : estimation en tokens/s à partir de la bande passante mémoire et du
  nombre de paramètres actifs.
- **Disque** : taille à télécharger comparée à l'espace libre de la machine.
- **Watchlist** : suivre un modèle (`Qwen/Qwen3-8B`) ou un auteur (`Qwen`) ; alerte quand
  un nouveau dépôt apparaît ou qu'un modèle est mis à jour.
- **Nouveautés** : scan des modèles récents, seuils de likes et de téléchargements
  réglables pour filtrer le bruit.
- **Commande d'installation** : `ollama run hf.co/...`, `llama-cli -hf ...` pour un GGUF découpé en plusieurs fichiers (Ollama ne sait pas les télécharger), `mlx_lm.generate`, `hf download`.
- **Comparaison** : l'icône « comparer » sur deux modèles ouvre une fenêtre unique avec
  un tableau aligné (synthèse et variantes côte à côte) ; le plus rapide et le plus
  économe sont mis en évidence.
- **Langues** : anglais par défaut, français si votre navigateur est en français. Le
  bouton EN / FR permet de changer à tout moment.

## Plateformes

| | Détection du matériel | Notifications |
|---|---|---|
| **macOS** | RAM, mémoire unifiée Apple Silicon, CPU | oui |
| **Linux** | RAM, GPU NVIDIA via `nvidia-smi` (toutes les cartes), nom du GPU via `lspci` | oui (`notify-send`) |
| **Windows** (expérimental) | RAM, GPU NVIDIA via `nvidia-smi` (toutes les cartes) | non |

HF Fit est développé sur macOS. Linux est pris en charge ; Windows n'a pas encore été
testé sur une vraie machine. Si la détection est incomplète (VRAM d'un GPU AMD sous
Linux) ou pour un autre PC, décrivez la machine à la main dans **Réglages**, à partir
d'une liste de GPU prédéfinis ou en texte libre.

## Token Hugging Face

Le token est **recommandé** (limites d'API plus hautes, dépôts protégés) mais jamais
obligatoire. Il se saisit dans **Réglages** ; HF Fit le vérifie auprès de Hugging Face
avant de l'enregistrer dans :

```
~/.config/hf-fit/config.json   (droits 600, hors du projet)
```

Il n'est jamais écrit dans `data/store.json`, jamais renvoyé par l'API, jamais
journalisé. Un token en lecture seule suffit.

## Calcul de compatibilité

Pour chaque variante :

```
mémoire = poids + cache KV(config, contexte) + 0,6 Go de runtime
```

- **Poids** : la taille des fichiers du dépôt quand elle existe (GGUF, safetensors,
  MLX) ; un calcul `paramètres × bits` seulement pour une variante absente du dépôt,
  signalée par `*`. Un fichier bien trop petit pour le nombre de paramètres (moins de
  0,8 bit par paramètre : tête de brouillon, une seule couche, une partie d'un fichier
  découpé) est ignoré. Un adaptateur LoRA n'a pas de verdict : il tourne sur son modèle
  de base, que la fenêtre du modèle indique.
- **Cache KV** : `2 × couches × têtes_kv × dim_tête × contexte × 2 octets`, lu dans le
  `config.json` du dépôt. Sans `config.json`, un repli proportionnel au contexte est
  appliqué et l'interface l'indique par « (estimé) ».
- Le contexte est plafonné à ce que le modèle accepte.
- VRAM utilisable : 92 % de la VRAM dédiée ; sur Apple Silicon, 70 % de la RAM est
  considérée comme VRAM (mémoire unifiée), et un modèle peut occuper jusqu'à 85 % de la RAM.
  Pas de mode hybride sur Apple Silicon : VRAM et RAM sont la même mémoire. Avec
  plusieurs cartes NVIDIA, leurs VRAM s'additionnent, car Ollama et llama.cpp répartissent
  le modèle entre elles ; la carte la plus lente fixe la vitesse.
- **Vitesse** : `bande_passante / octets lus par token × rendement` (rendement différent
  pour GPU, mémoire unifiée, hybride et CPU). Pour un MoE, seuls les paramètres actifs
  comptent : lus dans le nom (`30B-A3B`), sinon calculés à partir de `config.json`
  (experts par token, taille des experts, couches denses) pour gpt-oss, Mixtral,
  DeepSeek, Llama 4, etc. Un MoE dont la taille active reste inconnue n'a pas de vitesse
  affichée. C'est une **estimation** de génération, pas un benchmark.
- **Bande passante** : lue dans une table des puces Apple (M1 à M6 ; le nombre de cœurs
  GPU distingue les deux versions d'une puce Max) et des GPU. Pour une puce ou une carte
  absente de la table, la valeur est supposée (prudente pour une puce Apple) et affichée
  avec `≈` dans la barre latérale. Pour une machine ajoutée dans les réglages, vous pouvez saisir sa vraie valeur.

### Mesurer le moteur

```
node scripts/calibrate.mjs     # lecture seule : verdicts, source des tailles et du cache KV
npm run scan -- backfill       # relit 300 fiches anciennes par passage (config.json, tailles)
```

Les fiches importées par une version plus ancienne (avant la lecture de `config.json`, ou
avant que les clés MoE soient gardées) gardent leur ancienne estimation tant qu'elles
n'ont pas été rattrapées ; relancez `backfill` jusqu'à `remaining: 0`. Les modèles les
plus téléchargés passent en premier.

## Veille automatique

Le serveur scanne toutes les `pollHours` (6 h par défaut) :

1. les modèles créés depuis le dernier scan ;
2. les mises à jour des modèles et auteurs de la watchlist.

Les nouveaux modèles au-dessus des seuils créent un événement et une notification.
Scans manuels : bouton **Scanner** ou `npm run scan -- new`.

Pour une veille sans interface ouverte :

```
npm run daemon            # scan puis boucle, notifications comprises
```

Lancement automatique à l'ouverture de session sur macOS, avec
`~/Library/LaunchAgents/com.example.hffit.plist` (choisissez votre propre label) :

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>com.example.hffit</string>
  <key>ProgramArguments</key>
  <array>
    <string>/usr/bin/env</string><string>node</string>
    <string>/CHEMIN/ABSOLU/HF-FIT/cli.mjs</string><string>daemon</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>WorkingDirectory</key><string>/CHEMIN/ABSOLU/HF-FIT</string>
  <key>StandardOutPath</key><string>/tmp/hffit.log</string>
  <key>StandardErrorPath</key><string>/tmp/hffit.err.log</string>
</dict></plist>
```

## Ligne de commande

```
npm run status            # machine, taille du catalogue, dernier scan
npm run scan -- new       # nouveautés
npm run scan -- seed      # import du catalogue populaire
npm run scan -- watch     # rafraîchit la watchlist
npm run scan -- backfill  # rattrape les fiches anciennes (300 par passage)
node cli.mjs list 30      # top des modèles compatibles sur cette machine
node cli.mjs watch add Qwen
```

## Modèles locaux (Ollama, LM Studio)

La vue **Import local** détecte les modèles déjà présents dans Ollama et LM Studio :

- API Ollama : `http://127.0.0.1:11434` (surcharge par `HFFIT_OLLAMA_URL` ou `OLLAMA_HOST`) ;
- API LM Studio : `http://127.0.0.1:1234` (surcharge par `HFFIT_LMSTUDIO_URL`) ;
- si une API est arrêtée, lecture des manifestes Ollama et des fichiers GGUF/MLX dans
  les emplacements habituels.

Un nom local n'est associé à un dépôt Hugging Face que s'il porte un identifiant
explicite ou correspond sans ambiguïté au catalogue. Une correspondance incertaine reste
locale : elle ne crée ni import ni badge. Le bouton **Importer dans le catalogue**
récupère les fiches Hugging Face (50 dépôts au plus par passage), sans télécharger les
poids et sans modifier les installations Ollama / LM Studio.

Les modèles importés affichent ensuite un badge **installé**, avec la source, le nom
local, la quantification et l'état de chargement. La variante recommandée par le moteur
peut différer de celle présente sur disque.

```
GET  /api/local/models            # inventaire (cache court)
GET  /api/local/models?refresh=1  # détection forcée
POST /api/local/import            # corps JSON : { "refresh": true }
```

## Configuration

| Variable | Défaut | Rôle |
|---|---|---|
| `PORT` | `8787` | Port HTTP |
| `HOST` | `127.0.0.1` | Adresse d'écoute |
| `HFFIT_ALLOWED_HOSTS` | — | Noms `Host` acceptés en plus, séparés par des virgules (nécessaire pour un accès réseau local avec `0.0.0.0`) |
| `HFFIT_DATA_DIR` | `./data` | Catalogue, événements et réglages (`store.json`) |
| `HFFIT_CONFIG_DIR` | `~/.config/hf-fit` | Token Hugging Face |
| `HFFIT_AUTO_SCAN` | activé | `0` désactive les scans planifiés |
| `HFFIT_BACKFILL_BATCH` | `300` | Fiches par passage de `backfill` |
| `HFFIT_OLLAMA_URL`, `OLLAMA_HOST` | `http://127.0.0.1:11434` | API Ollama |
| `OLLAMA_MODELS` | `~/.ollama/models` | Dossier des modèles Ollama |
| `HFFIT_LMSTUDIO_URL` | `http://127.0.0.1:1234` | API LM Studio |
| `HFFIT_LMSTUDIO_MODELS_DIR`, `LM_STUDIO_MODELS_DIR` | emplacements habituels | Dossier des modèles LM Studio (remplace les emplacements habituels) |

## Architecture

```
server.mjs            API HTTP + fichiers statiques (dist/)
server/store.mjs      état JSON (data/store.json) + secret (~/.config/hf-fit)
server/hardware.mjs   détection du matériel + GPU prédéfinis
server/fit.mjs        moteur de compatibilité et estimations
server/hf.mjs         client de l'API Hugging Face (liste, détails, GGUF)
server/scan.mjs       scans, événements, notifications, planification
server/local.mjs      inventaire Ollama / LM Studio et import local
server/security.mjs   politique Host (protection contre le DNS rebinding)
server/validate.mjs   validation des entrées
server/i18n.mjs       messages du serveur (en, fr)
cli.mjs               statut, scans, liste, watchlist, daemon
scripts/calibrate.mjs mesure du moteur sur le catalogue local
src/                  interface React (Vite)
public/fonts/         polices embarquées (SIL OFL 1.1)
public/brand/         logo Nixfeo (hors licence Apache)
```

`data/` est ignoré par git : le catalogue et les événements restent sur votre machine.

## Tests

```
npm test
```

Les tests utilisent `node:test`, des dossiers temporaires et un client Hugging Face
simulé : aucun appel réseau ni écriture dans votre catalogue réel. Ils couvrent la
validation des entrées, la persistance et le verrou inter-processus, les scans
(complets, partiels, en erreur, rattrapage), l'inventaire local, les protections de
l'API, la lecture des fiches Hugging Face et le moteur de compatibilité (cas tirés d'un
catalogue réel).

## Pistes pour la suite

- Alertes Telegram ou e-mail en plus des notifications système.
- Benchmarks réels (tok/s mesurés) pour remplacer les estimations.
- Coûts d'API (Bedrock, Together, Groq) à côté du coût matériel.
- Historique de popularité et suivi des dépréciations.
- Installation en une commande (`npx hf-fit`).

## Contribuer

Les issues et pull requests sont les bienvenues. Lancez `npm test` avant d'ouvrir une
pull request. Problème de sécurité : voir [SECURITY.md](SECURITY.md).

## Licence

[Apache License 2.0](LICENSE) — Copyright 2026 NIXFEO OÜ. Voir [NOTICE](NOTICE).
Le nom et le logo Nixfeo (`public/brand/`, `public/favicon.svg`) ne sont pas couverts
par la licence : un fork doit les retirer ou les remplacer. Les polices embarquées
(Archivo Black, Inter, Space Mono) sont sous SIL Open Font License 1.1, voir
`public/fonts/`.

Fait par [Nixfeo](https://nixfeo.com).
