import "@/styles/app.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { HostApp } from "@/pages/host-app";

const root = document.querySelector("#root");

if (root) {
  createRoot(root).render(
    <StrictMode>
      <HostApp />
    </StrictMode>
  );
}
