import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router-dom";
import { QueryClientProvider } from "@tanstack/react-query";
import "./i18n";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/forms.css";
import "./styles/motion.css";
import { queryClient } from "./lib/queries";
import { router } from "./app/router";
import { Appearance } from "./app/Appearance";
import { UpdateBanner } from "./app/UpdateBanner";
import { SyncRunner } from "./sync/SyncRunner";

const rootElement = document.getElementById("root");
if (!rootElement) throw new Error("Root element not found");

createRoot(rootElement).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
      <SyncRunner />
      <Appearance />
      <UpdateBanner />
    </QueryClientProvider>
  </StrictMode>,
);
