import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
// Fonts are self-hosted in public/fonts (Mona Sans, Martian Mono): the app
// promises nothing leaves the device, and that includes the visitor's IP.
// glass.css first: Tailwind utilities (in index.css) must come later in the
// cascade so responsive helpers like `hidden md:flex` win over component
// display rules.
import "./styles/glass.css";
import "./index.css";
import App from "./App";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
