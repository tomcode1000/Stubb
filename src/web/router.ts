/** A tiny history router: links navigate without reloads, and each page can register cleanup (timers, camera). */
export type Page = (params: string[], query: URLSearchParams) => Promise<void> | void;

const routes: [RegExp, Page][] = [];
let cleanups: (() => void)[] = [];
let fallback: Page = () => {};

export const route = (pattern: RegExp, page: Page) => routes.push([pattern, page]);
export const notFoundPage = (page: Page) => (fallback = page);
export const onLeave = (f: () => void) => cleanups.push(f);
export const root = () => document.getElementById("app")!;

/** Repeats `f` every `ms` until the page changes. */
export function every(ms: number, f: () => void) {
  const id = window.setInterval(f, ms);
  onLeave(() => clearInterval(id));
}

export async function render() {
  for (const f of cleanups) f();
  cleanups = [];
  const url = new URL(location.href);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  for (const [re, page] of routes) {
    const m = path.match(re);
    if (m) {
      await page(m.slice(1).map(decodeURIComponent), url.searchParams);
      return;
    }
  }
  await fallback([], url.searchParams);
}

export function go(path: string, replace = false) {
  if (replace) history.replaceState(null, "", path);
  else history.pushState(null, "", path);
  window.scrollTo(0, 0);
  void render();
}

export function startRouter() {
  document.addEventListener("click", (ev) => {
    const a = (ev.target as Element).closest?.("a");
    if (!a || a.target || a.hasAttribute("download") || ev.metaKey || ev.ctrlKey || ev.shiftKey) return;
    const url = new URL(a.href, location.href);
    if (url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
    ev.preventDefault();
    if (url.pathname === location.pathname && url.hash) return void document.querySelector(url.hash)?.scrollIntoView({ behavior: "smooth" });
    go(url.pathname + url.search);
  });
  window.addEventListener("popstate", () => void render());
  void render();
}
