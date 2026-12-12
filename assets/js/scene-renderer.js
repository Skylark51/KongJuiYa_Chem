import { createSceneStateController } from "./scene-state-machine.js";
import { resolveSceneCosmeticEffects } from "./scene-cosmetic-effects.js";
import { resolveSceneAssetPath } from "./scene-asset-paths.js";

const MANIFEST_URL = new URL("../그림/게임-장면/manifest.json?v=20260817-scene-assets-cleanup1", import.meta.url).href;
const RUNTIME_STYLE_ID = "layered-scene-animation-runtime";
const RUNTIME_STYLE_URL = new URL("../css/game-asset-animation.css?v=20260818-fixed-scene-frame1", import.meta.url).href;
const SITE_ROOT_URL = new URL("../../", import.meta.url);
const ORDER = [
  "scene-background", "scene-kongjwi", "scene-tool", "scene-water-stream",
  "scene-jar-back", "scene-water-fill", "scene-toad-skin", "scene-toad-expression",
  "scene-jar-front", "scene-water-splash", "scene-water-leak", "scene-foreground", "scene-ui"
];
const ALIAS = {
  outfit: { classic: "classic-red", scholar: "blue-scholar", "field-green": "field-work", "royal-night": "night-court" },
  jar: { clay: "onggi", moon: "moon-white", lacquer: "night-lacquer" },
  toad: { brown: "field-brown", gold: "gold-worker", jade: "jade-guard", star: "star-night" }
};

const key = (value, aliases, fallback) => aliases?.[String(value || "").trim()] || String(value || "").trim() || fallback;
const layer = (stack, name) => stack?.querySelector(`.${name}`) || null;
const versionedAssetUrl = (url, version) => {
  if (!url) return "";
  const resolved = new URL(resolveSceneAssetPath(url), SITE_ROOT_URL);
  resolved.searchParams.set("scene", version || "unversioned");
  return resolved.href;
};
const target = (manifest, primary, fallback = null) => manifest.availability?.[primary] === true
  ? { url: versionedAssetUrl(primary, manifest.version), authored: true }
  : fallback ? { url: versionedAssetUrl(fallback, manifest.version), authored: false } : { url: "", authored: false };
const emptyAsset = () => ({ url: "", authored: false });

function ensureRuntimeStylesheet() {
  const existing = document.getElementById(RUNTIME_STYLE_ID);
  if (existing?.sheet) return Promise.resolve();

  const link = existing || document.createElement("link");
  return new Promise((resolve, reject) => {
    const done = () => {
      link.dataset.loaded = "true";
      resolve();
    };
    const fail = () => reject(new Error("레이어 장면 런타임 CSS를 불러오지 못했습니다."));
    link.addEventListener("load", done, { once: true });
    link.addEventListener("error", fail, { once: true });
    if (!existing) {
      link.id = RUNTIME_STYLE_ID;
      link.rel = "stylesheet";
      link.href = RUNTIME_STYLE_URL;
      document.head.append(link);
    }
    if (link.sheet) done();
  });
}

function box(element, value, logical) {
  if (!element || !value) return;
  element.style.setProperty("--scene-x", `${value.x / logical.width * 100}%`);
  element.style.setProperty("--scene-y", `${value.y / logical.height * 100}%`);
  element.style.setProperty("--scene-width", `${value.width / logical.width * 100}%`);
  element.style.setProperty("--scene-height", `${value.height / logical.height * 100}%`);
}

function fitStackToHost(host, stack, logical) {
  if (!host || !stack || !logical?.width || !logical?.height) return;
  const hostWidth = Math.max(1, host.clientWidth || host.getBoundingClientRect().width || 1);
  const hostHeight = Math.max(1, host.clientHeight || host.getBoundingClientRect().height || 1);
  const scale = Math.min(hostWidth / logical.width, hostHeight / logical.height);
  const renderWidth = logical.width * scale;
  const renderHeight = logical.height * scale;

  // The stack is the one fixed 16:9 scene frame. Write every geometry value
  // from scratch so repeated ResizeObserver/orientation callbacks cannot
  // accumulate transforms or inherit a legacy mobile offset.
  stack.style.setProperty("--scene-render-width", `${renderWidth}px`);
  stack.style.setProperty("--scene-render-height", `${renderHeight}px`);
  stack.style.setProperty("--scene-uniform-scale", String(scale));
  stack.style.setProperty("position", "absolute", "important");
  stack.style.setProperty("inset", "auto", "important");
  stack.style.setProperty("left", "50%", "important");
  stack.style.setProperty("top", "50%", "important");
  stack.style.setProperty("right", "auto", "important");
  stack.style.setProperty("bottom", "auto", "important");
  stack.style.setProperty("width", `${renderWidth}px`, "important");
  stack.style.setProperty("height", `${renderHeight}px`, "important");
  stack.style.setProperty("min-width", "0", "important");
  stack.style.setProperty("min-height", "0", "important");
  stack.style.setProperty("transform", "translate(-50%, -50%)", "important");
  stack.style.setProperty("transform-origin", "center center", "important");
  stack.dataset.scaleMode = "uniform-contain";
  stack.dataset.logicalAspect = `${logical.width}:${logical.height}`;
}

function createStack(host, manifest) {
  let stack = host.querySelector("#layeredScene");
  if (!stack) {
    stack = document.createElement("div");
    stack.id = "layeredScene";
    stack.className = "scene-layer-stack";
    stack.setAttribute("aria-hidden", "true");
    host.prepend(stack);
  }

  stack.replaceChildren(...ORDER.map(name => {
    const node = document.createElement("div");
    node.className = `scene-layer ${name}`;
    node.style.zIndex = String(manifest.layers[name] ?? 0);
    return node;
  }));
  return stack;
}

