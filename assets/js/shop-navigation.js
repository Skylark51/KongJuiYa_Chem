import { GameStorage } from "./storage.js";
import { mountHistoricalBgm } from "./historical-bgm.js";
import { CosmeticSystem, COSMETIC_STORAGE_KEY } from "./cosmetic-system.js";
import { SHOP_CATEGORIES, SHOP_ITEMS, SHOP_ITEM_MAP } from "../../data/shop-catalog.js";

const META = Object.freeze({
  tool: ["KONGJUI TOOLS", "물을 뜰 바가지를 골라 보세요.", "器"],
  outfit: ["KONGJUI OUTFITS", "옷장에서 먼저 입어볼 수 있어요.", "衣"],
  toad: ["TOAD SKINS", "독 밑을 든든히 지켜 줄 두꺼비를 고르세요.", "蛙"],
  jar: ["JAR SKINS", "마당에 놓을 독을 골라 보세요.", "甕"]
});

const SWATCHES = Object.freeze({
  wood: ["#684426", "#c48a50"],
  brass: ["#74531b", "#e8c35c"],
  celadon: ["#35675f", "#9ccbbd"],
  moon: ["#202443", "#747fd0"],
  underlayer: ["#ece8df", "#ffffff"],
  "classic-red": ["#6f2024", "#c95652"],
  "blue-scholar": ["#17335f", "#4a7fa5"],
  "field-green": ["#365e31", "#75944f"],
  "royal-night": ["#17172e", "#5f3d70"],
  "field-brown": ["#56643b", "#9bad69"],
  "gold-worker": ["#9a6c1d", "#e1c452"],
  "jade-guard": ["#246b58", "#60b88a"],
  "star-night": ["#19162d", "#4f3c79"],
  onggi: ["#4b2d23", "#a25f3f"],
  "moon-white": ["#b8bdc5", "#f3efe3"],
  "night-lacquer": ["#0d0d13", "#4e315c"]
});

const ASSET_VERSION = "20260815-blue-scholar-current-preview1";
// The shop and wardrobe use static full-body previews. Blue scholar must
// stay visually identical to the current 30-frame gameplay art, so its preview
// is extracted from that canonical current-design sheet rather than the legacy cutout.
const OUTFIT_ART = Object.freeze({
  underlayer: `assets/그림/공용/원본/콩쥐/속옷/기본-오려내기.png?v=${ASSET_VERSION}`,
  "classic-red": `assets/그림/공용/원본/콩쥐/고전-홍색-한복/기본-오려내기.png?v=${ASSET_VERSION}`,
  "blue-scholar": `assets/art/game-scene-v2/kongjwi/blue-scholar/preview.png?v=${ASSET_VERSION}`,
  "field-green": `assets/그림/공용/원본/콩쥐/농사일-작업복/기본-오려내기.png?v=${ASSET_VERSION}`,
  "royal-night": `assets/그림/공용/원본/콩쥐/야간-궁중복/기본-오려내기.png?v=${ASSET_VERSION}`
});
const UNDERLAYER_ART = `assets/그림/공용/원본/콩쥐/속옷/기본-오려내기.png?v=${ASSET_VERSION}`;
const OUTFIT_SPRITE_KEYS = new Set();
const OUTFIT_SPRITE_FRAME_COUNT = 8;
const OUTFIT_GRID_SPECS = Object.freeze({});
const OUTFIT_GRID_PREVIEW_CACHE = new Map();
const SPRITE_OVERRIDE_PROPERTIES = Object.freeze([
  "position", "left", "bottom", "width", "height", "max-width", "max-height",
  "padding", "object-fit", "object-position", "transform"
]);

