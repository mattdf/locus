import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "katex/dist/katex.min.css";
import "../styles.css";
import AndroidApp from "./AndroidApp";

createRoot(document.getElementById("root")!).render(<StrictMode><AndroidApp /></StrictMode>);