function clearLayer(node) {
  if (!node) return;
  node.replaceChildren();
  node.hidden = true;
  node.dataset.authored = "false";
  node.dataset.spriteMode = "none";
}

function image(node, asset, cover = false) {
  if (!node) return;
  node.replaceChildren();
  node.dataset.authored = String(asset.authored);
  node.dataset.spriteMode = "static";
  if (!asset.url) {
    node.hidden = true;
    return;
  }

  const img = document.createElement("img");
  img.className = `scene-layer-image${cover ? " is-cover" : ""}`;
  img.alt = "";
  img.draggable = false;
  img.decoding = "async";
  img.addEventListener("error", () => {
    img.hidden = true;
    img.style.display = "none";
    node.dataset.assetState = "error";
  }, { once: true });
  img.src = asset.url;
  node.hidden = false;
  node.append(img);
}

function sprite(node, asset, spec, frame = 0) {
  if (!node) return;
  node.replaceChildren();
  node.dataset.authored = String(asset.authored);
  if (!asset.url) {
    node.hidden = true;
    node.dataset.spriteMode = "none";
    return;
  }
  if (!asset.authored) {
    image(node, asset);
    return;
  }

  const span = document.createElement("span");
  span.className = "scene-sprite";
  const count = Math.max(1, Number(spec.frames || 1));
  const columns = Math.max(1, Number(spec.columns || count));
  const rows = Math.max(1, Number(spec.rows || 1));
  const actorCell = node.classList.contains("scene-kongjwi");
  const exactCell = actorCell || spec.renderMode === "exact-cell";
  span.style.setProperty("--scene-frame-count", String(count));
  span.style.setProperty("--scene-frame-columns", String(columns));
  span.style.setProperty("--scene-frame-rows", String(rows));

  if (exactCell) {
    // The night-court sheet is rendered from one integer source cell at a
    // time. Canvas drawImage clips before scaling, so no adjacent frame can
    // be sampled at a fractional CSS background-position boundary.
    span.classList.add("scene-sprite-exact-cell");
    if (spec.master) {
      span.dataset.master = "true";
      const poses = new Image();
      span.danceSheet = poses;
      poses.onload = () => {
        const f = Number(span.dataset.frame);
        if (f >= 17) drawExactCell(span,f);
      };
      poses.src = new URL("assets/art/game-scene-v2/kongjwi/underlayer/dance-poses.png", SITE_ROOT_URL).href;
    }
    span.dataset.cellWidth = String(spec.cell?.width);
    span.dataset.cellHeight = String(spec.cell?.height);
    const canvas = document.createElement("canvas");
    canvas.className = "scene-sprite-cell-canvas";
    const factor = actorCell ? (spec.cell.width < 512 ? 3 : 2) : 1;
    canvas.width = Number(spec.cell.width)*factor;
    canvas.height = Number(spec.cell.height)*factor;
    if (spec.master) {
      // Give outstretched hands room on both sides without changing the
      // character's apparent size or the planted foot's position.
      canvas.width *= 1.25;
      span.style.inset = "0 -12.5%";
      span.style.width = "125%";
    }
    if (actorCell) span.dataset.upscale = String(factor);
    span.append(canvas);
    const source = new Image();
    source.decoding = "async";
    source.addEventListener("load", () => drawExactCell(span, Number(span.dataset.frame) || 0), { once: true });
    source.addEventListener("error", () => { node.dataset.assetState = "error"; }, { once: true });
    source.src = asset.url;
    span.__sceneExactCellSource = source;
  } else if (rows > 1) {
    // A multi-row sheet is one oversized image clipped by one frame-sized
    // viewport. Avoid background-position rounding on mobile Safari.
    span.classList.add("scene-sprite-grid");
    const sheet = document.createElement("img");
    sheet.className = "scene-sprite-sheet-image";
    sheet.alt = "";
    sheet.draggable = false;
    sheet.decoding = "async";
    sheet.src = asset.url;
    sheet.style.width = `${columns * 100}%`;
    sheet.style.height = `${rows * 100}%`;
    span.append(sheet);
  } else {
    span.style.backgroundImage = `url("${asset.url}")`;
  }

  node.dataset.spriteColumns = String(columns);
  node.dataset.spriteRows = String(rows);
  node.dataset.spriteMode = "sheet";
  node.hidden = false;
  node.append(span);
  frameOf(node, frame);
}
// The artist's 4 x 4 master has uneven gutters. Each complete pose lands
// on the same baseline. The opaque pixels of adjacent rows stay offstage.
const masterBounds = [
  [5,396,140,393],[5,396,136,393],[5,396,133,393],[5,396,127,392],
  [398,771,140,767],[398,771,136,767],[398,771,133,768],[398,771,127,768],
  [773,1139,137,1134],[773,1141,132,1138],[773,1143,127,1138],[773,1144,127,1139],
  [1141,1522,138,1515],[1126,1522,130,1517],[1146,1522,132,1513],[1145,1522,135,1515]
];
const hands = {
  8:[132,167,-8], 9:[84,91,-122], 10:[225,190,20], 11:[126,171,-9]
};
function drawMaster(context, source, index) {
  const [top,bottom,axis,foot] = masterBounds[index];
  const scale = 1.73;
  const left = 256-axis*scale;
  context.save();
  context.translate(left,730-(foot-top)*scale);
  context.scale(scale,scale);
  if (index === 13) {
    context.beginPath();
    context.rect(0,16,256,380);
    context.rect(0,0,70,18);
    context.rect(189,0,67,18);
    context.clip();
  }
  if (index === 9) {
    // Exclude the raised fingertips of the next row in the lower gutter.
    context.beginPath();
    context.rect(0,0,256,350);
    context.rect(71,349,111,22);
    context.clip();
  }
  context.drawImage(source,index%4*256,top,256,bottom-top,0,0,256,bottom-top);
  context.restore();
}