const JAR_ART = Object.freeze({
  onggi: "assets/그림/콩상점/상품/장독대/옹기/미리보기-두꺼비-없음.png?v=20260805-jar-clean2",
  celadon: "assets/그림/콩상점/상품/장독대/청자/미리보기-두꺼비-없음.png?v=20260805-jar-clean2",
  "moon-white": "assets/그림/콩상점/상품/장독대/달빛-백색/미리보기-두꺼비-없음.png?v=20260805-jar-clean2",
  "night-lacquer": "assets/그림/콩상점/상품/장독대/밤-칠기/미리보기-두꺼비-없음.png?v=20260805-jar-clean2"
});

const TOAD_ASSET_VERSION = "20260812-toad-skins2";
const TOAD_ART = Object.freeze({
  "field-brown": `assets/그림/공용/원본/두꺼비/기본-갈색.png?v=${TOAD_ASSET_VERSION}`,
  "gold-worker": `assets/그림/게임-장면/두꺼비/스킨/황금-일꾼.png?v=${TOAD_ASSET_VERSION}`,
  "jade-guard": `assets/그림/게임-장면/두꺼비/스킨/비취-수호.png?v=${TOAD_ASSET_VERSION}`,
  "star-night": `assets/그림/게임-장면/두꺼비/스킨/별밤.png?v=${TOAD_ASSET_VERSION}`
});

// Settings and shop transactions must share the same in-memory save.
export const storage = new GameStorage();
const cosmetics = new CosmeticSystem(storage);
export const bgm = mountHistoricalBgm({ initialVolume: storage.data.settings?.volume ?? 0.5 });
const byId = id => document.getElementById(id);
const formatNumber = value => Math.max(0, Math.floor(Number(value) || 0)).toLocaleString("ko-KR");
const rootUrl = `${location.pathname}${location.search}`;

let activeCategory = null;
let statusTimer = 0;
let previewOutfitId = null;
let wardrobeReturnFocus = null;

const itemsFor = categoryId => SHOP_ITEMS.filter(item => item.category === categoryId);
const categoryFor = categoryId => SHOP_CATEGORIES.find(category => category.id === categoryId);
const ownedCount = categoryId => itemsFor(categoryId).filter(item => cosmetics.card(item.id).owned).length;
const outfitItems = () => itemsFor("outfit");
const isOutfitSprite = visualKey => OUTFIT_SPRITE_KEYS.has(visualKey);
const gridSpecFor = visualKey => OUTFIT_GRID_SPECS[visualKey] || null;
const isGridOutfitSprite = visualKey => Boolean(gridSpecFor(visualKey));

function applySwatch(node, item) {
  const [first, second] = SWATCHES[item.visualKey] || ["#60422d", "#b78258"];
  node.style.setProperty("--swatch-a", first);
  node.style.setProperty("--swatch-b", second);
}

function sourceCandidates(versionedSource) {
  return [...new Set([versionedSource, versionedSource.split("?")[0]])];
}

function createImage(source, className, label, onFailure) {
  const image = new Image();
  image.className = className;
  image.alt = label;
  image.draggable = false;
  image.decoding = "async";
  image.loading = "eager";
  image.fetchPriority = "high";

  const candidates = sourceCandidates(source);
  let candidateIndex = 0;
  image.addEventListener("error", () => {
    candidateIndex += 1;
    if (candidateIndex < candidates.length) {
      image.src = candidates[candidateIndex];
      return;
    }
    onFailure?.(candidates);
  });
  image.src = candidates[candidateIndex];
  return image;
}

function clearSpriteFrameStyles(image) {
  SPRITE_OVERRIDE_PROPERTIES.forEach(property => image.style.removeProperty(property));
  image.removeAttribute("data-sprite-preview");
  delete image.dataset.gridPreviewReady;
}

