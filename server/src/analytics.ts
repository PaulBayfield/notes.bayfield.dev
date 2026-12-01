// Umami's tracker, when configured (see config.ts): the tags added to the web app's head.

import { umami } from "./config.ts";

const attr = (v: string) => v.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/**
 * Runs in the browser on everything the tracker sends. Notes' page titles, and the slugs of Outline
 * links, are the notes' titles: neither leaves the page. Only known pages keep their path, with a
 * bare id; anything else (a share link, a sign-in address) counts as "/". Other sites' referrers
 * keep their origin only.
 */
const FILTER = String.raw`window.notesBeforeSend = function (type, payload) {
  var clean = function (value) {
    if (!value) return value;
    try {
      var url = new URL(value, location.origin);
      if (url.origin !== location.origin) return url.origin + "/";
      var m = url.pathname.match(/^\/(doc|collection)\/([^/]+)\/?$/);
      if (m) {
        var id = m[2].match(/(?:^|-)([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}|[0-9a-z]{10})$/i);
        return "/" + m[1] + (id ? "/" + id[1] : "");
      }
      var page = url.pathname.match(/^\/(drafts|archive|trash)\/?$/);
      return page ? "/" + page[1] : "/";
    } catch (e) {
      return "/";
    }
  };
  return Object.assign({}, payload, { title: "Notes", url: clean(payload.url), referrer: clean(payload.referrer) });
};`;

const tags = umami
  ? `<script>${FILTER}</script>` +
    `<script defer src="${attr(umami.scriptUrl)}" data-website-id="${attr(umami.websiteId)}" data-before-send="notesBeforeSend"` +
    (umami.hostUrl ? ` data-host-url="${attr(umami.hostUrl)}"` : "") +
    (umami.domains.length ? ` data-domains="${attr(umami.domains.join(","))}"` : "") +
    `></script>`
  : "";

/** The web app's page, with the tracker when there's one. */
export const withAnalytics = (html: string) => html.replace("</head>", () => `${tags}</head>`);