function placeProp(stack, index) {
  const actor = layer(stack,"scene-kongjwi");
  const prop = actor.querySelector(".pose-ladle");
  if (!prop) return;
  const master = stack.dataset.kongjwiOutfit === "underlayer";
  const grip = master ? hands[index] : [168,193,index===5 ? 20 : -4];
  prop.style.display = grip ? "block" : "none";
  if (!grip) return;
  const [x,y,angle] = grip;
  const [, ,axis,foot] = masterBounds[index];
  const px = master ? 256 + (x-axis)*1.73 : x*2;
  const py = master ? 730 + (y+Math.floor(index/4)*384-foot)*1.73 : y*2;
  prop.style.transformOrigin = "87.5% 46.224%";
  prop.style.transform = "translate(" + (px/512*100-87.5) + "%," + (py/768*100-46.224) + "%) rotate(" + angle + "deg) scaleX(-1)";
}

function setupActor(stack, outfit, toolAsset, spec) {
  const actor = layer(stack,"scene-kongjwi");
  const cell = actor.querySelector(".scene-sprite");
  const tool = layer(stack,"scene-tool");
  clearLayer(tool);
  actor.style.setProperty("animation","none","important");
  actor.style.setProperty("overflow","visible","important");
  actor.style.setProperty("transform","none","important");
  // One aspect ratio on phone and desktop. DOM tools use the actor's own
  // coordinate system, including any change of direction during a step.
  const area = {left:"10%",top:"22%",width:"26%",height:"69.3333%"};
  for (const [k,v] of Object.entries(area)) actor.style.setProperty(k,v,"important");
  if (!cell) return;
  if (["classic-red","blue-scholar","field-work","night-court"].includes(outfit)) {
    cell.style.setProperty("transform","scaleX(-1)","important");
  }
  if (outfit === "underlayer" || outfit === "ragged") {
    const prop = document.createElement("span");
    prop.className = "pose-ladle";
    Object.assign(prop.style, {position:"absolute",inset:"0",pointerEvents:"none",
      backgroundImage:'url("'+toolAsset.url+'")',backgroundRepeat:"no-repeat",
      backgroundSize:(spec.frames*100)+"% 100%",backgroundPosition:"0% center"});
    const marker = document.createElement("i");
    marker.className = "dipper-lip";
    marker.style.cssText="position:absolute;left:63%;top:49%;width:0;height:0";
    prop.append(marker);
    actor.append(prop);
  }
  const shadow = document.createElement("span");
  shadow.style.cssText="position:absolute;bottom:2.5%;left:23%;width:54%;height:5.2%;border-radius:50%;background:radial-gradient(ellipse,#25150499,transparent 70%);pointer-events:none";
  if (outfit === "blue-scholar") shadow.style.bottom="6%";
  actor.prepend(shadow);
  placeProp(stack,0);
}

// Resample one complete pose at a time. Work on native pixels first so
// edge contrast is independent of the device's CSS scale and pixel ratio.
function preparePose(span,source,frame,width,height,columns) {
  const cache = span.poseCache ||= new Map();
  if (cache.has(frame)) return cache.get(frame);
  const plate = document.createElement("canvas");
  plate.width = width;
  plate.height = height;
  const ctx = plate.getContext("2d",{willReadFrequently:true});
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  if (span.dataset.master === "true") drawMaster(ctx,source,frame);
  else ctx.drawImage(source,(frame%columns)*width,Math.floor(frame/columns)*height,
    width,height,0,0,width,height);
  // Mild, bounded sharpening inside opaque contours. Exclude silhouettes to
  // avoid light fringes on the dark courtyard and preserve translucent hair.
  try {
    const pixels = ctx.getImageData(0,0,width,height);
    const data = pixels.data;
    const src = new Uint8ClampedArray(data);
    const stride = width * 4;
    for(let row=1;row<height-1;row++){
      const start = row*stride;
      for(let i=start+4;i<start+stride-4;i+=4) {
        if(src[i+3]<248 || src[i-1]<244 || src[i+7]<244 ||
           src[i+3-stride]<244 || src[i+3+stride]<244) continue;
        for(let k=i;k<i+3;k++){
          const detail = src[k] - (src[k-4]+src[k+4]+src[k-stride]+src[k+stride])*.25;
          data[k] = src[k]+Math.max(-10,Math.min(10,detail*.44));
        }
      }
    }
    ctx.putImageData(pixels,0,0);
  } catch(error) {
    if(error.name !== "SecurityError") throw error;
  }
  // Keep working memory bounded when switching outfits on a phone.
  if(cache.size >= 6) cache.delete(cache.keys().next().value);
  cache.set(frame,plate);
  return plate;
}

