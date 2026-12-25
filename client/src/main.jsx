import {MotionConfig} from 'framer-motion';
import '@fontsource-variable/inter';
import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import axios from "axios";
import App from "./App.jsx";
import { AuthProvider } from "./lib/auth/hooks/AuthProvider";
import "./index.css";
import "./styles/workspace.css";
import "./styles/product.css";
import "./styles/passage.css";
import "./styles/atlas.css";
import "./styles/logistics.css";
import "./styles/intelligence.css";


const applyTheme = (themeId) => {
  const html = document.documentElement;
  html.classList.remove("light");
  html.classList.add("dark");
  return themeId;
};

applyTheme("dark");

axios.defaults.withCredentials = true;

// Expose globally so Settings can use same function
window.__applyTheme = applyTheme;

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <MotionConfig reducedMotion="user"><App /></MotionConfig>
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>
);
