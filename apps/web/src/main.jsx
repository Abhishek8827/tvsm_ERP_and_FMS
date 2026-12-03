import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { App } from "./App";
import { AuthProvider } from "./auth/AuthContext";
import { createFirebaseService } from "./auth/firebaseService";
import { CrashScreen } from "./components/CrashScreen";
import { ToastProvider } from "./components/ui";
import { createQueryClient } from "./lib/queryClient";
import { listenForInstall, registerServiceWorker } from "./pwa/pwa";
import { UpdatePrompt } from "./pwa/UpdatePrompt";
import "./styles/index.css";
// Created once. Null when the Firebase keys are missing; the app then says so on screen.
const authService = createFirebaseService();

listenForInstall();
void registerServiceWorker();

const queryClient = createQueryClient();
createRoot(document.getElementById("root")).render(
  <StrictMode>
    <CrashScreen>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <AuthProvider service={authService}>
            <ToastProvider>
              <App />
              <UpdatePrompt />
            </ToastProvider>
          </AuthProvider>
        </BrowserRouter>
      </QueryClientProvider>
    </CrashScreen>
  </StrictMode>,
);