function applySpriteFrameStyles(image, container, { wardrobe = false } = {}) {
  const halfFramePercent = 100 / (OUTFIT_SPRITE_FRAME_COUNT * 2);
  container.style.position = "relative";
  container.style.overflow = "hidden";
  image.dataset.spritePreview = "first-frame";
  image.style.setProperty("position", "absolute", "important");
  image.style.setProperty("left", "50%", "important");
  image.style.setProperty("bottom", wardrobe ? "12px" : "0", "important");
  image.style.setProperty("width", "auto", "important");
  image.style.setProperty("height", wardrobe ? "calc(100% - 24px)" : "100%", "important");
  image.style.setProperty("max-width", "none", "important");
  image.style.setProperty("max-height", "none", "important");
  image.style.setProperty("padding", "0", "important");
  image.style.setProperty("object-fit", "fill", "important");
  image.style.setProperty("object-position", "left bottom", "important");
  image.style.setProperty("transform", `translateX(-${halfFramePercent}%)`, "important");
}

function renderGridSpritePreview(image, visualKey, frame = 0) {
  const spec = gridSpecFor(visualKey);
  if (!spec || image.dataset.gridPreviewReady === "true") return false;
  const width = image.naturalWidth;
  const height = image.naturalHeight;
  if (!width || !height) return false;

  const columns = Math.max(1, Number(spec.columns) || 1);
  const rows = Math.max(1, Number(spec.rows) || 1);
  const frameCount = columns * rows;
  const index = Math.max(0, Math.min(frameCount - 1, Number(frame) || 0));
  const column = index % columns;
  const row = Math.floor(index / columns);
  const cacheKey = `${visualKey}:${ASSET_VERSION}:${index}:${width}x${height}`;

  let previewSource = OUTFIT_GRID_PREVIEW_CACHE.get(cacheKey);
  if (!previewSource) {
    // Partition the source using integer pixel boundaries. 1024px is not
    // divisible by five, so percentage/background slicing creates visible
    // slivers. Rounded cumulative boundaries assign every source pixel to
    // exactly one frame without gaps or overlap.
    const x0 = Math.round(column * width / columns);
    const x1 = Math.round((column + 1) * width / columns);
    const y0 = Math.round(row * height / rows);
    const y1 = Math.round((row + 1) * height / rows);
    const frameWidth = Math.max(1, x1 - x0);
    const frameHeight = Math.max(1, y1 - y0);
    const canvas = document.createElement("canvas");
    canvas.width = frameWidth;
    canvas.height = frameHeight;
    const context = canvas.getContext("2d", { alpha: true });
    if (!context) return false;
    context.clearRect(0, 0, frameWidth, frameHeight);
    context.drawImage(
      image,
      x0, y0, frameWidth, frameHeight,
      0, 0, frameWidth, frameHeight
    );
    previewSource = canvas.toDataURL("image/png");
    OUTFIT_GRID_PREVIEW_CACHE.set(cacheKey, previewSource);
  }

  clearSpriteFrameStyles(image);
  image.dataset.gridPreviewReady = "true";
  image.dataset.spritePreview = "grid-first-frame";
  image.src = previewSource;
  return true;
}

function createOutfitAsset(item) {
  const versionedSource = OUTFIT_ART[item.visualKey];
  if (!versionedSource) throw new Error(`Missing Kongjwi outfit mapping: ${item.visualKey}`);

  const asset = document.createElement("span");
  asset.className = "shop-asset shop-asset-outfit is-authored-kongjwi";
  asset.dataset.visualKey = item.visualKey;
  asset.dataset.assetState = "loading";
  asset.setAttribute("aria-hidden", "true");

  const image = createImage(versionedSource, "shop-kongjwi-image", "", candidates => {
    asset.dataset.assetState = "error";
    console.error(`[콩 상점] 의상 PNG를 불러오지 못했습니다: ${candidates.join(", ")}`);
    image.remove();
    const error = document.createElement("span");
    error.className = "shop-asset-error";
    error.textContent = `${item.title} 이미지 로드 실패`;
    asset.append(error);
  });
  if (isOutfitSprite(item.visualKey) && !isGridOutfitSprite(item.visualKey)) applySpriteFrameStyles(image, asset);
  image.addEventListener("load", () => {
    if (isGridOutfitSprite(item.visualKey) && renderGridSpritePreview(image, item.visualKey)) return;
    asset.dataset.assetState = "ready";
  });
  asset.append(image);
  return asset;
}

