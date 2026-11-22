import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { App } from "./App";
import { AuthProvider } from "./auth/AuthContext";
import { createFirebaseService } from "./auth/firebaseService";
import { ToastProvider } from "./components/ui";
import { listenForInstall, registerServiceWorker } from "./pwa/pwa";
import { UpdatePrompt } from "./pwa/UpdatePrompt";
import "./styles/index.css";
// Created once. Null when the Firebase keys are missing; the app then says so on screen.
const authService = createFirebaseService();

listenForInstall();
void registerServiceWorker();

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 15_000, refetchOnWindowFocus: false, retry: false },
  },
});
createRoot(document.getElementById("root")).render(
  <StrictMode>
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
  </StrictMode>,
);