function drawExactCell(spriteNode, frame) {
  const source = spriteNode?.__sceneExactCellSource;
  const canvas = spriteNode?.querySelector(".scene-sprite-cell-canvas");
  const cellWidth = Number(spriteNode?.dataset.cellWidth);
  const cellHeight = Number(spriteNode?.dataset.cellHeight);
  const columns = Number(spriteNode?.style.getPropertyValue("--scene-frame-columns")) || 1;
  if (!source?.complete || !source.naturalWidth || !canvas || !cellWidth || !cellHeight) return;
  const column = frame % columns;
  const row = Math.floor(frame / columns);
  const context = canvas.getContext("2d", { alpha: true });
  if (!context) return;
  if (spriteNode.dataset.master && frame >= 17) {
    const img = spriteNode.danceSheet;
    if (!img?.naturalWidth) return;
    const n = frame - 17, w = img.naturalWidth, h = img.naturalHeight;
    const cuts = [0,.245,.505,.73,1];
    const pivot = [.127,.352,.622,.872][n];
    const scale = canvas.height * .98 / h;
    context.clearRect(0,0,canvas.width,canvas.height);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    const sw = (cuts[n+1]-cuts[n])*w;
    context.drawImage(img,cuts[n]*w,0,sw,h,canvas.width/2+(cuts[n]-pivot)*w*scale,canvas.height*.95-h*.978*scale,sw*scale,h*scale);
    canvas.dataset.pose = String(frame);
    return;
  }
  if (spriteNode.dataset.upscale) {
    if (canvas.dataset.pose === String(frame)) return;
    const plate = preparePose(spriteNode,source,frame,cellWidth,cellHeight,columns);
    context.clearRect(0,0,canvas.width,canvas.height);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    const paintedWidth = canvas.height * cellWidth / cellHeight;
    context.drawImage(plate,(canvas.width-paintedWidth)/2,0,paintedWidth,canvas.height);
    canvas.dataset.pose = String(frame);
    return;
  }
  context.clearRect(0, 0, cellWidth, cellHeight);
  if (spriteNode.dataset.master === "true") return drawMaster(context,source,frame);
  context.drawImage(
    source,
    column * cellWidth,
    row * cellHeight,
    cellWidth,
    cellHeight,
    0,
    0,
    cellWidth,
    cellHeight,
  );
}
function fallbackWaterArc(node) {
  if (!node) return;
  node.replaceChildren();
  node.dataset.authored = "false";
  node.dataset.spriteMode = "fallback-arc";
  node.hidden = false;
  const arc = document.createElement("span");
  arc.className = "scene-fallback-water-arc";
  arc.append(document.createElement("i"), document.createElement("i"));
  node.append(arc);
}

function frameOf(node, frame) {
  const spriteNode = node?.querySelector(".scene-sprite");
  if (!spriteNode || node.dataset.spriteMode !== "sheet") return;
  const count = Math.max(1, Number(spriteNode.style.getPropertyValue("--scene-frame-count")) || 1);
  const columns = Math.max(1, Number(spriteNode.style.getPropertyValue("--scene-frame-columns")) || count);
  const rows = Math.max(1, Number(spriteNode.style.getPropertyValue("--scene-frame-rows")) || 1);
  const next = Math.max(0, Math.min(count - 1, Number(frame) || 0));

  spriteNode.dataset.frame = String(next);
  if (spriteNode.classList.contains("scene-sprite-exact-cell")) {
    drawExactCell(spriteNode, next);
  } else if (rows > 1) {
    const column = next % columns;
    const row = Math.floor(next / columns);
    const sheet = spriteNode.querySelector(".scene-sprite-sheet-image");
    if (!sheet) return;
    // transform percentages are relative to the oversized image. Moving by
    // 100/columns% or 100/rows% therefore advances exactly one frame cell.
    const x = -(column / columns) * 100;
    const y = -(row / rows) * 100;
    sheet.style.transform = `translate3d(${x}%, ${y}%, 0)`;
  } else {
    spriteNode.style.backgroundPosition = `${count <= 1 ? 0 : next / (count - 1) * 100}% center`;
  }
  node.dataset.frame = String(next);
}
function preload(urls) {
  for (const url of new Set(urls.filter(Boolean))) {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
  }
}

function applyJarOffset(stack, manifest, jarKey) {
  const offset = manifest.jarOffsets?.[jarKey] || { x: 0, y: 0, scale: 1 };
  for (const name of ["scene-jar-back", "scene-jar-front"]) {
    const node = layer(stack, name);
    node?.style.setProperty("--jar-offset-x", String(offset.x || 0));
    node?.style.setProperty("--jar-offset-y", String(offset.y || 0));
    node?.style.setProperty("--jar-offset-scale", String(offset.scale || 1));
  }
}

