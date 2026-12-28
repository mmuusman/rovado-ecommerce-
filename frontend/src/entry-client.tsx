import { StrictMode } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { App } from "./app/App";
import { parseFilters, toParams } from "./lib/catalog";
import { hydrateQueries } from "./lib/query";
import "./styles/index.css";

const root = document.getElementById("root")!;
const data = document.getElementById("rovado-data")?.textContent;
if (data) hydrateQueries(JSON.parse(data) as Record<string, unknown>);
const app = (
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>
);
// Pages built ahead of time already contain their content; everything else starts empty.
// A filtered category shows other products than the page that was built, so it starts empty too.
const { pathname, search } = window.location;
const filtered =
  pathname.startsWith("/category/") && toParams(parseFilters(new URLSearchParams(search), null), true).size > 0;
if (root.dataset.path === pathname && !filtered) hydrateRoot(root, app);
else {
  root.replaceChildren();
  createRoot(root).render(app);
}
