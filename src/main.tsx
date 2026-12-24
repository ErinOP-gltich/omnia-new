import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";

// After a new deploy, an open tab may ask for a page file that no longer exists: reload once to pick up the new version.
addEventListener("vite:preloadError", () => {
  if (sessionStorage.getItem("omnia:reloaded")) return;
  sessionStorage.setItem("omnia:reloaded", "1");
  location.reload();
});

createRoot(document.getElementById("root")!).render(<App />);
