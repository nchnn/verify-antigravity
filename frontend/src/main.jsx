/*
 * File: main.jsx
 * Created: 2026-12-13 11:55 PM
 * Last Modified: 2026-12-13 11:55 PM
 * React 19 entry point.
 */

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles/index.css";
import App from "./App.jsx";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <App />
  </StrictMode>
);
