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

/** Loads the search index the first time it is needed. */
let index;
const searchIndex = () => {
  index ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = `${base}assets/search.js`;
    script.onload = () => resolve(window.SITE_SEARCH);
    script.onerror = reject;
    document.head.append(script);
  });
  return index;
};

/** How well an entry fits: a word in a title counts for more than one in the text. */
function scoreOf(entry, words) {
  let score = 0;
  for (const word of words) {
    const inPage = entry.p.toLowerCase().includes(word);
    const inHeading = entry.h.toLowerCase().includes(word);
    const inText = entry.t.toLowerCase().includes(word);
    if (!inPage && !inHeading && !inText) return 0;
    score += (inPage ? 6 : 0) + (inHeading ? 8 : 0) + (inText ? 1 : 0);
  }
  return score;
}

/** The text around the first word found. */
function excerpt(text, words) {
  const at = Math.max(0, text.toLowerCase().indexOf(words[0]));
  const from = Math.max(0, at - 50);
  return `${from > 0 ? "…" : ""}${text.slice(from, from + 150)}${text.length > from + 150 ? "…" : ""}`;
}

function resultItem(entry, words) {
  const item = document.createElement("li");
  const link = document.createElement("a");
  link.href = base + entry.u;
  const title = document.createElement("strong");
  title.textContent = entry.h ? `${entry.p}: ${entry.h}` : entry.p;
  const text = document.createElement("span");
  text.textContent = excerpt(entry.t, words);
  link.append(title, text);
  item.append(link);
  return item;
}

function startSearch() {
  const dialog = document.querySelector("dialog.search");
  const input = dialog.querySelector("input");
  const status = dialog.querySelector(".search-status");
  const results = dialog.querySelector(".results");

  const show = async () => {
    const words = input.value.toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      results.replaceChildren();
      status.textContent = "";
      return;
    }
    let entries;
    try {
      entries = await searchIndex();
    } catch {
      status.textContent = "Search could not be loaded. Use the list of pages instead.";
      return;
    }
    const found = entries
      // The index is in the menu's order, guides first: a page near its end counts for less.
      .map((entry, at) => ({
        entry,
        score: scoreOf(entry, words) * (1 - (0.8 * at) / entries.length),
      }))
      .filter(({ score }) => score > 0)
      .sort((a, b) => b.score - a.score);
    results.replaceChildren(...found.slice(0, 20).map(({ entry }) => resultItem(entry, words)));
    status.textContent =
      found.length === 0
        ? "Nothing found. Try another word."
        : found.length > 20
          ? `The best 20 of ${found.length} places`
          : `${found.length} ${found.length === 1 ? "place" : "places"}`;
  };

  const open = () => {
    dialog.showModal();
    input.select();
    searchIndex().catch(() => {});
  };
  document.querySelector("[data-search]")?.addEventListener("click", open);
  input.addEventListener("input", show);
  // Enter goes to the first result, in place of closing the dialog.
  input.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    results.querySelector("a")?.click();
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
