import { subjectById } from "../../../data/subjects.js";
import { siteUrl } from "../site-routing.js";
import { bindSharedBeanUpdates, renderSharedBeans } from "./beans.js";
import { mountSubjectNavigationIcons } from "./icons.js";
import { createSubjectToolbarMarkup, replaceSubjectToolbars } from "./markup.js";

export function mountSubjectToolbar({ doc = document, target = window } = {}) {
  const html = doc.documentElement;
  if (html.dataset.subjectToolbarReady === "true") return true;
  const subject = subjectById(html.dataset.subject);
  if (!subject) return false;
  if (subject.id !== "chemistry" && html.dataset.subjectShellReady !== "true") return false;

  const shopHref = siteUrl("shop.html?subject=" + encodeURIComponent(subject.id));
  const portalHref = siteUrl("");
  const activeView = new URL(target.location.href).searchParams.get("view") || "home";
  const markup = createSubjectToolbarMarkup({ subject, shopHref, portalHref, activeView });

  if (subject.id === "chemistry") replaceSubjectToolbars(doc, markup);
  if (!doc.querySelector("[data-subject-toolbar=top]") || !doc.querySelector("[data-subject-toolbar=bottom]")) return false;
  mountSubjectNavigationIcons(doc);
  renderSharedBeans(doc, target.localStorage);
  bindSharedBeanUpdates(target, doc, target.localStorage);

  html.dataset.toolbarMaster = "chemistry";
  html.dataset.subjectToolbarReady = "true";
  return true;
}

export function startSubjectToolbar({ doc = document, target = window } = {}) {
  const attempt = () => {
    if (!mountSubjectToolbar({ doc, target })) target.requestAnimationFrame(attempt);
  };
  attempt();
  if (doc.readyState === "loading") {
    doc.addEventListener("DOMContentLoaded", mountJarSearch, { once: true });
  } else {
    mountJarSearch();
  }
}

function mountJarSearch() {
  const grid = document.querySelector("#trainingGrid, #subjectQuizGrid");
  if (!grid) return;
  const heading = grid.parentElement.querySelector(".section-heading");
  if (!heading || heading.querySelector(".jar-search")) return;
  const search = document.createElement("div");
  search.className = "jar-search";
  search.innerHTML = '<input type="search" aria-label="현재 단원에서 장독대 검색" placeholder="장독대 이름이나 주제 검색" enterkeyhint="search" autocomplete="off"><output aria-live="polite"></output>';
  heading.querySelector(":scope > p")?.remove();
  heading.append(search);
  const field = search.querySelector("input");
  const counter = search.querySelector("output");
  const clear = document.createElement("button");
  clear.className = "jar-search-reset";
  clear.type = "button";
  clear.textContent = "일치하는 장독대가 없어요. 검색어 지우기";
  grid.after(clear);
  const normalize = value => value.toLowerCase().replace(/\s+/g, "");
  function filter() {
    const term = normalize(field.value);
    let count = 0;
    let playable = 0;
    for (const card of grid.children) {
      const title = card.querySelector("h3")?.textContent || "";
      const topic = card.querySelector("p")?.textContent || "";
      const category = card.querySelector(".card-category, :scope > span")?.textContent || "";
      const action = card.querySelector("button:enabled");
      if (action && !action.hasAttribute("aria-label")) action.setAttribute("aria-label", title + " 난이도 선택");
      card.hidden = !normalize(title + topic + category).includes(term);
      if (!card.hidden) { count++; if (action) playable++; }
    }
    counter.textContent = count === playable ? count + "개" : playable + "개 가능";
    search.hidden = grid.childElementCount === 0;
    clear.hidden = count > 0 || !term || !grid.childElementCount;
  }
  clear.addEventListener("click", () => { field.value = ""; filter(); field.focus(); });
  field.addEventListener("input", filter);
  field.addEventListener("keydown", event => {
    if (event.key !== "Enter" || event.isComposing) return;
    const match = grid.querySelector("article:not([hidden]) button:enabled");
    if (!match) return;
    requestAnimationFrame(() => {
      match.focus({ preventScroll: true });
      match.click();
    });
  });
  document.addEventListener("keydown", event => {
    if (event.key !== "/" || event.ctrlKey || event.altKey || event.metaKey || event.isComposing ||
        event.target.matches("input, select, textarea, [contenteditable]") || document.querySelector("dialog[open]") ||
        !field.getClientRects().length) return;
    event.preventDefault();
    field.focus();
  });
  new MutationObserver(filter).observe(grid, { childList: true });
  filter();
  const hero = document.querySelector("#lobbyTop");
  if (hero) {
    hero.querySelector("h1").textContent = "화학 장독대";
    hero.querySelector("h1 + p").textContent = "두꺼비가 구멍을 막는 동안 정답을 맞혀 물을 가득 채워 주세요.";
  }
  const categories = document.querySelector("#categoryFilter, #subjectCategoryFilter");
  function revealCategory() {
    const control = categories?.querySelector('[aria-pressed="true"]');
    if (!control || categories.scrollWidth <= categories.clientWidth) return;
    const button = control.getBoundingClientRect();
    const rail = categories.getBoundingClientRect();
    categories.scrollLeft += button.left - rail.left - (rail.width - button.width) / 2;
  }
  categories?.addEventListener("click", revealCategory);
  document.addEventListener("click", event => {
    if (event.target.closest('[data-view-target="jars"],#chapterLinks button')) requestAnimationFrame(revealCategory);
  });
  requestAnimationFrame(revealCategory);
  const resetScroll = () => {
    document.querySelector(".lobby-app")?.scrollTo(0, 0);
    window.scrollTo(0, 0);
  };
  addEventListener("lobby:view-change", resetScroll);
  document.getElementById("chapterLinks")?.addEventListener("click", () => { field.value = ""; filter(); });
}