function createJarAsset(item) {
  const versionedSource = JAR_ART[item.visualKey];
  if (!versionedSource) throw new Error(`Missing jar thumbnail mapping: ${item.visualKey}`);

  const asset = document.createElement("span");
  asset.className = "shop-asset shop-asset-jar is-authored-jar";
  asset.dataset.visualKey = item.visualKey;
  asset.dataset.assetState = "loading";
  asset.setAttribute("aria-hidden", "true");
  asset.style.width = "100%";
  asset.style.height = "100%";
  asset.style.aspectRatio = "auto";
  asset.style.overflow = "visible";

  const image = createImage(versionedSource, "shop-jar-image", "", candidates => {
    asset.dataset.assetState = "error";
    console.error(`[콩 상점] 장독대 이미지를 불러오지 못했습니다: ${candidates.join(", ")}`);
    image.remove();
  });
  image.addEventListener("load", () => {
    asset.dataset.assetState = "ready";
  });
  image.style.position = "static";
  image.style.display = "block";
  image.style.width = "100%";
  image.style.maxWidth = "100%";
  image.style.height = "100%";
  image.style.objectFit = "contain";
  image.style.objectPosition = "center";

  asset.append(image);
  return asset;
}

function createSpriteAsset(item, itemIndex) {
  const asset = document.createElement("span");
  asset.className = `shop-asset shop-asset-${item.category}`;
  asset.dataset.visualKey = item.visualKey;
  asset.setAttribute("aria-hidden", "true");
  asset.style.setProperty("--sprite-y", `${itemIndex * 100 / 3}%`);
  return asset;
}

function createToadAsset(item) {
  const versionedSource = TOAD_ART[item.visualKey];
  if (!versionedSource) throw new Error(`Missing toad skin mapping: ${item.visualKey}`);
  const image = createImage(versionedSource, "shop-asset shop-asset-toad", item.title, candidates => {
    console.error(`[Bean shop] Failed to load toad skin: ${candidates.join(", ")}`);
    image.remove();
  });
  image.dataset.visualKey = item.visualKey;
  image.style.objectFit = "contain";
  image.style.objectPosition = "center";
  return image;
}

function createAsset(item) {
  if (item.category === "outfit") return createOutfitAsset(item);
  if (item.category === "toad") return createToadAsset(item);

  const categoryItems = itemsFor(item.category);
  const itemIndex = Math.max(0, categoryItems.findIndex(entry => entry.id === item.id));
  if (item.category === "jar") return createJarAsset(item);
  return createSpriteAsset(item, itemIndex);
}

function showStatus(message, kind = "normal") {
  const node = byId("shopStatus");
  clearTimeout(statusTimer);
  node.textContent = message;
  node.dataset.kind = kind;
  node.classList.add("is-visible");
  statusTimer = setTimeout(() => node.classList.remove("is-visible"), 2300);
}

function updateWallet() {
  byId("shopBeans").textContent = formatNumber(cosmetics.beans());
  byId("ownedCount").textContent = `보유 ${cosmetics.data.owned.length} / ${SHOP_ITEMS.length}`;
}

function actionFor(item) {
  const card = cosmetics.card(item.id);
  if (card.equipped) return ["장착 중", true, true];
  if (card.owned) return ["장착", false, true];
  return [card.affordable ? "구매" : formatNumber(item.price - cosmetics.beans()) + "개 부족", !card.affordable, false];
}

function currentWardrobeItem() {
  return SHOP_ITEM_MAP[previewOutfitId || "outfit_underlayer"] || null;
}

