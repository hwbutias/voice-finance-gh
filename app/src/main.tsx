import "./native/install";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { applyLowData, loadLowData } from "./lowdata";
import "./styles.css";

// Before the first paint, so a data saver never downloads the font (?lowdata=1|0 as in App).
const lowDataQuery = new URLSearchParams(window.location.search).get("lowdata");
applyLowData(lowDataQuery === "1" || (lowDataQuery !== "0" && loadLowData()));

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
