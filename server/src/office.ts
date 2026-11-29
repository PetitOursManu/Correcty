/**
 * Complément Office (Word, Outlook) : en-têtes de sécurité du panneau et
 * manifeste d'installation.
 *
 * - Le panneau (/office/) est affiché par Office dans un cadre (Office sur le web)
 *   ou une vue web (Word et Outlook pour Windows) : il doit pouvoir être encadré
 *   par les domaines de Microsoft et charger office.js depuis leur CDN.
 * - Le manifeste est généré à la demande avec l'adresse publique du serveur :
 *   aucune adresse n'est écrite en dur dans le dépôt.
 */
import { Router, type Request, type RequestHandler, type Response } from "express";
import type { Config } from "./config.js";

/** Identifiant du complément Word (fixe : Office s'en sert pour reconnaître le complément). */
export const ID_COMPLEMENT_WORD = "f01b036a-b96a-405f-8f23-3811374fa154";
/** Version du manifeste (format Office : quatre nombres). */
export const VERSION_COMPLEMENT = "1.1.0.0";

/**
 * Textes de la carte affichée par Word sur un passage souligné (titre, sous-titre
 * et marque) : Word n'accepte que des ressources du manifeste, pas de texte libre.
 * Identifiants utilisés par web/src/office/correction.ts.
 */
const TEXTES_CARTE: [string, string][] = [
  ["Critique.Marque", "Correcty"],
  ["Critique.Orthographe", "Orthographe"],
  ["Critique.Orthographe.Detail", "Mot inconnu ou mal orthographié"],
  ["Critique.Grammaire", "Grammaire"],
  ["Critique.Grammaire.Detail", "Accord, conjugaison ou construction"],
  ["Critique.Ponctuation", "Ponctuation"],
  ["Critique.Ponctuation.Detail", "Signe de ponctuation à revoir"],
  ["Critique.Typographie", "Typographie"],
  ["Critique.Typographie.Detail", "Espaces, majuscules ou caractères"],
  ["Critique.Style", "Style"],
  ["Critique.Style.Detail", "Tournure à améliorer"],
  ["Critique.Autre", "Suggestion"],
  ["Critique.Autre.Detail", "Proposition de Correcty"],
];

const CDN_OFFICE = "https://appsforoffice.microsoft.com";

/** Domaines de Microsoft autorisés à afficher le panneau dans un cadre (Office sur le web). */
const HOTES_OFFICE = [
  "https://*.office.com",
  "https://*.office365.com",
  "https://*.officeapps.live.com",
  "https://*.microsoft365.com",
  "https://*.cloud.microsoft",
  "https://outlook.live.com",
  "https://*.sharepoint.com",
];

export const POLITIQUE_OFFICE = [
  "default-src 'self'",
  `script-src 'self' ${CDN_OFFICE}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: ${CDN_OFFICE}`,
  "font-src 'self' data:",
  `connect-src 'self' ${CDN_OFFICE}`,
  `frame-src 'self' ${CDN_OFFICE}`,
  `frame-ancestors 'self' ${HOTES_OFFICE.join(" ")}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

/** Remplace les en-têtes posés par helmet, pour /office uniquement. */
export const entetesOffice: RequestHandler = (_req, res, next) => {
  res.removeHeader("X-Frame-Options"); // remplacé par frame-ancestors, plus précis
  res.setHeader("Content-Security-Policy", POLITIQUE_OFFICE);
  // Les icônes du complément sont affichées par les pages d'Office (autre origine).
  res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
  next();
};

/** Échappe une valeur insérée dans le XML du manifeste. */
const xml = (valeur: string) =>
  valeur.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

/**
 * Adresse publique du serveur : PUBLIC_URL si renseignée, sinon celle de la requête
 * (derrière Traefik, le protocole vient de X-Forwarded-Proto grâce à « trust proxy »).
 */
export function adressePublique(config: Pick<Config, "PUBLIC_URL">, req: Request): string | null {
  if (config.PUBLIC_URL) return config.PUBLIC_URL.replace(/\/+$/, "");
  const hote = req.get("host") ?? "";
  // Nom d'hôte et port uniquement : rien d'autre ne doit finir dans le manifeste.
  if (!/^[A-Za-z0-9.-]+(:\d{1,5})?$/.test(hote)) return null;
  return `${req.protocol}://${hote}`;
}

