/** Every page and its path, plus the app-wide handlers (currency switch, retry, offline). */
import { mountAsk } from "./ask.js";
import { dropPage, enterPage, myTickets, ticketPage } from "./buyer.js";
import { docArticle, docsHome } from "./docs.js";
import { me, setCurrency, signOut, type Currency } from "./lib.js";
import { createDrop, dashboard, doorTab, gate, manageDrop, payouts, pickEvent, settings, ticketsTab } from "./organizer.js";
import { explore, howItWorks, landing, organizers, signIn, verify } from "./public.js";
import { cfoPage, checkPosterPage, posterStudio } from "./posters.js";
import { go, notFoundPage, render, root, route, startRouter } from "./router.js";
import { copy, flipTheme, notFound, publicPage, toast } from "./ui.js";

export async function startApp() {
  route(/^\/$/, landing);
  route(/^\/how-it-works$/, howItWorks);
  route(/^\/organizers$/, organizers);
  route(/^\/explore$/, explore);
  route(/^\/verify$/, verify);
  route(/^\/docs$/, docsHome);
  route(/^\/docs\/([\w-]+)$/, docArticle);
  route(/^\/signin$/, signIn);
  route(/^\/d\/([^/]+)$/, dropPage);
  route(/^\/d\/([^/]+)\/enter$/, enterPage);
  route(/^\/t\/(0x[0-9a-f]{64})$/, ticketPage);
  route(/^\/tickets$/, myTickets);
  route(/^\/app$/, (p, q) => dashboard(p, q));
  route(/^\/app\/drops$/, (p, q) => dashboard(p, q, true));
  route(/^\/app\/drops\/([^/]+)$/, manageDrop);
  route(/^\/app\/drops\/([^/]+)\/tickets$/, ticketsTab);
  route(/^\/app\/drops\/([^/]+)\/door$/, doorTab);
  route(/^\/app\/marketing$/, () => pickEvent("posters"));
  route(/^\/app\/agent$/, () => pickEvent("cfo"));
  route(/^\/app\/drops\/([^/]+)\/posters$/, posterStudio);
  route(/^\/posters\/check$/, checkPosterPage);
  route(/^\/app\/drops\/([^/]+)\/cfo$/, cfoPage);
  route(/^\/app\/create$/, createDrop);
  route(/^\/app\/payouts$/, payouts);
  route(/^\/app\/settings$/, settings);
  route(/^\/gate\/([^/]+)$/, gate);
  notFoundPage(() => void (root().innerHTML = publicPage("", notFound())));

  document.addEventListener("change", (ev) => {
    const el = ev.target as HTMLSelectElement;
    if (el.id === "cur") {
      setCurrency(el.value as Currency);
      void render();
    }
  });
  document.addEventListener("click", (ev) => {
    if ((ev.target as Element).closest?.("[data-retry]")) void render();
    const share = (ev.target as Element).closest?.<HTMLElement>("[data-share]");
    if (share) {
      const url = share.dataset.share!;
      if (navigator.share) void navigator.share({ url }).catch(() => undefined);
      else void copy(url, "Event link copied");
    }
    if ((ev.target as Element).closest?.("[data-theme-toggle]")) flipTheme();
    if ((ev.target as Element).closest?.("[data-signout]")) void signOut().then(() => { toast("Signed out"); go("/"); });
  });
  window.addEventListener("offline", () => toast("You're offline. Check your connection and try again.", "err"));
  window.addEventListener("online", () => toast("Back online"));
  mountAsk();
  await me(); // so the header knows who is signed in before the first page draws
  startRouter();
}
