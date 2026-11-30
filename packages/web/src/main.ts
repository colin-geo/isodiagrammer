import { registerFonts } from "@isodiagrammer/fonts/browser";
import { mount } from "svelte";
import App from "./App.svelte";
import "./app.css";

// The preview draws labels with the page's fonts; they must be the font the engine measured.
registerFonts();
mount(App, { target: document.getElementById("app") as HTMLElement });
