import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { configurerClient } from "../api";
import "../index.css";
import { PANNEAU_AUTONOME, serveurMemorise } from "./autonome";
import { OfficeApp } from "./OfficeApp";

// Le panneau est rouvert souvent : le token reste mémorisé sur le poste (localStorage
// propre au complément). Chaque poste a son identifiant, donc son propre quota.
const CLE_ID = "correcty.idClient";
let idClient = localStorage.getItem(CLE_ID);
if (!idClient) {
  idClient = crypto.randomUUID();
  localStorage.setItem(CLE_ID, idClient);
}
configurerClient({ stockage: localStorage, idClient });
// Version GitHub Pages : l'API est sur le serveur choisi par l'utilisateur.
if (PANNEAU_AUTONOME) configurerClient({ serveur: serveurMemorise.lire() });

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <OfficeApp />
  </StrictMode>,
);