const DEPOT = "https://github.com/PetitOursManu/Correcty";

/** Manifeste XML du complément Word (panneau ouvert par un bouton de l'onglet Accueil). */
export function manifesteWord(adresse: string): string {
  const base = xml(adresse.replace(/\/+$/, ""));
  const icone = (taille: number) => `${base}/office/icone-${taille}.png`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<OfficeApp xmlns="http://schemas.microsoft.com/office/appforoffice/1.1" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:bt="http://schemas.microsoft.com/office/officeappbasictypes/1.0" xmlns:ov="http://schemas.microsoft.com/office/taskpaneappversionoverrides" xsi:type="TaskPaneApp">
  <Id>${ID_COMPLEMENT_WORD}</Id>
  <Version>${VERSION_COMPLEMENT}</Version>
  <ProviderName>Correcty</ProviderName>
  <DefaultLocale>fr-FR</DefaultLocale>
  <DisplayName DefaultValue="Correcty"/>
  <Description DefaultValue="Correcteur et assistant de rédaction en français : orthographe, grammaire, relecture IA et reformulation, sur votre serveur Correcty."/>
  <IconUrl DefaultValue="${icone(32)}"/>
  <HighResolutionIconUrl DefaultValue="${icone(64)}"/>
  <SupportUrl DefaultValue="${DEPOT}/issues"/>
  <AppDomains>
    <AppDomain>${base}</AppDomain>
  </AppDomains>
  <Hosts>
    <Host Name="Document"/>
  </Hosts>
  <DefaultSettings>
    <SourceLocation DefaultValue="${base}/office/"/>
  </DefaultSettings>
  <Permissions>ReadWriteDocument</Permissions>
  <VersionOverrides xmlns="http://schemas.microsoft.com/office/taskpaneappversionoverrides" xsi:type="VersionOverridesV1_0">
    <Hosts>
      <Host xsi:type="Document">
        <DesktopFormFactor>
          <GetStarted>
            <Title resid="Accueil.Titre"/>
            <Description resid="Accueil.Description"/>
            <LearnMoreUrl resid="Url.Depot"/>
          </GetStarted>
          <FunctionFile resid="Url.Commandes"/>
          <ExtensionPoint xsi:type="PrimaryCommandSurface">
            <OfficeTab id="TabHome">
              <Group id="Correcty.Groupe">
                <Label resid="Groupe.Libelle"/>
                <Icon>
                  <bt:Image size="16" resid="Icone.16"/>
                  <bt:Image size="32" resid="Icone.32"/>
                  <bt:Image size="80" resid="Icone.80"/>
                </Icon>
                <Control xsi:type="Button" id="Correcty.Panneau">
                  <Label resid="Bouton.Libelle"/>
                  <Supertip>
                    <Title resid="Bouton.Libelle"/>
                    <Description resid="Bouton.Description"/>
                  </Supertip>
                  <Icon>
                    <bt:Image size="16" resid="Icone.16"/>
                    <bt:Image size="32" resid="Icone.32"/>
                    <bt:Image size="80" resid="Icone.80"/>
                  </Icon>
                  <Action xsi:type="ShowTaskpane">
                    <TaskpaneId>Correcty</TaskpaneId>
                    <SourceLocation resid="Url.Panneau"/>
                  </Action>
                </Control>
              </Group>
            </OfficeTab>
          </ExtensionPoint>
        </DesktopFormFactor>
      </Host>
    </Hosts>
    <Resources>
      <bt:Images>
        <bt:Image id="Icone.16" DefaultValue="${icone(16)}"/>
        <bt:Image id="Icone.32" DefaultValue="${icone(32)}"/>
        <bt:Image id="Icone.80" DefaultValue="${icone(80)}"/>
      </bt:Images>
      <bt:Urls>
        <bt:Url id="Url.Depot" DefaultValue="${DEPOT}"/>
        <bt:Url id="Url.Commandes" DefaultValue="${base}/office/commandes.html"/>
        <bt:Url id="Url.Panneau" DefaultValue="${base}/office/"/>
      </bt:Urls>
      <bt:ShortStrings>
        <bt:String id="Accueil.Titre" DefaultValue="Correcty est prêt"/>
        <bt:String id="Groupe.Libelle" DefaultValue="Correcty"/>
        <bt:String id="Bouton.Libelle" DefaultValue="Correcty"/>
${TEXTES_CARTE.map(([id, texte]) => `        <bt:String id="${id}" DefaultValue="${xml(texte)}"/>`).join("\n")}
      </bt:ShortStrings>
      <bt:LongStrings>
        <bt:String id="Accueil.Description" DefaultValue="Cliquez sur Correcty dans l'onglet Accueil pour corriger et reformuler votre document."/>
        <bt:String id="Bouton.Description" DefaultValue="Ouvre le panneau Correcty : correction, relecture IA et reformulation."/>
      </bt:LongStrings>
    </Resources>
  </VersionOverrides>
</OfficeApp>
`;
}

/** Identifiant du complément Outlook (distinct de celui de Word : autre type de complément). */
export const ID_COMPLEMENT_OUTLOOK = "37914ca6-518e-488d-9d29-2f432827a35e";

/**
 * Manifeste XML du complément Outlook : bouton dans le ruban de rédaction d'un
 * mail, qui ouvre le même panneau (/office/). Mailbox 1.3 : lecture et écriture
 * du corps du mail (Outlook 2016 et suivants, Outlook sur le web, nouvel Outlook).
 */
export function manifesteOutlook(adresse: string): string {
  const base = xml(adresse.replace(/\/+$/, ""));
  const icone = (taille: number) => `${base}/office/icone-${taille}.png`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<OfficeApp xmlns="http://schemas.microsoft.com/office/appforoffice/1.1" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:bt="http://schemas.microsoft.com/office/officeappbasictypes/1.0" xmlns:mailappor="http://schemas.microsoft.com/office/mailappversionoverrides/1.0" xsi:type="MailApp">
  <Id>${ID_COMPLEMENT_OUTLOOK}</Id>
  <Version>1.0.0.0</Version>
  <ProviderName>Correcty</ProviderName>
  <DefaultLocale>fr-FR</DefaultLocale>
  <DisplayName DefaultValue="Correcty"/>
  <Description DefaultValue="Correcteur et assistant de rédaction en français pour vos mails : orthographe, grammaire, relecture IA et reformulation, sur votre serveur Correcty."/>
  <IconUrl DefaultValue="${icone(64)}"/>
  <HighResolutionIconUrl DefaultValue="${icone(128)}"/>
  <SupportUrl DefaultValue="${DEPOT}/issues"/>
  <AppDomains>
    <AppDomain>${base}</AppDomain>
  </AppDomains>
  <Hosts>
    <Host Name="Mailbox"/>
  </Hosts>
  <Requirements>
    <Sets>
      <Set Name="Mailbox" MinVersion="1.3"/>
    </Sets>
  </Requirements>
  <FormSettings>
    <Form xsi:type="ItemEdit">
      <DesktopSettings>
        <SourceLocation DefaultValue="${base}/office/"/>
      </DesktopSettings>
    </Form>
  </FormSettings>
  <Permissions>ReadWriteItem</Permissions>
  <Rule xsi:type="RuleCollection" Mode="Or">
    <Rule xsi:type="ItemIs" ItemType="Message" FormType="Edit"/>
  </Rule>
  <DisableEntityHighlighting>false</DisableEntityHighlighting>
  <VersionOverrides xmlns="http://schemas.microsoft.com/office/mailappversionoverrides" xsi:type="VersionOverridesV1_0">
    <Requirements>
      <bt:Sets DefaultMinVersion="1.3">
        <bt:Set Name="Mailbox"/>
      </bt:Sets>
    </Requirements>
    <Hosts>
      <Host xsi:type="MailHost">
        <DesktopFormFactor>
          <FunctionFile resid="Url.Commandes"/>
          <ExtensionPoint xsi:type="MessageComposeCommandSurface">
            <OfficeTab id="TabDefault">
              <Group id="Correcty.Groupe">
                <Label resid="Groupe.Libelle"/>
                <Control xsi:type="Button" id="Correcty.Panneau">
                  <Label resid="Bouton.Libelle"/>
                  <Supertip>
                    <Title resid="Bouton.Libelle"/>
                    <Description resid="Bouton.Description"/>
                  </Supertip>
                  <Icon>
                    <bt:Image size="16" resid="Icone.16"/>
                    <bt:Image size="32" resid="Icone.32"/>
                    <bt:Image size="80" resid="Icone.80"/>
                  </Icon>
                  <Action xsi:type="ShowTaskpane">
                    <SourceLocation resid="Url.Panneau"/>
                  </Action>
                </Control>
              </Group>
            </OfficeTab>
          </ExtensionPoint>
        </DesktopFormFactor>
      </Host>
    </Hosts>
    <Resources>
      <bt:Images>
        <bt:Image id="Icone.16" DefaultValue="${icone(16)}"/>
        <bt:Image id="Icone.32" DefaultValue="${icone(32)}"/>
        <bt:Image id="Icone.80" DefaultValue="${icone(80)}"/>
      </bt:Images>
      <bt:Urls>
        <bt:Url id="Url.Commandes" DefaultValue="${base}/office/commandes.html"/>
        <bt:Url id="Url.Panneau" DefaultValue="${base}/office/"/>
      </bt:Urls>
      <bt:ShortStrings>
        <bt:String id="Groupe.Libelle" DefaultValue="Correcty"/>
        <bt:String id="Bouton.Libelle" DefaultValue="Correcty"/>
      </bt:ShortStrings>
      <bt:LongStrings>
        <bt:String id="Bouton.Description" DefaultValue="Ouvre le panneau Correcty : correction, relecture IA et reformulation du mail."/>
      </bt:LongStrings>
    </Resources>
  </VersionOverrides>
</OfficeApp>
`;
}

/**
 * Route qui sert un fichier généré avec l'adresse publique du serveur.
 * `telechargement` : nom proposé à l'enregistrement (sinon affiché dans le navigateur).
 */
export function servirGenere(
  config: Pick<Config, "PUBLIC_URL">,
  type: string,
  generer: (adresse: string) => string,
  telechargement?: string,
) {
  return (req: Request, res: Response) => {
    const adresse = adressePublique(config, req);
    if (!adresse) {
      res.status(400).type("text/plain").send("Adresse du serveur introuvable : renseignez PUBLIC_URL.");
      return;
    }
    res.setHeader("Cache-Control", "no-cache");
    if (telechargement) res.setHeader("Content-Disposition", `attachment; filename="${telechargement}"`);
    res.type(type).send(generer(adresse));
  };
}

/** Routes du complément : manifestes à télécharger (Word et Outlook). */
export function officeRouter(config: Config): Router {
  const routeur = Router();
  routeur.get("/manifeste-word.xml", servirGenere(config, "application/xml", manifesteWord, "correcty-word.xml"));
  routeur.get("/manifeste-outlook.xml", servirGenere(config, "application/xml", manifesteOutlook, "correcty-outlook.xml"));
  return routeur;
}
