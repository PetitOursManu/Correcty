# Publier l'extension Correcty sur les boutiques

Ce dossier contient tout ce qu'il faut copier-coller dans les trois boutiques. Une seule fiche sur le **Chrome Web Store** couvre Chrome, Edge, Opera et Brave ; **Edge Add-ons** donne en plus une installation 100 % native dans Edge ; **addons.mozilla.org (AMO)** couvre Firefox.

| Boutique | Coût | Navigateurs | Archive à téléverser |
|---|---|---|---|
| Chrome Web Store | 5 $ (une seule fois) | Chrome, Edge, Opera¹, Brave | `extension/paquet/correcty-chromium-<version>.zip` |
| Edge Add-ons | gratuit | Edge | `extension/paquet/correcty-chromium-<version>.zip` (la même) |
| addons.mozilla.org | gratuit | Firefox 149 et plus | `extension/paquet/correcty-firefox-<version>.zip` + `correcty-sources-<version>.zip` |

¹ Opera : installer d'abord le module officiel « Install Chrome Extensions », puis « Ajouter à Opera » depuis le Chrome Web Store. Le panneau latéral nécessite Opera 136 ou plus récent.

---

## 1. Préparer les archives

Depuis la racine du projet, **après avoir commité** (l'archive des sources est tirée du dernier commit) :

```bash
npm run paquets -w extension
```

Les trois archives sont créées dans `extension/paquet/` (dossier ignoré par git). Le script refuse d'empaqueter une version de test.

## 2. Préparer un token pour les relecteurs

Les relecteurs des boutiques doivent pouvoir essayer l'extension : sans token, elle ne fait rien et serait refusée pour « fonctionnalité non vérifiable ».

1. Générez un token dédié :
   ```bash
   node -e "console.log(require('crypto').randomBytes(24).toString('base64url'))"
   ```
2. Dans Coolify, ajoutez-le **à la suite** du token de l'équipe, séparé par une virgule :
   `APP_ACCESS_TOKEN=token-equipe,token-relecteurs`, puis redéployez.
3. Indiquez ce token dans les instructions de test de chaque boutique (section 5).
4. **Une fois les extensions acceptées**, retirez-le de `APP_ACCESS_TOKEN` et redéployez : il cesse de fonctionner, sans toucher au token de l'équipe.

---

## 3. Textes de la fiche (communs aux trois boutiques)

**Nom** : Correcty

**Résumé court** (132 caractères maximum, déjà dans le manifeste) :
> Correction du français en direct dans vos champs de texte, relecture IA et reformulation (FALC, formel, concis…) dans un panneau.

**Catégorie** : Productivité (Chrome, Edge) / Outils de langue et Productivité (Firefox)

**Langue** : français

**Description détaillée** :

> Correcty corrige vos textes en français directement là où vous écrivez : publications sur les réseaux sociaux, messages, courriels, articles, formulaires.
>
> ✔ Correction pendant la frappe
> Les fautes d'orthographe, de grammaire, d'accord, de ponctuation et de typographie sont soulignées dans le champ de texte. Un clic sur un mot souligné affiche l'explication et les corrections proposées : « Accepter » ou « Ignorer ».
>
> ✨ Relecture et reformulation par IA, à la demande
> Le panneau latéral Correcty ajoute une relecture par intelligence artificielle (accords difficiles, répétitions, phrases trop longues, ton) et reformule votre texte selon le mode choisi : corriger, plus clair, FALC (Facile à Lire et à Comprendre), formel, amical ou concis. Une vue avant/après montre chaque modification avant de remplacer le texte.
>
> 🔒 Respect de la vie privée
> • Les textes sont vérifiés par votre serveur Correcty, auto-hébergé : ils ne sont jamais enregistrés.
> • L'IA n'est sollicitée que lorsque vous cliquez sur « Relecture IA » ou « Reformuler ».
> • Les mots de passe, les champs d'une seule ligne et les éditeurs de code ne sont jamais lus.
> • Pause possible site par site.
> • Ni publicité, ni pistage, ni cookies.
>
> ℹ️ Correcty nécessite un serveur Correcty (logiciel auto-hébergé) et son token d'accès, fournis par votre organisation. La correction orthographique repose sur le logiciel libre LanguageTool, exécuté sur ce serveur.

**Site web / page d'accueil** : `https://github.com/PetitOursManu/Correcty`
**Page d'assistance** : `https://github.com/PetitOursManu/Correcty/issues`
**Politique de confidentialité** : `https://petitoursmanu.github.io/Correcty/confidentialite.html`

**Visuels** (dossier `visuels/`) :

| Fichier | Usage |
|---|---|
| `1-correction-en-direct.png` (1280×800) | Capture 1 : correction dans le champ et carte de suggestion |
| `2-relecture-ia.png` (1280×800) | Capture 2 : panneau, relecture IA |
| `3-reformulation-falc.png` (1280×800) | Capture 3 : reformulation FALC, vue avant/après |
| `4-options.png` (1280×800) | Capture 4 : options |
| `promo-440x280.png` | Vignette promotionnelle (Chrome Web Store, Edge Add-ons) |
| `logo-300.png` | Logo de la fiche Edge Add-ons (300×300) |

Pour les régénérer : `npm run visuels -w extension` (Edge, LanguageTool local et LLM dans `.env`) ; le logo `logo-300.png` vient de `node extension/scripts/icones.mjs`.

---

## 4. Justification des permissions et usage des données

Les boutiques examinent surtout l'accès à **tous les sites** : les textes ci-dessous l'expliquent.

**Objectif unique** (Chrome Web Store) :
> Corriger et améliorer les textes en français que l'utilisateur rédige dans les champs de saisie des sites web.

| Permission | Justification à copier |
|---|---|
| Accès à tous les sites (`<all_urls>`) | Correcty corrige le texte que l'utilisateur saisit dans les champs de texte de n'importe quel site (réseaux sociaux, messageries, formulaires). Le script n'agit que sur le champ que l'utilisateur est en train d'utiliser, jamais sur les mots de passe ni les champs d'une ligne, et peut être mis en pause site par site. L'accès sert aussi à joindre le serveur Correcty configuré par l'utilisateur. |
| `storage` | Enregistrer localement les réglages : adresse du serveur, token d'accès, langue, sites en pause. |
| `sidePanel` (Chrome/Edge) | Afficher le panneau latéral de relecture IA et de reformulation. |
| `contextMenus` | Ajouter l'entrée « Correcty : relecture IA et reformulation » au clic droit dans un champ. |
| Code distant | **Non** : tout le code est inclus dans l'extension ; seules des données (textes, résultats) transitent par le réseau. |

**Données utilisées** (onglet « Pratiques de confidentialité » du Chrome Web Store, déclaration d'Edge, déclaration Firefox déjà dans le manifeste) :

- Collectées : **Contenu de site web** (le texte du champ de saisie) et **Communications personnelles** (ce texte peut être un message, un courriel ou une publication).
- Finalité : fonctionnalité principale (correction et reformulation). Transmission au serveur Correcty de l'utilisateur, et à un fournisseur d'IA uniquement sur action explicite.
- Certifications à cocher : les données ne sont **pas vendues** à des tiers, **pas utilisées** à des fins sans rapport avec la fonctionnalité, **pas utilisées** pour évaluer la solvabilité ou à des fins de prêt.
- Aucune donnée d'identification, de santé, financière, d'authentification, de localisation ni d'historique de navigation n'est collectée.

---

## 5. Instructions pour les relecteurs (à adapter avec le token de la section 2)

> Correcty is a French spelling and style checker. It requires a Correcty server and an access token (self-hosted software).
>
> Test setup:
> 1. After installing, open the extension options (right-click the toolbar icon → Options).
> 2. Server address: <ADRESSE_DU_SERVEUR> — Access token: <TOKEN_RELECTEURS> — click "Enregistrer", then "Tester la connexion" (it should say "Connexion réussie").
> 3. Type in any multi-line text field of any website (for example a comment box, or a test page with a `<textarea>`): « Je suis aller au marché hier. Les enfant mange des pommes. » Errors are underlined after about one second; click an underlined word to see suggestions.
> 4. Click the Correcty toolbar icon to open the side panel: "Lancer la relecture IA" (AI review) and "Reformuler" (rewrite) work on the text field you last used.
>
> Data: the text of the field being edited is sent to the configured Correcty server for checking and is never stored. AI features send the text to the server's AI provider only when the user clicks the corresponding button.

**Pour AMO uniquement**, ajoutez dans les notes aux relecteurs :

> Source code: the uploaded "correcty-sources" archive is the full repository. Build: Node.js 22+ (24 recommended), then at the repository root: `npm ci` then `npm run build -w extension`. The Firefox build is generated in `extension/dist-firefox/`. The page scripts (sidepanel/options) are bundled with Vite (React); the two `innerHTML` warnings from addons-linter come from the bundled React DOM library, not from Correcty code (the content script never uses innerHTML).

---

## 6. Pas à pas par boutique

### Chrome Web Store (5 $)
1. https://chrome.google.com/webstore/devconsole : connectez-vous avec le compte Google qui possédera l'extension (idéalement un compte dédié, pas un compte personnel).
2. Acceptez le contrat développeur et réglez les **5 $** (carte bancaire, paiement unique).
3. Renseignez et vérifiez l'adresse e-mail de contact. Déclarez votre statut « professionnel / non professionnel » (obligation européenne).
4. **Nouvel élément** → téléversez `correcty-chromium-<version>.zip`.
5. Onglets **Fiche** (section 3), **Pratiques de confidentialité** (section 4), **Distribution** : visibilité **Non répertoriée** (installable par lien uniquement), tous les pays ; **Accès aux tests** : instructions de la section 5.
6. **Envoyer pour examen**. Délai habituel : quelques jours (plus long à cause de l'accès à tous les sites).

### Edge Add-ons (gratuit)
1. https://partner.microsoft.com/dashboard/microsoftedge : inscription au programme Microsoft Edge avec un compte Microsoft (gratuit).
2. **Créer une extension** → téléversez `correcty-chromium-<version>.zip` (la même archive).
3. Disponibilité : **Masquée** (installable par lien uniquement) ou Publique.
4. Propriétés et fiche : sections 3 et 4 ; logo `logo-300.png`, vignette `promo-440x280.png`, captures.
5. Notes de certification : section 5. **Publier**. Délai habituel : jusqu'à 7 jours ouvrés.

### addons.mozilla.org (gratuit)
1. https://addons.mozilla.org/developers/ : connectez-vous avec un compte Mozilla (gratuit).
2. **Soumettre un nouveau module** → choisissez :
   - **Sur ce site** (fiche AMO, mises à jour automatiques) — recommandé ;
   - ou **Par vous-même** (fichier signé à distribuer vous-même, sans fiche ni mises à jour automatiques).
3. Téléversez `correcty-firefox-<version>.zip` ; à la question sur le code source, répondez **Oui** et joignez `correcty-sources-<version>.zip`.
4. Fiche : section 3 ; notes aux relecteurs : section 5 (avec le paragraphe AMO).

---

## 7. Publier une mise à jour

1. Augmentez `version` dans `extension/public/manifest.json` (et `extension/package.json`).
2. Commitez, puis `npm run paquets -w extension`.
3. Téléversez la nouvelle archive dans chaque boutique (nouvelle version de l'élément existant) ; pour AMO, joignez aussi la nouvelle archive des sources.

L'intégration continue GitHub construit également ces archives à chaque étiquette `extension-v<version>` (voir `.github/workflows/`).