// Trace a finite pour from the moving dipper to the opening in jar-local space.
function pourWater(stack) {
  const jar = stack.querySelector(".scene-jar-front");
  const actor = stack.querySelector(".scene-kongjwi");
  if (!jar || !actor || document.documentElement.classList.contains("reduce-motion") ||
      globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) return () => {};
  const canvas = document.createElement("canvas");
  canvas.width = 1536;
  canvas.height = 864;
  canvas.className = "pour-particles";
  canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:89";
  const c = canvas.getContext("2d");
  if (!c) return () => {};
  c.scale(.75,.75);
  stack.append(canvas);
  const originals = stack.querySelectorAll(".scene-water-stream,.scene-water-splash");
  originals.forEach(node => node.style.setProperty("visibility","hidden","important"));
  const lip = stack.querySelector(".dipper-lip");
  const started = performance.now();
  const ref = ["blue-scholar","classic-red"].includes(stack.dataset.kongjwiOutfit);
  const outfit = stack.dataset.kongjwiOutfit;
  const end = outfit === "underlayer" ? 465 : outfit === "night-court" ? 335 : 390;
  // Normalized anchors are on the mirrored full poses, measured at the bowl or palm.
  const anchors = {
    "classic-red":[.895,.123], "blue-scholar":[.826,.226],
    "field-work":[.678,.235], "night-court":[.666,.225]
  };
  let originX, originY;
  const flight = 166;
  const unit = v => Math.min(1, Math.max(0,v));
  const ease = v => unit(v) ** 2 * (3 - 2 * unit(v));
  let frame;
  function stop() {
    cancelAnimationFrame(frame);
    canvas.remove();
    originals.forEach(node => node.style.removeProperty("visibility"));
  }
  function tick(now) {
    if (!stack.isConnected || !canvas.isConnected) return stop();
    const t = now - started;
    const area = stack.getBoundingClientRect();
    const pot = jar.getBoundingClientRect();
    const person = actor.getBoundingClientRect();
    if (!area.width || !area.height || t > end + flight + 260) return stop();
    const sx = 2048 / area.width, sy = 1152 / area.height;
    const x = (pot.left-area.left+pot.width*.5)*sx;
    const y = (pot.top-area.top+pot.height*({"moon-white":.24,"night-lacquer":.263}[stack.dataset.jarSkin] || .286))*sy;
    const source = lip?.getBoundingClientRect();
    const [ax,ay] = anchors[outfit] || [.73,.53];
    if (t <= end || originX == null) {
      originX = source ? (source.left-area.left)*sx : (person.left-area.left+person.width*ax)*sx;
      originY = source ? (source.top-area.top)*sy : (person.top-area.top+person.height*ay)*sy;
    }
    // After release, the tail is ballistic even when the character steps back.
    const a = originX, b = originY;
    const reach = x-a;
    const gravity = Math.max(245,reach*.42, (b-y)*1.4+285);
    const tip = unit(t/flight), tail = unit((t-end)/flight);
    c.clearRect(0,0,2048,1152);
    c.lineCap="round";
    c.lineJoin="round";
    // Each section remembers when it left the lip. A thinning tail follows the last full pulse.
    function section(u) {
      const birth = t-u*flight;
      const flow = ease(birth/95)*ease((end-birth)/145);
      const r = Math.sqrt(flow)*(ref ? 12-4*u : 18-7*u)*(1+.09*Math.sin(birth*.063)+.06*Math.sin(birth*.113));
      return [a+reach*u,b+(y-b)*u-gravity*u*(1-u)+5*Math.sin(birth*.038)*Math.sin(Math.PI*u),r];
    }
    function ribbon(from,to,offset,size,color) {
      if (to<=from) return;
      c.fillStyle=color;
      c.beginPath();
      for (let side of [1,-1]) for(let k=0;k<=36;k++){
        const u=from+(to-from)*(side===1?k:36-k)/36;
        const [px,py,r]=section(u);
        c.lineTo(px,py+r*(offset+side*size));
      }
      c.closePath();
      c.fill();
    }
    ribbon(tail,tip,0,1.12,"rgba(132,219,249,.65)");
    ribbon(tail,tip,.04,.84,"rgba(24,122,167,.76)");
    ribbon(tail,tip,-.52,.28,"rgba(190,248,255,.88)");
    ribbon(tail,tip,.78,.13,"rgba(215,251,255,.84)");
    for(let i=0;i<7;i++) {
      const u=((t/flight+i*.172)%1);
      ribbon(Math.max(tail,u-.084),Math.min(tip,u),-.3+.3*Math.sin(i),.13,"#f3ffff");
    }
    const hit = t-flight;
    if (hit >= 0) {
      for(let i=0;i<4;i++){
        const age=(hit-i*146)/275;
        if(age<0 || age>1) continue;
        c.strokeStyle="rgba(207,251,255,"+(.9*(1-age))+")";
        c.lineWidth=5*(1-age)+1;
        c.beginPath(); c.ellipse(x,y,12+age*97,3+age*16,0,0,Math.PI*2); c.stroke();
      }
      for(let i=0;i<40;i++) {
        const born=i*end/40;
        const u=(hit-born)/(155+(i*37)%108);
        if(u<=0 || u>1) continue;
        const dx=(i%2?1:-1)*(22+(i*53)%93);
        const dy=20+(i*31)%82;
        c.fillStyle=i%3===0?"#e3ffff":"#83d9ed";
        c.globalAlpha=1-u*u;
        c.beginPath(); c.ellipse(x+dx*u,y-4*dy*u*(1-u),3+i%4,5+i%6,Math.atan2(-dx,4*dy*(1-2*u)),0,Math.PI*2);c.fill();
      }
      c.globalAlpha=1;
    }
    frame=requestAnimationFrame(tick);
  }
  frame=requestAnimationFrame(tick);
  return stop;
}

