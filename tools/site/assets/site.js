import { createSearch, excerpt, pieces } from "./fuzzy.js";

const root = document.documentElement;
const base = root.dataset.base ?? "/";

/** Light and dark: the system's own until the visitor chooses. */
function startTheme() {
  const dark = matchMedia("(prefers-color-scheme: dark)");
  document.querySelector("[data-theme-toggle]")?.addEventListener("click", () => {
    const now = root.dataset.theme ?? (dark.matches ? "dark" : "light");
    const next = now === "dark" ? "light" : "dark";
    root.dataset.theme = next;
    try {
      localStorage.setItem("theme", next);
    } catch {
      // Storage is off: the choice lasts for this page.
    }
  });
}

/** The visitor's system and processor, as far as the browser says. */
async function thisComputer() {
  const agent = navigator.userAgent;
  if (/Android|iPhone|iPad|CrOS/.test(agent) || navigator.maxTouchPoints > 1) {
    if (!/Windows/.test(agent)) return undefined;
  }
  const os = /Windows/.test(agent)
    ? "windows"
    : /Macintosh/.test(agent)
      ? "macos"
      : /Linux/.test(agent)
        ? "linux"
        : undefined;
  let hint = "";
  try {
    hint = (await navigator.userAgentData?.getHighEntropyValues(["architecture"]))?.architecture;
  } catch {
    // The browser keeps it to itself: use what most computers of the kind have.
  }
  const usual = os === "macos" || /aarch64|arm64/i.test(agent) ? "arm64" : "x64";
  const arch = hint === "arm" ? "arm64" : hint === "x86" ? "x64" : usual;
  return { os, arch };
}

/** Points the front page's button at the installer that fits; every other one stays listed. */
async function startDownload() {
  const button = document.querySelector("[data-download]");
  const computer = button && (await thisComputer());
  if (!computer?.os) return;
  const fit = document.querySelector(`[data-os="${computer.os}"][data-arch="${computer.arch}"]`);
  if (fit === null) return;
  button.href = fit.href;
  const icon = fit.querySelector(".icons").cloneNode(true);
  button.replaceChildren(icon, `Download for ${fit.dataset.says}`);
  fit.closest(".card")?.classList.add("yours");
}

/** Below this width the links at the top are a dropdown and the documentation menu a sidebar. */
const small = matchMedia("(max-width: 52rem)");

/** The links at the top, as a dropdown on a small screen. */
function startSiteMenu() {
  const button = document.querySelector(".site-menu-button");
  const nav = document.querySelector("#site-menu");
  const show = (open) => {
    nav.classList.toggle("open", open);
    button.setAttribute("aria-expanded", String(open));
  };
  button.addEventListener("click", () => show(!nav.classList.contains("open")));
  nav.addEventListener("click", () => show(false));
  document.addEventListener("click", (event) => {
    if (!nav.contains(event.target) && !button.contains(event.target)) show(false);
  });
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !nav.classList.contains("open")) return;
    show(false);
    button.focus();
  });
}

/**
 * The documentation menu: always there on a wide screen, and a sidebar that slides in on a small
 * one. While it is open the rest of the page cannot be reached, by a pointer or by the keyboard.
 */
function startDocsMenu() {
  const menu = document.querySelector("#menu");
  if (menu === null) return;
  const button = document.querySelector(".menu-button");
  const rest = document.querySelectorAll(".top, .menu-button, article.prose, .foot");
  const showCurrent = () => {
    const here = menu.querySelector("[aria-current]");
    if (here) menu.scrollTop = here.offsetTop - menu.clientHeight / 3;
  };
  const show = (open) => {
    root.classList.toggle("menu-open", open);
    button.setAttribute("aria-expanded", String(open));
    for (const part of rest) part.inert = open;
  };
  const close = () => {
    if (!root.classList.contains("menu-open")) return;
    show(false);
    button.focus();
  };
  button.addEventListener("click", () => {
    show(true);
    showCurrent();
    menu.querySelector("[data-menu-close]").focus();
  });
  for (const part of document.querySelectorAll("[data-menu-close]")) {
    part.addEventListener("click", close);
  }
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") close();
  });
  small.addEventListener("change", () => show(false));
  showCurrent();
}

/** The most results shown at once. */
const MOST = 20;

/** The search, with its index loaded the first time it is needed. */
let search;
const loadSearch = () => {
  search ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = `${base}assets/search.js`;
    script.onload = () => resolve(createSearch(window.SITE_SEARCH));
    script.onerror = reject;
    document.head.append(script);
  });
  return search;
};

/** Text with the words that were found marked in it. */
function marked(tag, text, words) {
  const element = document.createElement(tag);
  for (const piece of pieces(text, words)) {
    if (!piece.hit) {
      element.append(piece.text);
      continue;
    }
    const mark = document.createElement("mark");
    mark.textContent = piece.text;
    element.append(mark);
  }
  return element;
}

function resultItem({ entry, words }) {
  const item = document.createElement("li");
  const link = document.createElement("a");
  link.href = base + entry.u;
  const title = entry.h ? `${entry.p}: ${entry.h}` : entry.p;
  link.append(marked("strong", title, words), marked("span", excerpt(entry.t, words), words));
  item.append(link);
  return item;
}

function startSearch() {
  const dialog = document.querySelector("dialog.search");
  const input = dialog.querySelector("input");
  const status = dialog.querySelector(".search-status");
  const results = dialog.querySelector(".results");

  const show = async () => {
    const query = input.value;
    let found;
    try {
      found = (await loadSearch())(query);
    } catch {
      status.textContent = "Search could not be loaded. Use the list of pages instead.";
      return;
    }
    // Something else was typed while the index loaded: that search shows its own results.
    if (query !== input.value) return;
    results.replaceChildren(...found.slice(0, MOST).map(resultItem));
    dialog.scrollTop = 0;
    if (query.trim() === "") status.textContent = "";
    else if (found.length === 0) status.textContent = "Nothing found. Try another word.";
    else if (found.length > MOST) status.textContent = `The best ${MOST} of ${found.length} places`;
    else status.textContent = found.length === 1 ? "1 place" : `${found.length} places`;
  };

  const open = () => {
    dialog.showModal();
    input.select();
    loadSearch().catch(() => {});
  };
  document.querySelector("[data-search]")?.addEventListener("click", open);
  input.addEventListener("input", show);
  // Enter goes to the first result, in place of closing the dialog.
  input.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    results.querySelector("a")?.click();
  });
  // The arrow keys go through the results, and back up to the box.
  dialog.addEventListener("keydown", (event) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step === undefined) return;
    event.preventDefault();
    const stops = [input, ...results.querySelectorAll("a")];
    stops[stops.indexOf(document.activeElement) + step]?.focus();
  });
  results.addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
  document.addEventListener("keydown", (event) => {
    const typing = /^(?:INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName ?? "");
    const asked =
      (event.key === "/" && !typing) || (event.key === "k" && (event.metaKey || event.ctrlKey));
    if (!asked || dialog.open) return;
    event.preventDefault();
    open();
  });
}

/** Opens the folded parts of a release that a link points at. */
function startReleases() {
  const openTarget = () => {
    const target = document.getElementById(decodeURIComponent(location.hash.slice(1)));
    for (const part of target?.closest(".release")?.querySelectorAll(":scope > details") ?? []) {
      part.open = true;
    }
  };
  openTarget();
  addEventListener("hashchange", openTarget);
}

startTheme();
startDownload();
startSiteMenu();
startDocsMenu();
startSearch();
startReleases();
