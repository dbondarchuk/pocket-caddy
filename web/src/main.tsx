import "@fontsource-variable/dm-sans/wght-italic.css";
import "@fontsource-variable/dm-sans/wght.css";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/young-serif/400.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./i18n";
import "./index.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