// Coordinates in the original 1024px square jar cell, independent of device.
const breaks = {
  onggi: [672,648,655,790,[[516,681],[571,628],[607,601],[620,604],[657,577],[691,565],[714,568],[749,549],[780,568],[806,598],[816,628],[796,657],[792,686],[756,730],[739,749],[704,775],[660,794],[612,788],[578,762],[551,744],[540,723]]],
  celadon: [672,657,646,801,[[506,694],[560,647],[597,625],[620,603],[682,580],[721,584],[735,575],[780,610],[812,635],[794,690],[776,724],[748,743],[716,779],[670,801],[617,799],[575,776],[544,761],[527,728]]],
  "moon-white": [665,656,626,796,[[514,694],[554,661],[568,642],[600,603],[648,592],[685,579],[720,580],[743,566],[751,590],[785,611],[803,644],[790,696],[761,715],[733,750],[708,770],[664,782],[644,796],[609,798],[562,774],[534,760],[525,726]]],
  "night-lacquer": [667,650,614,813,[[520,682],[559,648],[596,616],[614,592],[663,573],[697,567],[741,557],[781,592],[805,630],[788,666],[772,704],[751,731],[731,745],[704,777],[652,801],[617,813],[568,794],[541,774],[547,739]]]
};
const brownEyes = {
  default:[850,331,.55], correct:[851,321,.55], combo:[832,313,.50],
  wrong:[843,363,.55], angry:[850,353,.53], rage:[850,353,.53],
  surprised:[849,315,.52], timeout:[849,317,.51], confused:[851,346,.55],
  "idle-blink":[865,395,.54]
};
const skinEyes = {
  "gold-worker":[486,355,.38], "jade-guard":[475,170,.344], "star-night":[506,305,.354]
};
function seatToad(stack,jarKey,toadKey,url) {
  const shell = layer(stack,"scene-jar-back");
  const [cx,cy,spout,y,points] = breaks[jarKey] || breaks.onggi;
  const pct = n => n/10.24 + "%";
  const hole = document.createElement("div");
  hole.className = "jar-opening";
  hole.style.clipPath = "polygon("+points.map(([x,y]) => pct(x)+" "+pct(y)).join(",")+")";
  const body = document.createElement("div");
  body.className = "jar-guardian";
  body.style.transformOrigin = pct(cx)+" "+pct(cy+118);
  const art = new Image();
  art.alt = "";
  art.draggable = false;
  body.append(art);
  hole.append(body);
  shell.append(hole);
  const drip = document.createElement("div");
  drip.className = "jar-seep";
  drip.style.left = pct(spout);
  drip.style.top = pct(y-6);
  drip.style.height = pct(982-y);
  drip.innerHTML = '<i></i><i></i><b></b>';
  shell.append(drip);
  return (expression, fallback) => {
    const skin = skinEyes[toadKey];
    const [x,y,scale] = skin || brownEyes[expression] || brownEyes.default;
    art.style.width = pct((skin ? 1024 : 1536)*scale);
    art.style.left = pct(cx-x*scale);
    art.style.top = pct(cy-y*scale);
    const src = skin && url ? url : fallback;
    if (art.src !== src) art.src = src;
  };
}

