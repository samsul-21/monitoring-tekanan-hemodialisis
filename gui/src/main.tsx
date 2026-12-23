
  import { createRoot } from "react-dom/client";
  import App from "./app/App.tsx";
  import { EspProvider } from "./app/lib/espContext.tsx";
  import { SessionProvider } from "./app/lib/sessionContext.tsx";
  import "./styles/index.css";

  createRoot(document.getElementById("root")!).render(
    <EspProvider>
      <SessionProvider>
        <App />
      </SessionProvider>
    </EspProvider>,
  );
  