function setWardrobeImage(source, label, visualKey = "underlayer") {
  const image = byId("outfitWardrobeImage");
  const stage = image.parentElement;
  const candidates = sourceCandidates(source);
  let index = 0;
  clearSpriteFrameStyles(image);
  if (isOutfitSprite(visualKey) && !isGridOutfitSprite(visualKey) && stage) applySpriteFrameStyles(image, stage, { wardrobe: true });
  image.dataset.assetState = "loading";
  image.alt = label;
  image.onload = () => {
    if (isGridOutfitSprite(visualKey) && renderGridSpritePreview(image, visualKey)) return;
    image.dataset.assetState = "ready";
  };
  image.onerror = () => {
    index += 1;
    if (index < candidates.length) {
      image.src = candidates[index];
      return;
    }
    image.dataset.assetState = "error";
    showStatus(`${label} 이미지를 불러오지 못했습니다.`, "error");
  };
  image.src = candidates[index];
}

function renderWardrobeOptions() {
  const options = byId("outfitWardrobeOptions");
  const underlayer = document.createElement("button");
  underlayer.type = "button";
  underlayer.className = "outfit-wardrobe-option is-underlayer";
  underlayer.classList.toggle("is-selected", (previewOutfitId || "outfit_underlayer") === "outfit_underlayer");
  underlayer.classList.toggle("is-equipped", cosmetics.isEquipped("outfit_underlayer"));
  underlayer.setAttribute("aria-pressed", String((previewOutfitId || "outfit_underlayer") === "outfit_underlayer"));
  underlayer.innerHTML = "<span>보유</span><strong>기본 차림</strong>";
  underlayer.addEventListener("click", () => {
    previewOutfitId = "outfit_underlayer";
    renderWardrobe();
  });

  const outfitButtons = outfitItems().filter(item => item.id !== "outfit_underlayer").map(item => {
    const card = cosmetics.card(item.id);
    const button = document.createElement("button");
    button.type = "button";
    button.className = "outfit-wardrobe-option";
    button.classList.toggle("is-selected", previewOutfitId === item.id);
    button.classList.toggle("is-equipped", card.equipped);
    button.dataset.itemId = item.id;
    button.setAttribute("aria-pressed", String(previewOutfitId === item.id));
    button.innerHTML = `<span>${card.owned ? "보유" : `콩 ${formatNumber(item.price)}`}</span><strong>${item.title}</strong>`;
    button.addEventListener("click", () => {
      previewOutfitId = item.id;
      renderWardrobe();
    });
    return button;
  });

  const focusOption = options.contains(document.activeElement);
  options.replaceChildren(underlayer, ...outfitButtons);
  if (focusOption) options.querySelector('[aria-pressed="true"]')?.focus();

}

function renderWardrobe() {
  const selected = currentWardrobeItem();
  const title = byId("outfitWardrobeSelection");
  const detail = byId("outfitWardrobeDetail");
  const equipButton = byId("outfitWardrobeEquip");

  if (!selected) {
    title.textContent = "속옷 상태";
    detail.textContent = "옷을 입히기 전의 콩쥐입니다. 아래에서 의상을 골라 입어볼 수 있습니다.";
    equipButton.textContent = "의상을 선택하세요";
    equipButton.disabled = true;
    setWardrobeImage(UNDERLAYER_ART, "속옷 상태의 콩쥐 전신", "underlayer");
  } else {
    const card = cosmetics.card(selected.id);
    title.textContent = selected.title;
    detail.textContent = card.equipped ? "지금 입고 있는 옷이에요."
      : card.owned ? "장착하면 다음 퀴즈에서 이 옷을 입어요."
      : "상점에서 콩 " + formatNumber(selected.price) + "개로 구매할 수 있어요.";
    if (card.equipped) {
      equipButton.textContent = "현재 장착 중";
      equipButton.disabled = true;
    } else if (card.owned) {
      equipButton.textContent = "이 옷 장착";
      equipButton.disabled = false;
    } else {
      equipButton.textContent = "구매 후 장착 가능";
      equipButton.disabled = true;
    }
    setWardrobeImage(OUTFIT_ART[selected.visualKey], `${selected.title}을 입은 콩쥐 전신`, selected.visualKey);
  }

  renderWardrobeOptions();
}

