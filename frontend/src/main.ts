import { createApp } from "vue";
import { createPinia } from "pinia";
import App from "./App.vue";

import router from "./router";
import { setupSwUpdate } from "./js/swUpdate";

// Import Bootstrap and BootstrapVueNext CSS files
import "bootstrap/dist/css/bootstrap.css";
import "bootstrap-vue-next/dist/bootstrap-vue-next.css";
import "bootstrap-icons/font/bootstrap-icons.css";
// Nach Bootstrap: Abbildung auf die Design-Tokens (gewinnt bei gleicher Spezifität)
import "./assets/bootstrap-theme.css";

const app = createApp(App);

app.use(router);
app.use(createPinia());

setupSwUpdate(router);

// W.105: Schalter des zurückgebauten Versuchs W.104 (Stufe 2) entfernen
try {
  localStorage.removeItem("my-cookbook-header-variant");
} catch {
  // ohne localStorage nichts zu entfernen
}

// Global Vue error handler — prevents white screen on render errors
app.config.errorHandler = (err, instance, info) => {
  console.error(`[Vue Error] ${info}:`, err);
};

// Catch unhandled promise rejections (e.g. forgotten API .catch())
window.addEventListener("unhandledrejection", (event) => {
  console.error("[Unhandled Promise]", event.reason);
});

app.mount("#app");
