import "../native/install";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { installTapFeedback } from "../feedback/tap";
import { AssistPopup } from "./AssistPopup";
import "../styles.css";

installTapFeedback();
const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");
createRoot(root).render(
  <StrictMode>
    <AssistPopup />
  </StrictMode>,
);