function openWardrobe(item = null, trigger = null) {
  const dialog = byId("outfitWardrobeDialog");
  wardrobeReturnFocus = trigger || document.activeElement;
  previewOutfitId = item?.category === "outfit" ? item.id : (cosmetics.equipped("outfit") || "outfit_underlayer");
  renderWardrobe();
  if (!dialog.open) dialog.showModal();
  byId("outfitWardrobeOptions").querySelector('[aria-pressed="true"]')
    ?.scrollIntoView({ block: "nearest", inline: "center" });
}

function equipWardrobeSelection() {
  const item = currentWardrobeItem();
  if (!item) return;
  const card = cosmetics.card(item.id);
  if (!card.owned) {
    showStatus("먼저 해당 의상을 구매해야 합니다.", "error");
    return;
  }

  const result = cosmetics.equip(item.id);
  if (result.ok) showStatus(`${item.title} 장착 완료`, "success");
  else showStatus("의상을 장착하지 못했습니다.", "error");

  updateWallet();
  renderHub();
  if (activeCategory) renderProducts();
  renderWardrobe();
}

function createCategoryCard(category) {
  const categoryItems = itemsFor(category.id);
  const equipped = SHOP_ITEM_MAP[cosmetics.equipped(category.id)] || categoryItems[0];
  const [, , symbol] = META[category.id];
  const button = document.createElement("button");

  button.type = "button";
  button.className = "shop-category-card";
  button.dataset.category = category.id;
  button.setAttribute("aria-label", `${category.label} 열기. 현재 ${equipped.title} 장착 중.`);
  applySwatch(button, equipped);

  const top = document.createElement("span");
  top.className = "shop-category-card-top";

  const label = document.createElement("span");
  label.className = "shop-category-card-label";
  label.innerHTML = `<span class="shop-category-symbol">${symbol}</span><strong>${category.label}</strong>`;

  const count = document.createElement("span");
  count.className = "shop-category-count";
  count.textContent = `${ownedCount(category.id)} / ${categoryItems.length}`;
  top.append(label, count);

  const visual = document.createElement("span");
  visual.className = category.id === "jar"
    ? "shop-category-visual shop-jar-visual"
    : "shop-category-visual";
  visual.dataset.category = category.id;
  if (category.id === "outfit") {
    visual.style.background = "transparent";
    visual.style.borderColor = "rgba(255, 255, 255, 0.07)";
  }
  visual.append(createAsset(equipped));

  const bottom = document.createElement("span");
  bottom.className = "shop-category-card-bottom";

  const current = document.createElement("span");
  current.innerHTML = `<small>현재 장착</small><b>${equipped.title}</b>`;

  const arrow = document.createElement("span");
  arrow.className = "shop-category-arrow";
  arrow.textContent = "→";
  bottom.append(current, arrow);

  button.append(top, visual, bottom);
  button.addEventListener("click", () => openCategory(category.id, true));
  return button;
}

function renderHub() {
  byId("shopCategories").replaceChildren(...SHOP_CATEGORIES.map(createCategoryCard));
}

