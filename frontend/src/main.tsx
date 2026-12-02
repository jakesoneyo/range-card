import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { isAxiosError } from "axios";
import { BrowserRouter } from "react-router";
import "leaflet/dist/leaflet.css";
import "./index.css";
import App from "./App.tsx";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // 정적 큐레이션 데이터/전적 캐시라 짧은 재요청은 불필요 — 불필요한 API 트래픽 방지.
      staleTime: 60_000,
      refetchOnWindowFocus: false,
      // 404/400 같은 4xx는 재시도해도 결과가 같다 — 잘못된 슬러그에서 ~10초 대기하지 않도록 즉시 실패시킨다.
      retry: (failureCount, error) =>
        !(isAxiosError(error) && (error.response?.status ?? 500) < 500) &&
        failureCount < 3,
    },
  },
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
