import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { ThemeProvider } from "@/components/theme-provider";
import { Toaster } from "@/components/ui/sonner";
import { DesktopApp } from "@/desktop-app";
import "@/styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
      <DesktopApp />
      <Toaster richColors position="bottom-right" />
    </ThemeProvider>
  </StrictMode>,
);