export function mountSceneRenderer(root, { cosmetics = {} } = {}) {
  if (!root) throw new Error("장면 렌더러 루트가 없습니다.");
  if (root.__layeredSceneRenderer) return root.__layeredSceneRenderer;

  const host = root.querySelector(".scene-animation-zone") || root.querySelector("#visualStage") || root;
  let manifest;
  let stack;
  let controller;
  let resizeObserver;
  let disposed = false;
  let current = { ...cosmetics };
  let expression = "default";
  let expressionMode = "none";
  let setGuardian;
  let cancelPour;
  let stepAnimation;
  let water = 70;
  let revision = 0;

  const renderer = {
    ready: null,
    stopFootwork() {
      stepAnimation?.cancel();
      stepAnimation = null;
    },
    playDance(duration = 1080) {
      renderer.stopFootwork();
      const actor = layer(stack,"scene-kongjwi");
      if (!actor?.animate || document.documentElement.classList.contains("reduce-motion") ||
          globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) return;
      const outfit = stack.dataset.kongjwiOutfit;
      const step = {underlayer:7, "classic-red":5, "blue-scholar":4,
        "field-work":7, "night-court":3, ragged:4}[outfit] || 4;
      const bounce = outfit === "night-court" ? .52 : 1;
      const key = (offset,x,y,angle) => ({
        offset, translate:(step*x)+"% "+(y*bounce)+"%",rotate:angle+"deg",easing:"ease-in-out"
      });
      actor.style.transformOrigin="50% 95%";
      stepAnimation = actor.animate([
        key(0,0,0,0),key(.10,-.25,.25,-1),key(.18,.42,-1.6,1.5),
        key(.25,1,-.3,2.4),key(.34,.95,0,1.1),key(.45,.28,-.85,-.65),
        key(.5,0,0,0),key(.58,-.35,.2,.75),key(.65,-.68,-1.9,-1.6),
        key(.72,-1,-.25,-2.6),key(.82,-.86,0,-1.3),
        key(.92,-.23,-.6,.5),key(1,0,0,0)
      ], {duration});
    },
    playFootwork(win) {
      const actor = layer(stack,"scene-kongjwi");
      if (!actor?.animate) return;
      const outfit = stack.dataset.kongjwiOutfit;
      // Keep the ground line fixed through the plant, release and return.
      const stride = {"field-work":11,"night-court":3,"blue-scholar":5,"classic-red":7,underlayer:12,ragged:6}[outfit] || 5;
      const key = (offset,dx,dy,degree) => ({
        offset, translate:(stride*dx)+"% "+dy+"%", rotate:degree+"deg", easing:"ease-in-out"
      });
      actor.style.transformOrigin="50% 95%";
      stepAnimation = actor.animate([
        key(0,0,0,0),key(.10,-.12,-.45,-.65),key(.21,.12,0,-1.2),
        key(.31,.75,-.9,.25),key(.39,1,0,1.2),key(.68,1,0,.6),
        key(.77,.86,-.4,0),key(.87,.42,win?-2:-.7,-.85),key(1,0,0,0)
      ],{duration:1370});
    },
    setCosmetics(next = {}) {
      renderer.stopFootwork();
      cancelPour?.();
      current = { ...current, ...next };
      if (manifest) load();
    },
    getKongjwiOutfit() {
      return key(current.kongjwiOutfit || current.outfit || root.dataset.kongjwiOutfit, ALIAS.outfit, "underlayer");
    },
    setFrame(name, frame) {
      const map = {
        kongjwi: "scene-kongjwi",
        tool: "scene-tool",
        waterStream: "scene-water-stream",
        waterSplash: "scene-water-splash",
        waterLeak: "scene-water-leak"
      };
      if (name === "kongjwi" && stack.dataset.kongjwiOutfit === "underlayer") {
        const cell = layer(stack,"scene-kongjwi")?.querySelector(".scene-sprite");
        // Alternate which heel lifts using the entire drawn pose, pivoting
        // around the planted foot. No limb is cut or deformed.
        cell?.style.setProperty("transform", frame === 16 ? "scaleX(-1)" : "none","important");
        if (frame === 16) frame = 15;
      }
      frameOf(layer(stack, name.startsWith("scene-") ? name : map[name]), frame);
      if (name === "kongjwi") placeProp(stack,frame);
    },
    setExpression(next = "default") {
      expression = manifest?.frames?.toadExpression?.[next] == null ? "default" : next;
      setGuardian?.(expression, versionedAssetUrl(
        manifest.assets.toadFallback[expression] || manifest.assets.toadFallback.default, manifest.version
      ));
      if (stack) stack.dataset.toadExpression = expression;
    },
    setWaterLevel(value) {
      water = Math.max(0, Math.min(100, Number(value) || 0));
      stack?.style.setProperty("--scene-water-level", `${water}%`);
      stack?.setAttribute("data-water-level", String(Math.round(water)));
    },
    setFlowPhase(next = "idle") {
      if (stack && next !== stack.dataset.waterFlow) {
        if (next !== "settle") { cancelPour?.(); cancelPour = null; }
        if (next === "pour") cancelPour = pourWater(stack);
        stack.dataset.waterFlow = next;
      }
      root.dataset.waterFlow = next;
    },
    setState(next = "idle") {
      if (stack) stack.dataset.sceneState = next;
      root.dataset.sceneState = next;
    },
    destroy() {
      cancelPour?.();
      renderer.stopFootwork();
      disposed = true;
      revision += 1;
      resizeObserver?.disconnect();
      resizeObserver = null;
      controller?.destroy();
      root.__layeredSceneRenderer = null;
    }
  };

  async function load() {
    const token = ++revision;
    const a = manifest.assets;
    const s = manifest.sprites;
    const logical = manifest.logicalSize;
    const outfit = key(current.kongjwiOutfit || current.outfit || root.dataset.kongjwiOutfit, ALIAS.outfit, "underlayer");
    const toolKey = key(current.toolSkin || current.tool || root.dataset.toolSkin, null, "wood");
    const jarKey = key(current.jarSkin || current.jar || root.dataset.jarSkin, ALIAS.jar, "onggi");
    const toadKey = key(current.toadSkin || current.toad || root.dataset.toadSkin, ALIAS.toad, "field-brown");
    const toolAsset = a.tools[toolKey] || a.tools.wood;
    const jarAsset = a.jars[jarKey] || a.jars.onggi;
    const toadAsset = a.toads[toadKey] || a.toads["field-brown"];
    const expressionDefinition = a.effects.toadExpression;
    const expressionPath = typeof expressionDefinition === "string"
      ? expressionDefinition
      : expressionDefinition?.enabled === true
        ? expressionDefinition.path
        : null;

    const outfitAsset = a.kongjwi[outfit] || a.kongjwi.underlayer;
    const master = outfit === "underlayer";
    const authoredKongjwi = master
      ? {url:new URL("assets/art/game-scene-v2/kongjwi/underlayer/master-motion-sheet.png", SITE_ROOT_URL).href,authored:true}
      : target(manifest, outfitAsset.sheet, outfitAsset.fallback);
    const authoredTool = target(manifest, toolAsset.sheet, toolAsset.fallback);
    const motionRig = authoredKongjwi.authored && authoredTool.authored;
    const chosen = {
      background: target(manifest, a.background.path, a.background.fallback),
      foreground: target(manifest, a.foreground.path, a.foreground.fallback),
      kongjwi: authoredKongjwi,
      tool: motionRig ? authoredTool : { url: versionedAssetUrl(toolAsset.fallback, manifest.version), authored: false },
      jar: target(manifest, jarAsset.layers, jarAsset.fallback),
      toad: target(manifest, toadAsset.skin),
      expression: target(manifest, expressionPath),
      stream: motionRig ? target(manifest, a.effects.waterStream) : emptyAsset(),
      splash: motionRig ? target(manifest, a.effects.waterSplash) : emptyAsset(),
      leak: target(manifest, a.effects.waterLeak),
      surface: target(manifest, a.effects.waterSurface)
    };

    const preloadUrls = Object.values(chosen).map(item => item.url);
    if (!chosen.toad.authored) preloadUrls.push(versionedAssetUrl(
      a.toadFallback[expression] || a.toadFallback.default,
      manifest.version
    ));
    preload(preloadUrls);
    if (disposed || token !== revision) return;

    image(layer(stack, "scene-background"), chosen.background, true);
    image(layer(stack, "scene-foreground"), chosen.foreground, true);
    const kongjwiSpriteSpec = master ? {
      master:true, frames:21, columns:4, rows:4, renderMode:"exact-cell", cell:{width:512,height:768}
    } : outfitAsset.sprite || s.kongjwi;
    sprite(layer(stack, "scene-kongjwi"), chosen.kongjwi, kongjwiSpriteSpec, outfit === "classic-red" ? 29 : 0);

    if (motionRig && chosen.stream.url) sprite(layer(stack, "scene-water-stream"), chosen.stream, s.waterStream);
    else fallbackWaterArc(layer(stack, "scene-water-stream"));

    if (chosen.jar.authored) {
      sprite(layer(stack, "scene-jar-back"), chosen.jar, s.jar, 0);
      sprite(layer(stack, "scene-jar-front"), chosen.jar, s.jar, 1);
    } else {
      image(layer(stack, "scene-jar-back"), chosen.jar);
      clearLayer(layer(stack, "scene-jar-front"));
    }

    // The rear cel already has a complete broken edge. Keep the old foreground
    // box for calculating the mouth but never paint its misregistered second rim.
    layer(stack, "scene-jar-front").style.setProperty("visibility","hidden","important");
    clearLayer(layer(stack,"scene-toad-expression"));
    clearLayer(layer(stack,"scene-toad-skin"));
    expressionMode = chosen.toad.authored ? "skin-only" : "full-fallback";
    setGuardian = seatToad(stack,jarKey,chosen.toad.authored ? toadKey : "field-brown",chosen.toad.url);

    if (motionRig && chosen.splash.url) sprite(layer(stack, "scene-water-splash"), chosen.splash, s.waterSplash);
    else clearLayer(layer(stack, "scene-water-splash"));
    clearLayer(layer(stack, "scene-water-leak"));

    const fill = layer(stack, "scene-water-fill");
    fill.replaceChildren();
    if (chosen.jar.authored) {
      const texture = document.createElement("span");
      texture.className = "scene-water-fill-texture";
      if (chosen.surface.url) texture.style.backgroundImage = `url("${chosen.surface.url}")`;
      fill.append(texture);
      fill.hidden = false;
    } else {
      fill.hidden = true;
    }

    const placements = manifest.placements;
    const fallback = manifest.fallbackPlacements || placements;
    const kongjwiPlacement = outfitAsset.placement || (motionRig ? placements.kongjwi : fallback.kongjwi);
    box(layer(stack, "scene-kongjwi"), kongjwiPlacement, logical);
    box(layer(stack, "scene-tool"), motionRig ? placements.tool : fallback.tool, logical);
    box(layer(stack, "scene-water-stream"), motionRig ? placements.waterStream : fallback.waterStream, logical);
    for (const name of ["scene-jar-back", "scene-jar-front"]) box(layer(stack, name), placements.jar, logical);
    box(fill, placements.waterFill, logical);
    box(layer(stack, "scene-water-splash"), placements.waterSplash, logical);
    box(layer(stack, "scene-water-leak"), placements.waterLeak, logical);
    applyJarOffset(stack, manifest, jarKey);

    const effects = resolveSceneCosmeticEffects({ outfit, tool: toolKey });
    root.dataset.kongjwiOutfit = outfit;
    root.dataset.toolSkin = toolKey;
    root.dataset.jarSkin = jarKey;
    root.dataset.toadSkin = toadKey;
    root.dataset.outfitFx = effects.outfitFx;
    root.dataset.toolFx = effects.toolFx;
    root.dataset.sceneAssetVersion = manifest.version;
    stack.dataset.kongjwiOutfit = outfit;
    stack.dataset.toolSkin = toolKey;
    stack.dataset.jarSkin = jarKey;
    stack.dataset.toadSkin = toadKey;
    stack.dataset.outfitFx = effects.outfitFx;
    stack.dataset.toolFx = effects.toolFx;
    stack.dataset.assetVersion = manifest.version;
    setupActor(stack,outfit,chosen.tool,s.tool);
    stack.dataset.kongjwiMode = motionRig ? "sheet" : "static";
    stack.dataset.toolRig = motionRig ? "co-registered" : "static";
    root.dataset.toolRig = stack.dataset.toolRig;
    stack.dataset.jarMode = chosen.jar.authored ? "layers" : "static";
    stack.dataset.toadMode = expressionMode;
    stack.dataset.toadExpressionAsset = expressionDefinition?.validation || (expressionPath ? "enabled" : "none");
    stack.dataset.assetMode = motionRig && chosen.jar.authored && expressionMode === "overlay"
      ? "authored"
      : "coherent-fallback";
    fitStackToHost(host, stack, logical);
    renderer.setWaterLevel(water);
    renderer.setExpression(expression);
    renderer.setFlowPhase(stack.dataset.waterFlow || "idle");
  }

  renderer.ready = (async () => {
    await ensureRuntimeStylesheet();
    const response = await fetch(MANIFEST_URL, { cache: "no-store" });
    if (!response.ok) throw new Error(`장면 매니페스트 로드 실패 (${response.status})`);
    manifest = await response.json();
    if (manifest.logicalSize?.width !== 2048 || manifest.logicalSize?.height !== 1152) {
      throw new Error("장면 논리 해상도 불일치");
    }
    stack = createStack(host, manifest);
    fitStackToHost(host, stack, manifest.logicalSize);
    if (globalThis.ResizeObserver) {
      resizeObserver = new ResizeObserver(() => fitStackToHost(host, stack, manifest.logicalSize));
      resizeObserver.observe(host);
    } else {
      const resizeHandler = () => fitStackToHost(host, stack, manifest.logicalSize);
      globalThis.addEventListener("resize", resizeHandler);
      resizeObserver = { disconnect: () => globalThis.removeEventListener("resize", resizeHandler) };
    }
    await load();
    if (disposed) return renderer;
    controller = createSceneStateController(renderer, manifest);
    root.dataset.sceneRenderer = "layered-png";
    return renderer;
  })().catch(error => {
    root.dataset.sceneRenderer = "error";
    console.error("레이어 기반 장면 렌더러 초기화 실패", error);
    throw error;
  });

  root.__layeredSceneRenderer = renderer;
  return renderer;
}
