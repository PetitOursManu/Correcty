<p align="center">
  <img src="docs/logo.png" width="128" height="128" alt="Logo de Correcty : un C blanc et une coche verte sur fond bleu marine">
</p>

# Correcty

Correcteur et assistant de rédaction **en français**, auto-hébergé, pensé pour relire les textes de communication d'une association ou d'un établissement : publications sur les réseaux sociaux, articles de magazine, documents internes.

- **Orthographe, grammaire, ponctuation, typographie** : moteur [LanguageTool](https://languagetool.org) open source, exécuté sur votre serveur.
- **Reformulation et suggestions de style** : un LLM au choix (OpenRouter, service compatible OpenAI comme Ollama ou Mistral, ou Anthropic), facultatif.
- **Sans état** : aucune base de données, aucun texte enregistré, aucun texte dans les journaux.

---

## Sommaire

1. [Fonctionnalités](#fonctionnalités)
2. [Architecture](#architecture)
3. [Démarrage en local](#démarrage-en-local)
4. [Configuration](#configuration)
5. [Choisir un fournisseur LLM](#choisir-un-fournisseur-llm)
6. [Déploiement sur Coolify](#déploiement-sur-coolify)
7. [Activer les n-grammes](#activer-les-n-grammes)
8. [Extension navigateur (Edge, Chrome, Opera, Firefox)](#extension-navigateur-edge-chrome-opera-firefox)
9. [Complément Office (Word, Outlook)](#complément-office-word-outlook)
10. [Sécurité](#sécurité)
11. [Confidentialité : quelles données partent où ?](#confidentialité--quelles-données-partent-où-)
12. [API](#api)
13. [Développement et tests](#développement-et-tests)
14. [Maintenance et dépannage](#maintenance-et-dépannage)
15. [Licences](#licences)

---

## Fonctionnalités

| Fonction | Description |
|---|---|
| Relecture automatique | À chaque pause de frappe (700 ms), les fautes sont soulignées : orthographe (rouge, ondulé), grammaire (bleu, ondulé), ponctuation/typographie (vert, pointillé), style (violet, tirets), avec un léger fond de la même couleur. |
| Panneau de suggestions | Une carte par erreur avec **Accepter** (et les autres propositions) ou **Ignorer**. Cliquer sur un mot souligné affiche son explication. |
| Relecture IA | À la demande, le LLM signale les **fautes d'accord** que LanguageTool rate (sujet éloigné, relatives, sujets coordonnés…) ainsi que les répétitions, phrases trop longues et tons inadaptés. Si une suggestion chevauche une faute LanguageTool, c'est la faute LanguageTool qui est gardée. Sur un jeu de test de 15 fautes d'accord, LanguageTool seul en trouve 12, et 15 avec la relecture IA, sans fausse alerte sur les phrases correctes. |
| Reformuler | Six modes : **Corriger**, **Plus clair**, **FALC** (Facile à Lire et à Comprendre), **Formel**, **Amical**, **Concis**. Vue avant/après avec diff coloré, puis **Remplacer le texte**. |
| Garde-fou | Si un chiffre de l'original (date, heure, montant, téléphone) disparaît de la reformulation, un avertissement s'affiche. |
| Mode dégradé | Sans LLM (désactivé, mal configuré ou en panne), la correction orthographique continue de fonctionner et l'interface le signale. |
| Accessibilité | Navigation clavier, labels, contrastes AA, soulignements distingués par la couleur **et** le style, annonces pour lecteurs d'écran. |

---

## Architecture

```
                 Internet
                    │ HTTPS
          ┌─────────▼─────────┐
          │  Traefik (Coolify) │
          └─────────┬─────────┘
                    │ réseau Docker, port 3000
┌───────────────────▼────────────────────┐
│ app : Node.js 24 + Express (TypeScript)│
│  - API /api/*                          │
│  - frontend React compilé (Vite)       │──── HTTPS ───▶ fournisseur LLM (facultatif)
└───────────────────┬────────────────────┘
                    │ http://languagetool:8010 (réseau interne)
┌───────────────────▼────────────────────┐
│ languagetool : erikvl87/languagetool   │  aucun port publié
└────────────────────────────────────────┘
```

```
correcty/
├── docker-compose.yml            # production (Coolify) : aucun port publié
├── docker-compose.override.yml   # local uniquement : ports sur 127.0.0.1
├── Dockerfile                    # build multi-stage → image node:24-alpine, utilisateur non-root
├── .env.example
├── server/                       # API Express
│   ├── src/
│   │   ├── app.ts                # helmet, CORS, rate limit, auth, routes
│   │   ├── config.ts             # variables d'environnement validées (zod)
│   │   ├── routes/               # health, config, check, rewrite, analyze
│   │   ├── services/
│   │   │   ├── languagetool.ts   # client HTTP avec timeout
│   │   │   └── llm/              # interface commune + adaptateurs + prompts
│   │   └── lib/                  # normalisation, dédoublonnage, diff, localisation
│   └── test/                     # Vitest (mocks LanguageTool et LLM)
└── web/                          # React + Vite + Tailwind
    ├── src/components/           # éditeur, suggestions, reformulation, à propos
    ├── src/lib/offsets.ts        # recalcul des positions après chaque modification
    └── test/
```

---

## Démarrage en local

Prérequis : Docker avec Docker Compose v2.

```bash
cp .env.example .env
```

Éditez `.env` et renseignez **au minimum** `APP_ACCESS_TOKEN` :

```bash
# Générer un token aléatoire (l'une ou l'autre commande)
openssl rand -base64 32
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

Puis :

```bash
docker compose up -d --build
```

- Le premier démarrage de LanguageTool prend 20 à 60 secondes ; l'application attend qu'il soit prêt.
- Ouvrez **http://localhost:3000** et saisissez le token.
- Si le port 3000 est déjà pris : `CORRECTY_LOCAL_PORT=3200 docker compose up -d`.

`docker compose up` charge automatiquement `docker-compose.override.yml`, qui publie l'application et LanguageTool **sur 127.0.0.1 uniquement**. Ce fichier n'est jamais utilisé en production.

Vérification rapide :

```bash
curl http://localhost:3000/api/health

curl -X POST http://localhost:3000/api/check \
  -H "Authorization: Bearer VOTRE_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"text": "Je suis aller au marché hier"}'
```

> Sous Windows (Git Bash ou PowerShell), les accents passés en ligne de commande à `curl` peuvent être mal encodés et produire de fausses fautes. Placez le JSON dans un fichier UTF-8 et utilisez `--data-binary @fichier.json`.

---

## Configuration

Toutes les variables sont dans [.env.example](.env.example). Sur Coolify, elles apparaissent automatiquement dans l'onglet **Environment Variables**.

| Variable | Défaut | Rôle |
|---|---|---|
| `APP_ACCESS_TOKEN` | *(obligatoire)* | Token d'accès à l'interface, à l'API et à l'extension (16 caractères minimum, 32+ conseillés). Plusieurs tokens possibles, séparés par des virgules (ex. un token temporaire pour les relecteurs des boutiques, à retirer ensuite). L'application refuse de démarrer sans token valide. |
| `LANGUAGETOOL_URL` | `http://languagetool:8010` | Adresse interne de LanguageTool. |
| `LANGUAGETOOL_TIMEOUT_MS` | `15000` | Délai maximal d'une vérification. |
| `MAX_TEXT_LENGTH` | `10000` | Nombre maximal de caractères par texte. |
| `RATE_LIMIT_PER_MINUTE` | `30` | Requêtes **IA** (Relecture IA, Reformuler) par minute et par poste. |
| `CHECK_RATE_LIMIT_PER_MINUTE` | `120` | Corrections **sans IA** par minute et par poste (l'extension corrige pendant la frappe). |
| `AUTH_FAILURES_PER_15_MIN` | `100` | Échecs d'authentification tolérés par IP sur 15 min (anti brute-force) ; au-delà, l'IP est bloquée 15 min. |
| `CORS_ORIGINS` | *(vide)* | Origines autorisées à appeler l'API depuis un autre domaine, séparées par des virgules. Vide = même origine uniquement (recommandé). |
| `PUBLIC_URL` | *(vide)* | Adresse publique du serveur (ex. `https://correcty.example.org`), écrite dans le manifeste du [complément Office](#complément-office-word-outlook). Vide = adresse utilisée pour télécharger le manifeste (suffit derrière Traefik). |
| `CORS_PANNEAU_OFFICE` | `https://petitoursmanu.github.io` | Origine du [panneau Office publié](#version-publiée-du-panneau-github-pages-microsoft-marketplace), autorisée à appeler l'API (le token reste exigé). Vide = refusé. |
| `TRUST_PROXY` | `1` | Nombre de proxys devant l'application (Traefik = 1). Voir [Sécurité](#sécurité). |
| `ENABLE_LLM` | `false` | Active la reformulation et les suggestions de style. |
| `LLM_PROVIDER` | `openrouter` | `openrouter`, `openai-compatible` ou `anthropic`. |
| `LLM_API_KEY` | *(vide)* | Clé du fournisseur (facultative pour un serveur local type Ollama). |
| `LLM_MODEL` | *(vide)* | Identifiant du modèle chez le fournisseur. **Obligatoire, aucun modèle n'est codé en dur.** |
| `LLM_BASE_URL` | *(vide)* | URL de l'API. Obligatoire pour `openai-compatible`. |
| `LLM_TIMEOUT_MS` | `60000` | Délai maximal d'un appel au LLM. |
| `LLM_MAX_TOKENS` | `16000` | Plafond de tokens générés par réponse. |
| `LLM_EFFORT` | *(vide)* | Raisonnement du modèle : `none` (coupé), `low` à `max`, transmis seulement si renseigné. `none` accélère fortement les modèles qui raisonnent longuement ; avec `anthropic`, il équivaut à `low`. |
| `OPENROUTER_DATA_COLLECTION` | `deny` | OpenRouter : `deny` n'utilise que les fournisseurs qui ne conservent pas les textes. |

Si `ENABLE_LLM=true` mais que la configuration LLM est incomplète (pas de modèle, pas de clé…), l'application **démarre quand même** en correction seule, l'indique dans l'interface et dans `/api/health`.

---

## Choisir un fournisseur LLM

### OpenRouter (accès à de nombreux modèles avec une seule clé) : configuration recommandée

```env
ENABLE_LLM=true
LLM_PROVIDER=openrouter
LLM_API_KEY=sk-or-v1-...
LLM_MODEL=deepseek/deepseek-v4.1-flash
LLM_EFFORT=none
OPENROUTER_DATA_COLLECTION=deny
```

Conseil : créez une clé dédiée à Correcty avec un **plafond de crédit** dans le tableau de bord OpenRouter.

#### Quel modèle ? Mesures sur les cas de Correcty (novembre 2026)

Relecture IA d'un texte de 20 phrases (15 fautes d'accord, 5 phrases correctes), correction d'un paragraphe et passage en FALC d'une annonce, via OpenRouter, avec les prompts de Correcty :

| Modèle (`LLM_MODEL`) | `LLM_EFFORT` | Relecture IA | Corriger | FALC | Remarques |
|---|---|---|---|---|---|
| `deepseek/deepseek-v4.1-flash` | `none` | **≈ 3 s** | **≈ 0,6 s** | **≈ 0,7 s** | 15/15 accords, 0 fausse alerte ; FALC correct mais peu pédagogique |
| `openai/gpt-6.1-terra` | `low` | ≈ 5 à 7 s | ≈ 1,2 s | ≈ 2 s | Très fidèle, bon FALC |
| `anthropic/claude-haiku-5.5` | *(vide)* | ≈ 13 à 16 s | ≈ 1 s | ≈ 4 s | Meilleur FALC (explique les mots difficiles) ; trouve 0/3 accords difficiles sans raisonnement |
| `openai/gpt-6-luna` | *(vide)* | ≈ 17 s | ≈ 2 s | ≈ 6 s | FALC faible |
| `deepseek/deepseek-v4.1-flash` | *(vide)* | ≈ 35 s | – | – | ~10 000 tokens de raisonnement caché pour cette tâche |
| `mistralai/mistral-small-2603` | *(vide)* | ≈ 5 s | ≈ 0,9 s | ≈ 1,3 s | A ajouté du contenu inventé en FALC : déconseillé |

La lenteur de certains modèles ne vient pas de la lecture ni de l'écriture (300 à 400 tokens/s), mais de leur **raisonnement caché** avant la réponse : `LLM_EFFORT=none` le coupe. Les latences varient selon la charge des hébergeurs ; refaites un essai après tout changement de modèle.

### Modèle auto-hébergé (Ollama, vLLM, LocalAI…) : aucun texte ne quitte le serveur

```env
ENABLE_LLM=true
LLM_PROVIDER=openai-compatible
LLM_BASE_URL=http://ollama:11434/v1
LLM_MODEL=mistral-small
LLM_API_KEY=
```

Ajoutez alors un service `ollama` dans le compose (sur le même réseau). Prévoyez la RAM ou le GPU nécessaires au modèle choisi.

### Anthropic (Claude en direct)

```env
ENABLE_LLM=true
LLM_PROVIDER=anthropic
LLM_API_KEY=sk-ant-...
LLM_MODEL=claude-opus-5-5
LLM_EFFORT=low
```

Sur les modèles récents (Opus 5.5, Sonnet 5.5…), Correcty active le **repli automatique côté serveur** d'Anthropic. Si le filtre de sécurité refuse un texte par erreur, la requête est relancée sur un autre modèle au lieu d'échouer.

### Sans LLM

```env
ENABLE_LLM=false
```

Correction orthographique et grammaticale uniquement ; aucun texte n'est envoyé à l'extérieur.

---

## Déploiement sur Coolify

1. **Nouvelle ressource** → depuis votre dépôt Git → type de build **Docker Compose**.
   - *Docker Compose Location* : `/docker-compose.yml`
2. **Domaine** : dans la configuration du service **app**, champ *Domains* :
   ```
   https://correcty.example.org:3000
   ```
   Le suffixe `:3000` indique à Coolify le port **interne** du conteneur vers lequel Traefik doit router ; il n'ouvre aucun port public.
   Ne mettez **aucun domaine** sur le service `languagetool`.
3. **Variables d'environnement** (onglet *Environment Variables*) : au minimum `APP_ACCESS_TOKEN` ; pour l'IA, `ENABLE_LLM=true`, `LLM_PROVIDER`, `LLM_API_KEY`, `LLM_MODEL`. Si votre version de Coolify permet de verrouiller une variable (masquer sa valeur), faites-le pour le token et la clé.
4. **Déployer**. Le premier déploiement prend quelques minutes (image LanguageTool d'environ 1,2 Go une fois décompressée, puis build de l'application). L'application démarre quand LanguageTool est prêt (healthcheck).
5. **Vérifier** : `https://correcty.example.org/api/health` doit renvoyer `"status":"ok"`.

Ressources conseillées : 2 Go de RAM libres pour LanguageTool (JVM limitée à 1 Go + mémoire native), 4 Go avec les n-grammes.

### Mises à jour

Un nouveau déploiement depuis Coolify reconstruit l'image. LanguageTool est **épinglé** sur une version précise (`erikvl87/languagetool:6.8-dockerupdate-1`) ; pour le mettre à jour, changez le tag dans `docker-compose.yml` après avoir vérifié les [tags disponibles](https://hub.docker.com/r/erikvl87/languagetool/tags), testez en local, puis redéployez.

---

## Activer les n-grammes

Les n-grammes permettent à LanguageTool de détecter davantage de **confusions de mots** (homophones, mots mal choisis selon le contexte). C'est facultatif et coûteux en disque et en mémoire.

1. Téléchargez le jeu de données français (`ngrams-fr-*.zip`, plusieurs Go) depuis
   <https://languagetool.org/download/ngram-data/>
2. Décompressez-le dans un dossier `ngrams/` à côté de `docker-compose.yml`, pour obtenir `ngrams/fr/1grams`, `ngrams/fr/2grams`, `ngrams/fr/3grams`.
   - **Sur Coolify** : les chemins relatifs sont créés dans le dossier de l'application sur le serveur (en général `/data/coolify/applications/<uuid>/`). Vérifiez le chemin exact dans l'onglet *Persistent Storage*, puis décompressez l'archive à cet endroit en SSH.
3. Dans `docker-compose.yml`, service `languagetool` :
   - décommentez `langtool_languageModel: /ngrams` et le bloc `volumes:` ;
   - passez `Java_Xmx` à `2g`.
4. Redéployez. Un disque SSD est fortement recommandé (lectures aléatoires intensives).

---

## Extension navigateur (Edge, Chrome, Opera, Firefox)

L'extension apporte Correcty **dans tous les champs de texte du web** (Facebook, LinkedIn, webmails, WordPress, formulaires…).

| | Fonctionnement |
|---|---|
| **Correction en direct** (sans IA) | Pendant la frappe, les fautes sont soulignées directement dans le champ, 0,7 s après la dernière touche. Un clic sur un mot souligné ouvre une carte : explication, propositions, **Ignorer**. Seul `/api/check` (LanguageTool, sur votre serveur) est appelé. |
| **Panneau IA** (à la demande) | Clic sur l'icône Correcty, sur « ✨ Relecture IA et reformulation » dans la carte, ou clic droit → « Correcty : relecture IA ». Le panneau latéral travaille sur le champ actif : **Relecture IA** (accords difficiles, style) et **Reformuler** (6 modes, vue avant/après, « Remplacer dans le champ »). |
| **Pause par site** | Case « Correction en direct sur ce site » dans le panneau ; liste des sites en pause et interrupteur général dans les options. |

### Ce qui est pris en charge, et ce qui ne l'est pas

- ✅ `<textarea>` et zones éditables (`contenteditable`), y compris les éditeurs « contrôlés » comme celui de Facebook (Lexical) : les corrections passent par l'évènement `beforeinput` / `insertReplacementText`, comme le correcteur orthographique du navigateur, si bien que l'éditeur met à jour son propre état. Les soulignements utilisent la **CSS Custom Highlight API** : le DOM des sites n'est jamais modifié.
- ✅ Champs dans des cadres (iframes), par exemple les éditeurs de mails.
- ❌ **Google Docs** (texte dessiné dans un canvas, inaccessible aux extensions) ; Word en ligne n'est pas garanti.
- ❌ Champs d'une seule ligne (`<input>` : recherche, identifiants…), mots de passe, éditeurs de code, et tout champ qui refuse les correcteurs (`data-gramm="false"`, `data-correcty="off"`).
- ⚠️ La carte de suggestion s'utilise à la souris ; au clavier, passez par le panneau IA (entièrement accessible au clavier).
- « Ignorer » s'applique à toute la page (même règle, même passage), jusqu'à son rechargement.
- **Dictionnaire personnel** : « Ajouter au dictionnaire » (sur une faute d'orthographe) retient le mot dans le navigateur ; il n'est plus signalé sur aucun site. La liste se gère dans les options. Les fautes de grammaire sur ce mot restent signalées.

### Essayer l'extension sur votre poste

```bash
npm install
npm run build -w extension      # produit extension/dist (Chromium) et extension/dist-firefox
```

Puis `edge://extensions` (ou `chrome://extensions`, `opera://extensions`) → activer le **mode développeur** → **Charger l'extension décompressée** → dossier `extension/dist`. Ouvrez les **options** de l'extension et saisissez l'adresse du serveur et le token.

### Distribuer l'extension : boutiques officielles

| Boutique | Navigateurs couverts | Coût |
|---|---|---|
| **Chrome Web Store** | Chrome, **Edge**, **Opera** (via son module « Install Chrome Extensions », Opera 136+), Brave | 5 $ une fois |
| **Edge Add-ons** | Edge (installation native) | gratuit |
| **addons.mozilla.org** | Firefox 149+ | gratuit |

Les archives se préparent en une commande (après commit) :

```bash
npm run paquets -w extension
# → extension/paquet/correcty-chromium-<version>.zip  (Chrome Web Store et Edge Add-ons)
# → extension/paquet/correcty-firefox-<version>.zip   (AMO)
# → extension/paquet/correcty-sources-<version>.zip   (code source demandé par AMO)
```

Tout le dossier de publication (textes de la fiche, justification des permissions, déclaration des données, instructions pour les relecteurs, captures 1280×800, vignette, pas à pas par boutique) est dans [docs/publication/README.md](docs/publication/README.md).

Pour la **relecture par les boutiques**, ajoutez un token temporaire à `APP_ACCESS_TOKEN` (plusieurs tokens séparés par des virgules), donnez-le aux relecteurs, puis retirez-le une fois l'extension acceptée.

### Firefox

Même code que pour Edge/Chrome, construit dans `extension/dist-firefox` avec un manifeste adapté : script d'arrière-plan au lieu du service worker, barre latérale native (`sidebar_action`), identifiant Gecko `{3c6b8210-c62e-4c5b-9318-1fc65f380fb8}` et déclaration des données transmises (contenu des champs, communications personnelles) affichée par Firefox à l'installation. Pour l'essayer : `about:debugging` → « Ce Firefox » → « Charger un module complémentaire temporaire » → `extension/dist-firefox/manifest.json`.

Différence d'usage : Firefox n'autorise l'ouverture de la barre latérale que depuis son interface ; le lien « ✨ Relecture IA » de la carte invite donc à cliquer sur l'icône Correcty de la barre d'outils.

---

## Complément Office (Word, Outlook)

> Word et Outlook sont pris en charge (correction, dictionnaire personnel et IA).

Un bouton **Correcty** dans l'onglet Accueil de Word (et dans le ruban de rédaction d'un mail dans Outlook) ouvre un panneau latéral relié à votre serveur. Le complément est servi par le serveur Correcty lui-même (`/office/`) : rien à héberger en plus, aucune adresse écrite dans le dépôt.

**Correction dans Word** (sans IA, LanguageTool seulement) :

- à l'ouverture du panneau, tout le document est vérifié (par lots de paragraphes : une requête pour plusieurs paragraphes) ;
- les fautes sont **soulignées dans le texte** (Word avec abonnement Microsoft 365) : un clic ouvre la carte de Word, marquée « Correcty », avec jusqu'à trois propositions. Couleurs : rouge pour l'orthographe, bleu pour la grammaire, vert pour la ponctuation et la typographie, lavande pour le style ;
- le panneau liste les mêmes fautes : cliquer sur une suggestion sélectionne le passage dans le document, « Accepter » le remplace (la mise en forme du reste est conservée), « Ignorer » le retire pour la session ;
- pendant la frappe, seuls les paragraphes modifiés sont revérifiés, une seconde après la dernière modification ;
- sur une version de Word sans soulignement (Office acheté une fois pour toutes, Word 2016/2019…), le panneau fonctionne de la même façon, sans soulignement ; sans mise à jour pendant la frappe sur les versions les plus anciennes (bouton « Revérifier »).

- **Dictionnaire personnel** : « Ajouter au dictionnaire » sur une faute d'orthographe (noms propres, sigles…) ; le mot n'est plus signalé, dans aucun document. Liste et « Retirer » dans « Mon dictionnaire », en bas de l'onglet Correction. Conservé sur le poste, propre au complément (distinct de celui de l'extension).

**IA dans Word** (onglet « IA », chaque appel résulte d'un clic) :

- **Relecture IA** des paragraphes touchés par la sélection, ou de tout le document si rien n'est sélectionné (dans la limite de `MAX_TEXT_LENGTH`) : fautes d'accord difficiles et suggestions de style, en plus de LanguageTool. « Accepter » remplace le passage dans le document ; les suggestions suivantes restent à jour.
- **Reformulation** de la sélection (Corriger, Plus clair, FALC, Formel, Amical, Concis) : comparaison avant/après, puis « Remplacer la sélection ». Le remplacement est refusé si la sélection a changé entre-temps. La mise en forme à l'intérieur du passage (gras, liens) n'est pas conservée.

**Outlook** (mail en cours de rédaction : nouveau, réponse, transfert) : le bouton **Correcty** du ruban de rédaction ouvre le même panneau.

- **Correction** : le mail est vérifié à l'ouverture du panneau ; les fautes sont listées dans le panneau (Outlook ne permet pas de souligner dans le texte). « Accepter » corrige le mot dans le mail en conservant la mise en forme (gras, liens, signature, images) ; un mot coupé par la mise en forme (moitié en gras) se corrige à la main. Outlook ne signale pas les modifications du mail : bouton « Revérifier ». L'historique d'une réponse ou d'un transfert n'est ni vérifié ni modifié.
- **IA** : relecture IA du mail et reformulation de la sélection, comme dans Word.
- **Dictionnaire personnel** : le même que dans Word (même poste).
- Compatibilité : Outlook 2016 et suivants, Outlook sur le web et nouvel Outlook (ensemble d'API *Mailbox 1.3*). Les compléments Outlook nécessitent une boîte Microsoft 365 / Outlook.com ou un serveur Exchange 2016 et suivants. Le nouvel Outlook ne prend pas en charge toutes les boîtes Exchange hébergées en interne : en cas de doute, essayez d'abord Outlook classique ou Outlook sur le web.

Pour ne pas voir les mêmes fautes soulignées deux fois (par Word et par Correcty), vous pouvez désactiver la vérification de Word : *Fichier → Options → Vérification* → décocher « Vérifier l'orthographe au cours de la frappe » et « Marquer les erreurs grammaticales au cours de la frappe ».

- **Manifestes** (fichiers d'installation) : `https://<votre-serveur>/office/manifeste-word.xml` et `…/office/manifeste-outlook.xml`, générés avec l'adresse du serveur (ou `PUBLIC_URL`).
- **Token** : saisi une fois dans le panneau, mémorisé sur le poste ; « Se déconnecter » l'efface. Chaque poste a son propre quota (comme l'extension).
- **Sécurité** : seules les pages `/office/` peuvent être affichées dans Office (domaines de Microsoft) et charger `office.js` depuis le CDN de Microsoft ; le reste du site garde ses protections habituelles.

### Version publiée du panneau (GitHub Pages)

Pour une installation sans votre adresse, le panneau est aussi publié sur le site GitHub Pages du projet, avec ses propres manifestes :

- `https://petitoursmanu.github.io/Correcty/office/manifeste-word.xml`
- `https://petitoursmanu.github.io/Correcty/office/manifeste-outlook.xml`

Ce panneau ne connaît aucun serveur : à la première ouverture, l'utilisateur saisit **l'adresse de son serveur Correcty et son token** (mémorisés sur le poste, comme dans l'extension). Il appelle ensuite ce serveur directement ; le serveur l'y autorise par défaut (`CORS_PANNEAU_OFFICE`, voir [Configuration](#configuration)), le token restant exigé pour chaque requête. Le site est reconstruit à chaque push sur `main` (workflow `.github/workflows/pages.yml`, script `scripts/site-pages.ts`).

> Microsoft Marketplace n'est pas une option pour l'instant : la publication y exige un compte professionnel Microsoft Entra et une entreprise vérifiée, les comptes Microsoft personnels sont refusés.

### Installer le complément (sans droits administrateur)

**Word pour Windows** : dans une fenêtre PowerShell (menu Démarrer → « PowerShell »), collez la ligne qui correspond à votre cas :

```powershell
# Panneau servi par votre serveur Correcty (rien d'autre à saisir que le token) :
irm https://<votre-serveur>/office/installer.ps1 | iex

# Version publiée du panneau (adresse du serveur et token demandés à la première ouverture) :
irm https://petitoursmanu.github.io/Correcty/office/installer.ps1 | iex
```

Le script télécharge le manifeste dans `%LOCALAPPDATA%\Correcty\` et le déclare pour **votre seule session Windows** (clé `HKCU\Software\Microsoft\Office\16.0\WEF\Developer`, valeur `Correcty`) : ni droits administrateur, ni effet sur les autres utilisateurs du poste. Il vérifie que le fichier téléchargé est bien le manifeste de Correcty avant de le déclarer, et ne touche pas aux autres compléments. Le script se lit dans le navigateur avant d'être lancé (ouvrez simplement l'adresse). Rouvrez ensuite Word : le bouton Correcty est dans l'onglet Accueil.

- Pour qui n'ouvre jamais PowerShell : `https://<votre-serveur>/office/installer-word.cmd` télécharge un fichier à double-cliquer qui fait la même chose (Windows peut demander de confirmer l'exécution d'un fichier téléchargé).
- Pour désinstaller : `irm https://<votre-serveur>/office/desinstaller.ps1 | iex` (ou l'adresse GitHub Pages), puis rouvrez Word.
- Relancer l'installation est sans risque : elle remplace la déclaration précédente, y compris une installation manuelle sous le nom `Correcty`.
- Si le bouton n'apparaît pas, les compléments de ce type sont peut-être désactivés sur le poste.

**Word pour le web** : Insertion → Compléments → Mes compléments → *Charger mon complément* → choisir le manifeste téléchargé.

**Outlook** (manifeste : `https://<votre-serveur>/office/manifeste-outlook.xml`) : nouvel Outlook ou Outlook sur le web → *Applications* (ou *Obtenir des compléments*) → *Mes compléments* → *Ajouter un complément personnalisé* → *Ajouter à partir du fichier* (raccourci : [aka.ms/olksideload](https://aka.ms/olksideload)). Outlook classique : *Fichier → Gérer les compléments* ouvre la même page. Le complément est lié à votre boîte aux lettres : il apparaît ensuite dans tous vos Outlook. Avec un serveur Exchange interne, l'ajout de compléments personnels peut avoir été désactivé par l'administrateur.

**Après une mise à jour du complément** (nouvelle version du manifeste) : relancez l'installation (ou, pour Word pour le web et Outlook, chargez à nouveau le manifeste). Si Word affiche encore l'ancienne version, fermez Word et videz son cache des compléments (`%LOCALAPPDATA%\Microsoft\Office\16.0\Wef\`).

---

## Sécurité

- **Authentification** : token partagé dans l'en-tête `Authorization: Bearer`, comparé en temps constant. Côté navigateur, il est conservé en `sessionStorage` (effacé à la fermeture de l'onglet).
- **Limitation de débit** à deux niveaux :
  - **avant** l'authentification, par IP : seuls les **échecs** d'authentification comptent (`AUTH_FAILURES_PER_15_MIN`), ce qui freine le brute force du token sans jamais gêner un utilisateur légitime. Au-delà, toute l'IP est bloquée 15 minutes ;
  - **après** l'authentification, **par poste** (IP + identifiant d'installation envoyé dans l'en-tête `X-Correcty-Client`), pour qu'une équipe derrière une même IP publique ne partage pas un seul quota : quota large pour la correction sans IA (`CHECK_RATE_LIMIT_PER_MINUTE`, appelée en direct par l'extension), quota strict pour les routes IA (`RATE_LIMIT_PER_MINUTE`).
- **Validation** de toutes les entrées avec zod ; taille du corps limitée ; mode de reformulation et langue contrôlés par liste blanche.
- **En-têtes HTTP** via helmet (CSP stricte `script-src 'self'`, HSTS, `X-Frame-Options`, `nosniff`…). CORS désactivé par défaut.
- **Timeouts** sur tous les appels sortants (LanguageTool, LLM) et côté serveur HTTP.
- **Conteneur durci** : utilisateur non-root, système de fichiers en lecture seule (seul `/tmp` est inscriptible), `cap_drop: ALL`, `no-new-privileges`. Aucun port publié : seul Traefik joint l'application, et seule l'application joint LanguageTool.
- **Injection de consignes** : le texte est transmis au LLM entre balises `<texte>`, avec la consigne explicite de le traiter comme du contenu, jamais comme des instructions.
- **Healthcheck** sur `/api/live` (vivacité du processus seulement) : si LanguageTool tombe, l'application reste routée par Traefik et affiche un message clair au lieu d'une erreur 404/502.

### Adresse IP réelle et Cloudflare

Avec `TRUST_PROXY=1`, l'application prend l'IP fournie par Traefik dans `X-Forwarded-For`. **Ne publiez jamais le port 3000 directement** sur Internet avec ce réglage : un client pourrait falsifier son IP.

Si le **proxy Cloudflare** (nuage orange) est actif devant Traefik, Traefik voit les IP de Cloudflare et non celles des visiteurs : tous les utilisateurs risquent alors de partager le même quota. Deux options :
- configurer dans Traefik `forwardedHeaders.trustedIPs` avec les [plages IP de Cloudflare](https://www.cloudflare.com/ips/) puis passer `TRUST_PROXY=2` ;
- ou simplement relever `RATE_LIMIT_PER_MINUTE` et `CHECK_RATE_LIMIT_PER_MINUTE` si les utilisateurs sont peu nombreux.

Les quotas par poste (en-tête `X-Correcty-Client` de l'extension) restent distincts même derrière une IP partagée ; seul le compteur d'échecs d'authentification est commun à toute l'IP.

---

## Confidentialité : quelles données partent où ?

| Action | Où va le texte ? |
|---|---|
| Relecture automatique, `/api/check` (site et **extension** pendant la frappe) | **Nulle part en dehors du serveur** : LanguageTool tourne dans un conteneur voisin. |
| **Relecture IA**, `/api/analyze` | Envoyé au **fournisseur LLM** configuré (en plus de LanguageTool). |
| **Reformuler**, `/api/rewrite` | Envoyé au **fournisseur LLM** configuré. |

- Correcty **n'enregistre aucun texte** : pas de base de données, pas de fichier, pas de cache. Les journaux ne contiennent que des métadonnées (route, statut HTTP, durée, **longueur** du texte, type d'erreur du fournisseur). Un test automatisé le vérifie.
- Ce qui est transmis au LLM : le texte et les consignes de reformulation, rien d'autre (ni token, ni adresse IP de l'utilisateur, ni identifiant).
- Ce que le fournisseur en fait dépend de **ses** conditions : vérifiez la politique de conservation de votre fournisseur. Avec OpenRouter, `OPENROUTER_DATA_COLLECTION=deny` exclut les fournisseurs qui conservent ou réutilisent les données. Avec un modèle auto-hébergé (`openai-compatible` + Ollama), rien ne sort du serveur.
- Recommandation : ne pas soumettre à la reformulation de données personnelles sensibles (santé, situation des personnes accompagnées). La page **À propos** de l'interface le rappelle aux utilisateurs.

---

## API

Toutes les routes sauf `/api/health` et `/api/live` exigent `Authorization: Bearer <APP_ACCESS_TOKEN>`.

| Méthode | Route | Corps | Réponse |
|---|---|---|---|
| `GET` | `/api/health` | – | État de l'app, de LanguageTool et du LLM. 503 si LanguageTool est indisponible. |
| `GET` | `/api/live` | – | Vivacité du processus (healthcheck Docker). |
| `GET` | `/api/config` | – | Limite de caractères, modes, état du LLM (valide aussi le token). |
| `POST` | `/api/check` | `{ text, language? }` | `{ language, errors[] }`, langue `fr` par défaut, `auto` pour la détection. |
| `POST` | `/api/rewrite` | `{ text, mode }` | `{ original, rewritten, mode, diff[], warnings[] }`. |
| `POST` | `/api/analyze` | `{ text, language? }` | `{ language, errors[], llm: { status, message? } }`. |

Format d'une erreur (`errors[]`) :

```json
{
  "id": "db1d2f5065b9",
  "offset": 8,
  "length": 5,
  "message": "Un participe passé semble plus approprié.",
  "shortMessage": "être + participe passé",
  "category": "grammaire",
  "categoryLabel": "Grammaire",
  "ruleId": "ETRE_VPPA_OU_ADJ[51]",
  "replacements": ["allé", "allés", "allée", "allées"],
  "source": "languagetool"
}
```

`category` vaut `orthographe`, `grammaire`, `ponctuation`, `typographie`, `style` ou `autre` ; `source` vaut `languagetool` ou `llm`. `diff[]` est une liste de segments `{ type: "equal" | "added" | "removed", value }` calculée mot à mot côté serveur.

Exemple :

```bash
curl -X POST https://correcty.example.org/api/rewrite \
  -H "Authorization: Bearer VOTRE_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"text": "Je suis aller au marché hier", "mode": "corriger"}'
# → { "rewritten": "Je suis allé au marché hier.",
#     "diff": [{"type":"equal","value":"Je suis "},{"type":"removed","value":"aller"},{"type":"added","value":"allé"}, …] }
```

Codes d'erreur : `400` entrée invalide, `401` token absent ou invalide, `413` corps trop gros, `429` trop de requêtes, `502` LanguageTool indisponible, `503` LLM désactivé ou indisponible (avec un champ `kind` : `timeout`, `auth`, `quota`, `refusal`…).

---

## Développement et tests

Prérequis : Node.js 22+ (24 recommandé).

```bash
npm install

# LanguageTool seul, en conteneur (port 8010 publié sur 127.0.0.1)
docker compose up -d languagetool

# API en rechargement automatique (lit .env ; LanguageTool en local)
LANGUAGETOOL_URL=http://localhost:8010 PORT=3100 npm run dev:server

# Frontend avec rechargement à chaud (relaie /api vers le port 3100)
npm run dev -w web          # → http://localhost:5173
```

Tests (Vitest, sans réseau : LanguageTool et LLM sont simulés) :

```bash
npm test
```

Couverture des tests :
- normalisation des réponses LanguageTool (catégories françaises, remplacements, offsets incohérents) ;
- dédoublonnage par chevauchement d'offsets (LanguageTool prioritaire) ;
- diff mot à mot (reconstitution exacte des deux textes, accents, émojis, retours à la ligne) ;
- localisation des extraits cités par le LLM (apostrophes typographiques, espaces insécables, mots répétés) ;
- adaptateurs LLM simulés (OpenRouter, compatible OpenAI, Anthropic) : paramètres envoyés, refus, réponses tronquées, traduction des erreurs ;
- routes de l'API de bout en bout : authentification, validation, mode dégradé, limitation de débit (par poste, anti brute-force), **absence de texte dans les journaux** ;
- frontend : recalcul des offsets après acceptation, frappe, collage ou réponse arrivée en retard ;
- extension (DOM simulé) : correspondance texte ↔ nœuds des éditeurs riches, détection et exclusion des champs, réglages, manifestes par navigateur, cycle de vérification en direct (anti-rebond, réponses tardives, Ignorer).

**Tests de bout en bout de l'extension**, dans le vrai Microsoft Edge (headless) : soulignement dans un textarea, une zone éditable et un éditeur « contrôlé » façon Facebook, carte de suggestion, Ignorer, pause par site, panneau IA (relecture et reformulation appliquées dans le champ). Prérequis : Edge installé et LanguageTool sur `localhost:8010` ; les tests IA sont sautés si le LLM n'est pas configuré dans `.env`.

```bash
npm run e2e -w extension    # construit une version de test, puis lance Edge
```

---

## Maintenance et dépannage

| Symptôme | Cause probable / solution |
|---|---|
| Bandeau « Mode correction seule » | `ENABLE_LLM=false`, configuration LLM incomplète (voir `reason` dans `/api/health`) ou fournisseur en panne. Les journaux indiquent le type d'erreur (`kind`) et le statut HTTP du fournisseur. |
| « La clé API du fournisseur LLM a été refusée » | `LLM_API_KEY` invalide ou révoquée. |
| « Crédit ou quota épuisé » | Rechargez le crédit du fournisseur (OpenRouter : erreur 402). |
| « Modèle ou paramètres invalides » | `LLM_MODEL` inconnu du fournisseur, ou `LLM_EFFORT` non pris en charge par ce modèle : videz `LLM_EFFORT`. |
| L'extension ne souligne rien | Options de l'extension → « Tester la connexion ». Vérifiez aussi que le site n'est pas en pause (panneau) et que le champ n'est pas exclu (une ligne, `data-gramm="false"`…). Après un token refusé, l'extension cesse d'appeler le serveur jusqu'à la correction du token (pour ne pas bloquer toute l'IP par l'anti brute-force). |
| Firefox : rien n'est souligné | Firefox 149 ou plus récent requis. Vérifiez dans `about:addons` → Correcty → Permissions que l'accès à tous les sites est accordé (les options de l'extension proposent aussi un bouton « Autoriser l'accès aux sites »). |
| Vérifications lentes (≈ 1 s) | Le cache de pipelines LanguageTool doit être actif : `langtool_pipelineCaching: "true"` (déjà configuré). Sans lui, LanguageTool recharge ses dictionnaires à chaque requête. |
| L'application ne démarre pas | Lisez la première ligne des journaux : la configuration invalide est détaillée (nom de la variable, jamais sa valeur). |
| Changer le token | Modifiez `APP_ACCESS_TOKEN` et redéployez ; les utilisateurs devront saisir le nouveau token. |

---

## Licences

- **Correcty** : code propriétaire de son auteur (aucune licence de diffusion accordée par défaut).
- **LanguageTool** est un logiciel libre distribué sous licence **LGPL 2.1** ([code source](https://github.com/languagetool-org/languagetool)). Correcty l'utilise **sans le modifier**, comme un service séparé, via son API HTTP, dans l'image Docker [erikvl87/languagetool](https://github.com/Erikvl87/docker-languagetool). Le nom « LanguageTool » n'est pas utilisé dans le nom ni le logo du produit ; il est crédité dans ce README et dans la page « À propos / Licences » de l'interface.
- Bibliothèques : React, Vite, Tailwind CSS, Express, Helmet, express-rate-limit, Zod (MIT) ; jsdiff (BSD-3-Clause) ; SDK OpenAI et SDK Anthropic (Apache-2.0).
