import React from "react"; import { createRoot } from "react-dom/client";
import App from "./App.jsx"; import Particles from "./Particles.jsx"; import "./style.css";
createRoot(document.getElementById("root")).render(<><Particles /><App /></>);
