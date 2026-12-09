import "@/styles/app.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { BoardApp } from "@/pages/board-app";

const root = document.querySelector("#root");

if (root) {
  createRoot(root).render(
    <StrictMode>
      <BoardApp />
    </StrictMode>
  );
}
