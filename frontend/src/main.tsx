import React from "react";
import ReactDOM from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import ThemeProvider from "./ThemeProvider";
import "./generated.css";

const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 15_000, retry: 1 } } });

// Keep drafts across in-app navigation until logout or a day of inactivity.
queryClient.setQueryDefaults(["draft"], { gcTime: 86_400_000 });

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <ThemeProvider><BrowserRouter><App /></BrowserRouter></ThemeProvider>
    </QueryClientProvider>
  </React.StrictMode>,
);

