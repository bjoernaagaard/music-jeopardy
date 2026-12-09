import "@/styles/app.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { PlayerApp } from "@/pages/player-app";

const root = document.querySelector("#root");

if (root) {
  createRoot(root).render(
    <StrictMode>
      <PlayerApp />
    </StrictMode>
  );
}
