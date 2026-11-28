import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Panneau } from "./Panneau";
import "./styles.css";

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <Panneau />
  </StrictMode>,
);