function createProductCard(item) {
  const cardData = cosmetics.card(item.id);
  const [label, disabled, isOwned] = actionFor(item);
  const card = document.createElement("article");

  card.className = `shop-item shop-item-${item.category}`;
  card.dataset.category = item.category;
  card.dataset.itemId = item.id;
  card.classList.toggle("is-equipped", cardData.equipped);
  card.tabIndex = -1;
  card.title = item.description;
  applySwatch(card, item);

  const visual = document.createElement("div");
  visual.className = item.category === "jar"
    ? "shop-item-visual shop-jar-visual"
    : "shop-item-visual";
  visual.dataset.category = item.category;
  if (item.category === "outfit") {
    visual.style.background = "transparent";
    visual.style.borderColor = "rgba(255, 255, 255, 0.07)";
  }
  visual.append(createAsset(item));

  const copy = document.createElement("div");
  copy.className = "shop-item-copy";

  const heading = document.createElement("h3");
  heading.textContent = item.title;

  const meta = document.createElement("div");
  meta.className = "shop-item-meta";
  meta.innerHTML = `<span class="shop-rarity">${item.rarity}</span><span class="shop-price">${item.price ? `콩 ${formatNumber(item.price)}` : "기본 지급"}</span>`;
  copy.append(heading, meta);

  const actionButton = document.createElement("button");
  actionButton.type = "button";
  actionButton.className = "shop-item-action";
  actionButton.textContent = label;
  actionButton.disabled = disabled;
  actionButton.classList.toggle("is-owned", isOwned);
  actionButton.setAttribute("aria-label", item.title + " " + label);
  actionButton.addEventListener("click", () => {
    if (cardData.owned) purchaseOrEquip(item);
    else reviewPurchase(item);
  });

  const actions = document.createElement("div");
  actions.className = "shop-item-actions";
  if (item.category === "outfit") {
    const tryOnButton = document.createElement("button");
    tryOnButton.type = "button";
    tryOnButton.className = "shop-item-try-on";
    tryOnButton.textContent = "입어보기";
    tryOnButton.setAttribute("aria-label", `${item.title} 입어보기`);
    tryOnButton.addEventListener("click", event => openWardrobe(item, event.currentTarget));
    actions.append(tryOnButton);
  }
  actions.append(actionButton);

  card.append(visual, copy, actions);
  return card;
}

function renderProducts() {
  const category = categoryFor(activeCategory);
  if (!category) return;

  const categoryItems = itemsFor(category.id);
  const [eyebrow, description] = META[category.id];
  const grid = byId("shopGrid");
  const wardrobeButton = byId("openOutfitWardrobe");

  byId("categoryEyebrow").textContent = eyebrow;
  byId("categoryTitle").textContent = category.label;
  byId("categoryDescription").textContent = description;
  byId("categoryOwnedCount").textContent = `${ownedCount(category.id)} / ${categoryItems.length}`;
  wardrobeButton.hidden = category.id !== "outfit";
  grid.dataset.category = category.id;
  grid.replaceChildren(...categoryItems.map(createProductCard));
}

function showHome() {
  const previous = activeCategory;
  activeCategory = null;
  byId("shopHomeView").hidden = false;
  byId("shopCategoryView").hidden = true;
  byId("openOutfitWardrobe").hidden = true;
  byId("shopGrid").removeAttribute("data-category");
  renderHub();
  if (previous) byId("shopCategories").querySelector('[data-category="' + previous + '"]')?.focus();
}

function showCategory(categoryId) {
  if (!categoryFor(categoryId)) return showHome();
  activeCategory = categoryId;
  byId("shopHomeView").hidden = true;
  byId("shopCategoryView").hidden = false;
  renderProducts();
  byId("shopGrid").scrollTop = 0;
  byId("categoryTitle").focus({ preventScroll: true });
}

function openCategory(categoryId, push = false) {
  if (!categoryFor(categoryId)) return;
  if (push) history.pushState({ shopCategory: categoryId }, "", `${rootUrl}#${categoryId}`);
  showCategory(categoryId);
}

function route() {
  const categoryId = location.hash.slice(1);
  categoryFor(categoryId) ? showCategory(categoryId) : showHome();
}

