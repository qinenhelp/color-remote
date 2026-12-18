import { createRoot } from "react-dom/client";
import "@fontsource-variable/manrope";
import "./globals.css";
import Home from "./page";
createRoot(document.getElementById("root")!).render(<Home/>);