import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App.tsx";
import { AppProviders } from "./app/AppProviders.tsx";
import { installUiErrorLogging } from "./shared/logging/installUiErrorLogging.ts";
import "./index.css";

installUiErrorLogging();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AppProviders>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </AppProviders>
  </StrictMode>,
);
