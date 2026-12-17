// The public pages (/s/…): a document or a collection shared with a link, for people without an account.
// The server puts the page's data in share.html (see server/src/methods/shares.ts).

import React from "react";
import ReactDOM from "react-dom/client";
import { setSharedPage } from "../lib/api";
import { SettingsProvider } from "../lib/settings";
import { SharePage, ShareNotFound, type ShareData } from "./SharePage";
import "@paulbayfield/ui/styles.css";
import "../notes.css";
import "../app.css";
import "../editor/editor.css";
import "./share.css";

const data = JSON.parse(document.getElementById("share-data")?.textContent || "null") as ShareData | null | string;
// Not filled in (opened without the server): nothing to show.
const page = data && typeof data === "object" ? data : null;
if (page) setSharedPage(`/s/${page.shareId}`);

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <SettingsProvider>{page ? <SharePage data={page} /> : <ShareNotFound />}</SettingsProvider>
  </React.StrictMode>,
);
