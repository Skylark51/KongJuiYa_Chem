import { SUBJECTS } from "../../data/subjects.js";
import { quizzesForSubject } from "../../data/subject-quizzes.js";
import { siteUrl } from "./site-routing.js";

const grid = document.getElementById("subjectGrid");
const guide = document.getElementById("guide");
const start = document.getElementById("start");
const shop = document.getElementById("shop");
const recentKey = "kongjuiya:portal:recent";
const drawings = {
  chemistry: '<path d="M14 5h12m-9 0v11L6 32q-1 3 3 3h22q4 0 3-3L23 16V5M12 23q4-3 9 0t7-1"/><circle cx="23" cy="29" r="1"/><circle cx="16" cy="27" r=".5"/>',
  physics: '<ellipse cx="20" cy="20" rx="18" ry="7" transform="rotate(-38 20 20)"/><ellipse cx="20" cy="20" rx="18" ry="7" transform="rotate(38 20 20)"/><circle cx="20" cy="20" r="2" fill="currentColor"/>',
  biology: '<path d="M10 30C-1 12 22 12 33 5c1 15-3 29-23 25ZM5 36l21-21m-9 9v-7m-1 8h8"/>',
  "earth-science": '<circle cx="20" cy="20" r="15"/><path d="M6 14h28M6 26h28M20 5c-10 5-10 25 0 30 10-5 10-25 0-30Z" transform="rotate(23 20 20)"/>'
};
const counts = new Map(SUBJECTS.map(s => [s.id, quizzesForSubject(s.id).filter(q => q.implementation && q.status !== "planned").length]));
function refresh() {
  let recent;
  try { recent = localStorage.getItem(recentKey); } catch {}
  const subject = SUBJECTS.find(s => s.id === recent && counts.get(s.id)) || SUBJECTS.find(s => counts.get(s.id));
  if (!subject) { start.hidden = true; return; }
  start.href = siteUrl(subject.route + "?view=jars");
  start.textContent = subject.name + (recent === subject.id ? " 다시 열기" : " 장독대 고르기");
  start.dataset.id = subject.id;
  shop.href = siteUrl("shop.html?subject=" + subject.id);
}
function remember(id) {
  if (counts.get(id)) {
    try { localStorage.setItem(recentKey, id); } catch {}
  }
}
function subjectCard(subject, index) {
  const card = document.createElement("a");
  const count = counts.get(subject.id);
  card.className = "subject-card";
  card.dataset.subject = subject.id;
  card.dataset.theme = subject.theme;
  card.href = siteUrl(subject.route + (count ? "?view=jars" : ""));
  card.innerHTML = `
    <span class="symbol"><svg viewBox="0 0 40 40" aria-hidden="true">${drawings[subject.id] || ""}</svg></span>
    <span class="copy"><strong>${subject.name}</strong><small>${count ? "장독대 " + count + "개" : "문제 준비 중"}</small></span>
    <kbd aria-hidden="true">${index + 1}</kbd>
    <span class="arrow" aria-hidden="true">→</span>
  `;
  card.addEventListener("click", () => remember(subject.id));
  return card;
}
grid.replaceChildren(...SUBJECTS.map(subjectCard));
document.getElementById("count").textContent = "전체 " + [...counts.values()].reduce((n, x) => n + x, 0) + "개";
start.addEventListener("click", () => remember(start.dataset.id));
refresh();
window.addEventListener("pageshow", refresh);
document.getElementById("how").addEventListener("click", () => guide.showModal());
guide.addEventListener("click", e => { if (e.target === guide) guide.close(); });
window.addEventListener("keydown", e => {
  if (guide.open || e.defaultPrevented || e.repeat || e.isComposing || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
  if (!matchMedia("(hover: hover) and (pointer: fine)").matches || !/^[1-4]$/.test(e.key)) return;
  grid.children[Number(e.key) - 1]?.click();
});
