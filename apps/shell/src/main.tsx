import { createRoot } from "react-dom/client";
import "@tabless/ui/tokens.css";
import "@tabless/ui/components.css";
import { App } from "./App.tsx";
import { Design } from "./Design.tsx";

createRoot(document.getElementById("root")!).render(location.pathname.startsWith("/design") ? <Design /> : <App />);