function reviewPurchase(item) {
  const dialog = byId("shopPurchase");
  const balance = cosmetics.beans();
  if (dialog.open || balance < item.price || cosmetics.owns(item.id)) return;
  byId("purchaseTitle").textContent = item.title + " 구매";
  byId("purchaseInfo").textContent = "콩 " + formatNumber(item.price) + "개를 쓰고 바로 장착할까요?";
  byId("purchaseBalance").textContent = "보유 " + formatNumber(balance) + "개  →  구매 후 " + formatNumber(balance - item.price) + "개";
  dialog.returnValue = "cancel";
  dialog.addEventListener("close", () => {
    if (dialog.returnValue !== "buy") return;
    if (balance !== cosmetics.beans() || cosmetics.owns(item.id) || activeCategory !== item.category) {
      showStatus("보유 내역이 바뀌었어요. 다시 확인해 주세요.");
      return;
    }
    purchaseOrEquip(item);
  }, { once: true });
  dialog.showModal();
}

function purchaseOrEquip(item) {
  const before = cosmetics.card(item.id);
  const result = before.owned ? cosmetics.equip(item.id) : cosmetics.purchase(item.id);

  if (result.ok) {
    showStatus(
      before.owned
        ? `${item.title} 장착 완료`
        : `${item.title} 구매 완료. 바로 장착했습니다.`,
      "success"
    );
  } else {
    const messages = {
      insufficient_beans: `콩이 부족합니다. ${formatNumber(result.cost - result.beans)}개가 더 필요합니다.`,
      already_owned: "이미 보유한 상품입니다.",
      not_owned: "먼저 상품을 구매해야 합니다.",
      busy: "구매 처리 중입니다.",
      save_failed: "브라우저 저장 공간에 기록하지 못했습니다."
    };
    showStatus(messages[result.reason] || "상품을 처리하지 못했습니다.", "error");
  }

  if (item.category === "outfit") previewOutfitId = item.id;
  updateWallet();
  renderHub();
  if (activeCategory) {
    renderProducts();
    byId("shopGrid").querySelector('[data-item-id="' + item.id + '"]')?.focus({ preventScroll: true });
  }
  if (byId("outfitWardrobeDialog").open) renderWardrobe();
}

function syncExternalChanges(event) {
  if (event.key !== COSMETIC_STORAGE_KEY && event.key !== "kongjuiya-chem-save") return;
  cosmetics.data = cosmetics.load();
  storage.data = storage.load();
  bgm.setVolume(storage.data.settings?.volume ?? 0.5);
  updateWallet();
  renderHub();
  if (activeCategory) renderProducts();
  if (byId("outfitWardrobeDialog").open) renderWardrobe();
}

function init() {
  const initialCategory = location.hash.slice(1);
  const wardrobeDialog = byId("outfitWardrobeDialog");

  byId("shopBackButton").addEventListener("click", () => history.back());
  byId("openOutfitWardrobe").addEventListener("click", event => openWardrobe(null, event.currentTarget));
  byId("outfitWardrobeEquip").addEventListener("click", equipWardrobeSelection);
  byId("outfitWardrobeUnderlayer").addEventListener("click", () => {
    previewOutfitId = null;
    renderWardrobe();
  });
  wardrobeDialog.addEventListener("close", () => {
    if (wardrobeReturnFocus?.isConnected) wardrobeReturnFocus.focus();
    else byId("openOutfitWardrobe").focus();
    wardrobeReturnFocus = null;
  });
  addEventListener("popstate", () => {
    for (const dialog of document.querySelectorAll("dialog[open]")) dialog.close("cancel");
    route();
  });
  addEventListener("keydown", event => {
    if (event.defaultPrevented || event.repeat || document.querySelector("dialog[open]")) return;
    if (event.key === "Escape" && activeCategory) {
      event.preventDefault();
      history.back();
    }
  });
  addEventListener("storage", syncExternalChanges);

  updateWallet();
  renderHub();
  history.replaceState({ shopRoot: true }, "", rootUrl);

  if (categoryFor(initialCategory)) {
    history.pushState({ shopCategory: initialCategory }, "", `${rootUrl}#${initialCategory}`);
    showCategory(initialCategory);
  } else {
    showHome();
  }
}

init();