/* Photos — reads data/posts.json and site.config.json. Does not rewrite either file. */
(() => {
  "use strict";

  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const NEVER = new Set(["其他", "偏殿", "韩书允", "林知夏", "姜宥娜"]);

  const device = $("#device");
  const app = $("#app");
  const library = $("#library");
  const collections = $("#collections");
  const albumPane = $("#album");
  const albumsPane = $("#albums");
  const searchPane = $("#searchPane");
  const libGrid = $("#libGrid");
  const libCount = $("#libCount");
  const modelRow = $("#modelRow");
  const albumRow = $("#albumRow");
  const albumBoard = $("#albumBoard");
  const albumBlock = $("#albumBlock");
  const albumGrid = $("#albumGrid");
  const albumTitle = $("#albumTitle");
  const searchAlbums = $("#searchAlbums");
  const searchGrid = $("#searchGrid");
  const query = $("#q");
  const viewer = $("#viewer");
  const stage = $("#stage");
  const photo = $("#photo");
  const photoBleed = $("#photoBleed");
  const sheet = $("#sheet");
  const sheetBody = $("#sheetBody");
  const photoSwipe = $("#photoSwipe");
  const themeMeta = document.querySelector('meta[name="theme-color"]');

  let ALBUMS = [];
  let renderedKey = "";
  let view = { screen: "library", album: "all", index: 0 };
  let sheetOpen = false;
  let zoom = { x: 0, y: 0, s: 1 };
  let slideToken = 0;
  let flying = false;
  let openFrom = null;
  let sortKey = "time";
  let timeDir = "new";
  let openZoom = null;
  let zoomGen = 0;
  const liveAnims = [];
  const FACES = Object.create(null);
  const RUNTIME = new Map();
  const faceQueue = [];
  let faceBusy = 0;
  let faceDet;

  const categoryOf = (p) => {
    if (p.category && !NEVER.has(p.category)) return p.category;
    const ser = (p.series || []).find((s) => s && !NEVER.has(s));
    return ser || "城市日常";
  };
  const newest = (a, b) => String(b.postId).localeCompare(String(a.postId), "en", { numeric: true }) || a.k - b.k;
  const num = (v) => (typeof v === "number" && isFinite(v) ? v : 0);
  const photoOf = (p, k) => {
    const m = (p.media && p.media[k]) || {};
    const metrics = p.metrics || {};
    return {
      postId: String(p.id),
      k,
      src: p.images[k],
      thumb: (p.thumbs && p.thumbs[k]) || p.images[k],
      w: +m.w || 0,
      h: +m.h || 0,
      prompt: typeof p.prompt === "string" ? p.prompt : "",
      impressions: num(metrics.impressions),
      likes: num(metrics.likes),
    };
  };
  const photosOf = (posts) => {
    const out = [];
    posts.forEach((p) => { for (let k = 0; k < p.images.length; k++) out.push(photoOf(p, k)); });
    out.sort(newest);
    return out;
  };

  /* in_feed pictures stay in their category. image_models pictures stay in that model album.
     Unprompted Echoes (灵感回响, in_feed false, no model) join that album only.
     资料库 is the theme feed plus model galleries, without those Echoes.
     Secondary series tags are not extra albums. */
  function echoOffLibrary(p) {
    if (!p || p.in_feed !== false || categoryOf(p) !== "灵感回响") return false;
    if ((p.models || []).some(Boolean)) return false;
    if ((p.image_models || []).some(Boolean)) return false;
    return true;
  }
  function buildAlbums(data) {
    const posts = (data.posts || [])
      .filter((p) => p && p.id && p.images && p.images.length && !p.suppressed)
      .sort((a, b) => String(b.id).localeCompare(String(a.id), "en", { numeric: true }));
    const feed = posts.filter((p) => p.in_feed !== false);
    const order = Array.isArray(data.category_order) ? data.category_order.slice() : [];
    const groups = new Map();
    feed.forEach((p) => {
      const name = categoryOf(p);
      if (!groups.has(name)) groups.set(name, []);
      groups.get(name).push(p);
    });
    const echoSrc = new Set();
    posts.forEach((p) => {
      if (!echoOffLibrary(p)) return;
      if (!groups.has("灵感回响")) groups.set("灵感回响", []);
      groups.get("灵感回响").push(p);
      (p.images || []).forEach((src) => echoSrc.add(src));
    });
    groups.forEach((_, name) => { if (!order.includes(name)) order.push(name); });
    const models = (data.models_index || []).map((m) => m && m.zh).filter(Boolean);
    ["韩书允", "林知夏", "姜宥娜"].forEach((name) => { if (!models.includes(name)) models.push(name); });
    posts.forEach((p) => (p.image_models || []).forEach((lab) => { if (lab && !models.includes(lab)) models.push(lab); }));
    const themes = order.filter((name) => groups.has(name) && groups.get(name).length).map((name) => ({
      key: name, title: name, kind: "theme", photos: photosOf(groups.get(name)),
    }));
    const galleries = models.map((name) => {
      const photos = [];
      posts.forEach((p) => {
        const labs = p.image_models || [];
        for (let k = 0; k < p.images.length; k++) if (labs[k] === name) photos.push(photoOf(p, k));
      });
      photos.sort(newest);
      return { key: name, title: name, kind: "model", photos };
    }).filter((a) => a.photos.length);
    const seen = new Set();
    const all = [];
    const push = (ph) => { if (seen.has(ph.src)) return; seen.add(ph.src); all.push(ph); };
    themes.forEach((a) => a.photos.forEach((ph) => { if (!echoSrc.has(ph.src)) push(ph); }));
    galleries.forEach((a) => a.photos.forEach(push));
    all.sort(newest);
    const albums = [{ key: "all", title: "资料库", kind: "all", photos: all }, ...themes, ...galleries];
    albums.forEach((a) => { a.raw = a.photos.slice(); });
    return albums;
  }

  const albumByKey = (key) => ALBUMS.find((a) => a.key === key) || null;
  const currentAlbum = () => albumByKey(view.album) || ALBUMS[0];
  const currentPhoto = () => {
    const a = currentAlbum();
    return a && a.photos[view.index] ? a.photos[view.index] : null;
  };
  const themes = () => ALBUMS.filter((a) => a.kind === "theme");
  const models = () => ALBUMS.filter((a) => a.kind === "model");

  function sortCmp(a, b) {
    if (sortKey === "hot" || sortKey === "likes") {
      const key = sortKey === "hot" ? "impressions" : "likes";
      const d = (b[key] || 0) - (a[key] || 0);
      if (d) return d;
    } else if (timeDir === "old") return -newest(a, b);
    return newest(a, b);
  }
  function ordered(album) {
    const src = (album && album.raw) || (album && album.photos) || [];
    if (!album || album.kind === "all" || album.kind === "search") return src;
    const out = src.slice();
    out.sort(sortCmp);
    return out;
  }
  function paintSort() {
    document.querySelectorAll("#albumSort [data-sort]").forEach((b) => {
      const on = b.dataset.sort === sortKey;
      b.setAttribute("aria-pressed", on ? "true" : "false");
      if (b.dataset.sort === "time") b.dataset.dir = timeDir;
    });
  }
  function chooseSort(key) {
    if (key === "time") {
      if (sortKey === "time") timeDir = timeDir === "old" ? "new" : "old";
      else sortKey = "time";
    } else if (key === "hot" || key === "likes") {
      if (sortKey === key) return;
      sortKey = key;
    } else return;
    paintSort();
    if (view.screen === "album") ensureAlbum(view.album);
  }

  /* 平铺 is the tiled grid (and the sort above it). 按时间 is a layout for
     model albums only: newest post first, that post's images left to right,
     wrapping onto the next row of the same post. Choice is per model. */
  const ARRANGE_STORE = "yll-arrange";
  let arrangeMap = Object.create(null);
  function readArrange() {
    arrangeMap = Object.create(null);
    try {
      const v = JSON.parse(localStorage.getItem(ARRANGE_STORE) || "null");
      if (!v || typeof v !== "object" || Array.isArray(v)) return;
      Object.keys(v).forEach((k) => { if (v[k] === "time") arrangeMap[k] = "time"; });
    } catch (e) { arrangeMap = Object.create(null); }
  }
  function arrangeMode(album) {
    if (!album || album.kind !== "model") return "tile";
    return arrangeMap[album.key] === "time" ? "time" : "tile";
  }
  function paintArrange(album) {
    const bar = $("#albumArrange");
    const model = !!(album && album.kind === "model");
    const mode = arrangeMode(album);
    bar.hidden = !model;
    $("#albumSort").hidden = model && mode === "time";
    bar.querySelectorAll("[data-arrange]").forEach((b) => {
      b.setAttribute("aria-pressed", b.dataset.arrange === mode ? "true" : "false");
    });
    publishChrome();
  }
  function chooseArrange(mode) {
    const album = currentAlbum();
    if (!album || album.kind !== "model") return;
    if (mode !== "tile" && mode !== "time") return;
    if (arrangeMode(album) === mode) return;
    if (mode === "time") arrangeMap[album.key] = "time";
    else delete arrangeMap[album.key];
    try { localStorage.setItem(ARRANGE_STORE, JSON.stringify(arrangeMap)); } catch (e) { /* private mode */ }
    ensureAlbum(album.key);
  }
  function rowsByPost(album) {
    const map = new Map();
    ((album && album.raw) || []).forEach((ph) => {
      let group = map.get(ph.postId);
      if (!group) { group = []; map.set(ph.postId, group); }
      group.push(ph);
    });
    const groups = [...map.values()];
    groups.forEach((g) => g.sort((a, b) => a.k - b.k));
    groups.sort((a, b) => newest(a[0], b[0]));
    return groups;
  }

  /* Cover crops use object-fit: cover. Square tiles and album covers share a
     square window; model cards are 210×250. A face box keeps that face inside
     the window. No face (null) stays centered. */
  const MODEL_FRAME = 210 / 250;
  function stemOf(src) {
    const base = String(src || "").split("/").pop() || "";
    return base.replace(/\.(webp|jpe?g|png)$/i, "");
  }
  function boxFor(src) {
    const stem = stemOf(src);
    if (!stem) return undefined;
    if (Object.prototype.hasOwnProperty.call(FACES, stem)) return FACES[stem];
    if (RUNTIME.has(stem)) return RUNTIME.get(stem);
    return undefined;
  }
  function coverPosition(box, imgW, imgH, viewAR) {
    if (!box || !(imgW > 0) || !(imgH > 0)) return "";
    const imgAR = imgW / imgH;
    const frame = viewAR > 0 ? viewAR : 1;
    let vw;
    let vh;
    if (imgAR > frame) { vh = 1; vw = frame / imgAR; }
    else { vw = 1; vh = imgAR / frame; }
    const x = +box[0], y = +box[1], bw = +box[2], bh = +box[3];
    if (!(bw > 0) || !(bh > 0)) return "";
    const x0 = x - bw * 0.2, y0 = y - bh * 0.2, x1 = x + bw * 1.2, y1 = y + bh * 1.2;
    let wx = x + bw / 2 - vw / 2;
    let wy = y + bh / 2 - vh / 2;
    const fit = (origin, size, a, b, limit) => {
      if (b - a >= size) origin = (a + b) / 2 - size / 2;
      else {
        if (a < origin) origin = a;
        if (b > origin + size) origin = b - size;
      }
      if (origin < 0) origin = 0;
      const max = limit - size;
      if (origin > max) origin = max > 0 ? max : 0;
      return origin;
    };
    wx = fit(wx, vw, Math.max(0, x0), Math.min(1, x1), 1);
    wy = fit(wy, vh, Math.max(0, y0), Math.min(1, y1), 1);
    const pos = (origin, vis) => (vis >= 0.999 ? 50 : (origin / (1 - vis)) * 100);
    const xp = Math.max(0, Math.min(100, pos(wx, vw)));
    const yp = Math.max(0, Math.min(100, pos(wy, vh)));
    return xp.toFixed(2) + "% " + yp.toFixed(2) + "%";
  }
  function frameAttr(p, viewAR) {
    const box = boxFor(p.thumb);
    const use = box === undefined ? boxFor(p.src) : box;
    if (!use) return "";
    const pos = coverPosition(use, p.w, p.h, viewAR);
    return pos ? ` style="object-position:${pos}"` : "";
  }
  function frameOf(el) {
    return el && el.closest && el.closest(".card.model") ? MODEL_FRAME : 1;
  }
  function detector() {
    if (faceDet !== undefined) return Promise.resolve(faceDet);
    if (typeof FaceDetector !== "function") { faceDet = null; return Promise.resolve(null); }
    try { faceDet = new FaceDetector({ fastMode: false, maxDetectedFaces: 5 }); }
    catch (e) { faceDet = null; }
    return Promise.resolve(faceDet);
  }
  function pumpFaces() {
    while (faceBusy < 2 && faceQueue.length) {
      const img = faceQueue.shift();
      faceBusy++;
      detectFace(img).finally(() => { faceBusy--; pumpFaces(); });
    }
  }
  function enqueueFace(img) {
    const stem = stemOf(img.getAttribute("src"));
    if (!stem || Object.prototype.hasOwnProperty.call(FACES, stem) || RUNTIME.has(stem) || img.dataset.face === "q") return;
    img.dataset.face = "q";
    faceQueue.push(img);
    pumpFaces();
  }
  async function detectFace(img) {
    const stem = stemOf(img.getAttribute("src"));
    if (!stem || Object.prototype.hasOwnProperty.call(FACES, stem) || RUNTIME.has(stem)) return;
    const det = await detector();
    if (!det) { RUNTIME.set(stem, null); return; }
    try {
      if (!img.complete || !img.naturalWidth) {
        await new Promise((res, rej) => {
          img.addEventListener("load", res, { once: true });
          img.addEventListener("error", rej, { once: true });
        });
      }
      const found = await det.detect(img);
      if (!found || !found.length) { RUNTIME.set(stem, null); return; }
      const w = img.naturalWidth, h = img.naturalHeight;
      let best = null, area = 0;
      found.forEach((f) => {
        const b = f.boundingBox;
        if (!b) return;
        const a = b.width * b.height;
        if (a > area) { area = a; best = b; }
      });
      if (!best || !(w > 0) || !(h > 0)) { RUNTIME.set(stem, null); return; }
      const box = [best.x / w, best.y / h, best.width / w, best.height / h];
      RUNTIME.set(stem, box);
      document.querySelectorAll(".tile img, .card img").forEach((el) => {
        if (stemOf(el.getAttribute("src")) !== stem) return;
        const pos = coverPosition(box, w, h, frameOf(el));
        if (pos) el.style.objectPosition = pos;
      });
    } catch (e) {
      RUNTIME.set(stem, null);
    }
  }
  function scanFaces(host) {
    host.querySelectorAll("img").forEach((img) => {
      const box = boxFor(img.getAttribute("src"));
      if (box) return;
      if (box === null) return;
      enqueueFace(img);
    });
  }
  function takeFaces(data) {
    const map = data && data.faces && typeof data.faces === "object" ? data.faces : null;
    if (!map) return;
    Object.keys(map).forEach((k) => {
      if (!k || k.charAt(0) === "_") return;
      const v = map[k];
      FACES[k] = Array.isArray(v) && v.length === 4 ? v : null;
    });
  }

  function card(a, kind) {
    const p = a.photos[0];
    const frame = kind === "model" ? MODEL_FRAME : 1;
    return `<button type="button" class="card ${kind}" data-album="${esc(a.key)}"><img src="${esc(p.thumb)}" alt="" decoding="async"${frameAttr(p, frame)} loading="eager"><b>${esc(a.title)}</b><i>${a.photos.length.toLocaleString("zh-CN")}</i></button>`;
  }
  /* Glisse reads backdrop pixels. Album tiles are same-origin on GitHub Pages.
     raw.githack redirects them at raw.githubusercontent.com, which sends
     Access-Control-Allow-Origin: *, so the anonymous CORS mode stays readable. */
  function tileImg(p, host) {
    const cors = host === albumGrid ? ' crossorigin="anonymous"' : "";
    return `<img src="${esc(p.thumb)}" alt=""${cors}${frameAttr(p)} loading="lazy" decoding="async">`;
  }
  function tiles(photos, host) {
    host.classList.remove("by-time");
    host.innerHTML = photos.map((p, i) => (
      `<button type="button" class="tile" data-i="${i}">${tileImg(p, host)}</button>`
    )).join("");
    scanFaces(host);
  }
  function tilesByPost(groups, host) {
    let i = 0;
    host.classList.add("by-time");
    host.innerHTML = groups.map((group) => {
      const cells = group.map((p) => {
        const html = `<button type="button" class="tile" data-i="${i}">${tileImg(p, host)}</button>`;
        i += 1;
        return html;
      }).join("");
      return `<div class="post-row" data-n="${group.length}">${cells}</div>`;
    }).join("");
    scanFaces(host);
  }
  function syncSwipes() {
    document.querySelectorAll(".row-wrap").forEach((wrap) => {
      const row = $(".row", wrap);
      const hint = $(".swipe", wrap);
      if (!row || !hint) return;
      if (wrap.closest("[hidden]")) { hint.hidden = true; return; }
      hint.hidden = row.scrollWidth - row.clientWidth - row.scrollLeft <= 24;
    });
  }
  /* 相簿 strip. Cloned bands on each side let a flick coast through the seam.
     The offset shifts by one set width only after a native coast has stopped,
     so the browser's own momentum is never cancelled. The same shift runs
     during the slow auto-drift, which owns scrollLeft itself: the bands
     repeat, so the shift does not move pixels. A native flick still is not
     rebased until it rests. */
  const ALBUM_DRIFT = 28;
  const ALBUM_DRIFT_RAMP = 0.9;
  const ALBUM_FLICK_DECAY = 2.4;
  let loopLock = false;
  let loopGeom = null;
  let loopSide = 2;
  let loopWatch = 0;
  let driftRaf = 0;
  let driftDrive = false;
  let expectedScroll = null;
  let driftPos = null;
  let driftCruise = 0;
  let driftLast = 0;
  let driftViewW = -1;
  let flickV = 0;
  let userCoasting = false;
  let lastPointerType = "";
  let blockClick = 0;
  let drag = null;
  let dragMoveOn = false;
  const stripPointers = new Set();
  function albumGap() {
    const g = parseFloat(getComputedStyle(albumRow).columnGap);
    return g > 0 ? g : 10;
  }
  function mountAlbumLoop(minSide) {
    const keep = albumRow.dataset.loop === "on" ? albumLoopGeom() : null;
    const keepLeft = albumRow.scrollLeft;
    albumRow.querySelectorAll(":scope > .card.is-clone").forEach((n) => n.remove());
    delete albumRow.dataset.loop;
    loopGeom = null;
    const real = [...albumRow.querySelectorAll(":scope > .card")];
    if (real.length < 2) { loopSide = 0; return; }
    const clone = (node) => {
      const c = node.cloneNode(true);
      c.classList.add("is-clone");
      c.tabIndex = -1;
      c.setAttribute("aria-hidden", "true");
      return c;
    };
    const band = () => real.map(clone);
    let side = minSide >= 2 ? minSide : 2;
    if (!(minSide >= 2)) {
      const w = real[0].getBoundingClientRect().width;
      const viewW = albumRow.clientWidth;
      const est = w > 1 ? real.length * (w + albumGap()) - albumGap() : 0;
      if (est > 1 && viewW > 0) side = Math.max(2, Math.min(12, Math.ceil(viewW / est) + 1));
    }
    loopSide = side;
    for (let i = 0; i < side; i++) albumRow.prepend(...band());
    for (let i = 0; i < side; i++) albumRow.append(...band());
    albumRow.dataset.loop = "on";
    if (keep && keep.setW > 1 && !collections.hidden) {
      const geom = albumLoopGeom();
      if (geom && geom.setW > 1) {
        const span = ((keepLeft - keep.head) % keep.setW + keep.setW) % keep.setW;
        loopLock = true;
        albumRow.scrollLeft = geom.head + Math.min(span, geom.setW - 0.5);
        loopLock = false;
        expectedScroll = driftPos = albumRow.scrollLeft;
      }
    }
  }
  function albumLoopGeom() {
    if (loopGeom) return loopGeom;
    if (albumRow.dataset.loop !== "on" || collections.hidden) return null;
    const cards = [...albumRow.querySelectorAll(":scope > .card")];
    const real = cards.filter((n) => !n.classList.contains("is-clone"));
    if (real.length < 2) return null;
    const after = cards[cards.indexOf(real[real.length - 1]) + 1];
    if (!after) return null;
    const xOf = (el) => el.getBoundingClientRect().left - albumRow.getBoundingClientRect().left + albumRow.scrollLeft;
    const head = xOf(real[0]);
    const setW = xOf(after) - head;
    if (!(setW > 1)) return null;
    loopGeom = { head, setW };
    return loopGeom;
  }
  function shiftAlbumLoop() {
    if (loopLock || collections.hidden || app.classList.contains("is-zooming")) return;
    const geom = albumLoopGeom();
    if (!geom) return;
    const { head, setW } = geom;
    let shifted = albumRow.scrollLeft;
    let guard = 0;
    while (shifted < head - 0.25 && guard++ < 16) shifted += setW;
    while (shifted >= head + setW - 0.25 && guard++ < 16) shifted -= setW;
    if (Math.abs(shifted - albumRow.scrollLeft) < 0.5) return;
    loopLock = true;
    albumRow.scrollLeft = shifted;
    loopLock = false;
    expectedScroll = albumRow.scrollLeft;
  }
  function rebaseAlbumLoop() {
    shiftAlbumLoop();
  }
  function refreshAlbumLoop() {
    if (albumRow.dataset.loop !== "on" || collections.hidden) return;
    loopGeom = null;
    const geom = albumLoopGeom();
    if (!geom || !(geom.setW > 1)) return;
    const need = Math.max(2, Math.min(12, Math.ceil((albumRow.clientWidth + 8) / geom.setW) + 1));
    if (need > loopSide) mountAlbumLoop(need);
    else rebaseAlbumLoop();
  }
  /* Fractional scrollLeft, so a sub-pixel drift still accumulates on engines
     that truncate the property. A period shift (jump of a whole set) is kept;
     truncation of less than a pixel is not. */
  function commitStrip(pos) {
    driftDrive = true;
    albumRow.scrollLeft = pos;
    shiftAlbumLoop();
    const actual = albumRow.scrollLeft;
    expectedScroll = actual;
    driftDrive = false;
    const jump = actual - pos;
    driftPos = Math.abs(jump) > 2 ? pos + jump : pos;
  }
  function watchAlbumLoop() {
    cancelAnimationFrame(loopWatch);
    let prev = albumRow.scrollLeft;
    let still = 0;
    const tick = () => {
      if (loopLock || collections.hidden) return;
      if (driftDrive || stripPointers.size > 0) {
        still = 0;
        prev = albumRow.scrollLeft;
        loopWatch = requestAnimationFrame(tick);
        return;
      }
      const sl = albumRow.scrollLeft;
      if (Math.abs(sl - prev) < 0.35) {
        still++;
        if (still >= 5) {
          userCoasting = false;
          rebaseAlbumLoop();
          return;
        }
      } else {
        still = 0;
        prev = sl;
      }
      loopWatch = requestAnimationFrame(tick);
    };
    loopWatch = requestAnimationFrame(tick);
  }
  function motionReduced() {
    return matchMedia("(prefers-reduced-motion: reduce)").matches;
  }
  /* Hover pauses on the whole 相簿 card. A touch can leave :hover stuck after
     the finger lifts, so a touch pointer never counts as hovering. */
  function stripHovered() {
    if (lastPointerType === "touch") return false;
    if (!albumBlock.matches(":hover")) return false;
    if (lastPointerType === "mouse" || lastPointerType === "pen") return true;
    return matchMedia("(hover: hover) and (pointer: fine)").matches;
  }
  function stopDragMove() {
    if (!dragMoveOn) return;
    dragMoveOn = false;
    removeEventListener("pointermove", onStripPointerMove);
  }
  function onStripPointerDown(e) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    lastPointerType = e.pointerType;
    stripPointers.add(e.pointerId);
    cancelAnimationFrame(loopWatch);
    userCoasting = false;
    flickV = 0;
    if (e.pointerType !== "mouse" && e.pointerType !== "pen") return;
    if (!(e.target instanceof Element) || !e.target.closest("#albumRow")) return;
    if (drag) return;
    drag = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      lastX: e.clientX,
      lastT: performance.now(),
      vx: 0,
      moved: false,
    };
    dragMoveOn = true;
    addEventListener("pointermove", onStripPointerMove, { passive: false });
  }
  function onStripPointerMove(e) {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (!drag.moved) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      if (Math.abs(dy) > Math.abs(dx)) {
        stopDragMove();
        drag = null;
        return;
      }
      drag.moved = true;
      blockClick = performance.now();
      albumRow.classList.add("is-dragging");
    }
    const now = performance.now();
    const step = e.clientX - drag.lastX;
    const dt = now - drag.lastT;
    if (dt > 0 && dt < 100) drag.vx = drag.vx * 0.35 + (-step / dt * 1000) * 0.65;
    drag.lastX = e.clientX;
    drag.lastT = now;
    if (driftPos == null || Math.abs(driftPos - albumRow.scrollLeft) > 2) driftPos = albumRow.scrollLeft;
    driftPos -= step;
    commitStrip(driftPos);
    e.preventDefault();
  }
  function endStripPointer(e, cancelled) {
    stripPointers.delete(e.pointerId);
    if (!drag || drag.id !== e.pointerId) return;
    const moved = drag.moved;
    let vx = drag.vx;
    const since = performance.now() - drag.lastT;
    stopDragMove();
    drag = null;
    albumRow.classList.remove("is-dragging");
    if (!moved) return;
    blockClick = performance.now();
    if (cancelled || since > 50) return;
    if (Math.abs(vx) < 80) return;
    flickV = Math.max(-2000, Math.min(2000, vx));
  }
  function stepAlbumDrift(now) {
    driftRaf = requestAnimationFrame(stepAlbumDrift);
    const dt = driftLast ? Math.min(0.048, (now - driftLast) / 1000) : 0;
    driftLast = now;
    const live = view.screen === "collections" && !collections.hidden && albumRow.dataset.loop === "on" && !app.classList.contains("is-zooming");
    if (!live) {
      driftCruise = 0;
      flickV = 0;
      driftViewW = -1;
      userCoasting = false;
      return;
    }
    const vw = albumRow.clientWidth;
    if (vw !== driftViewW) {
      driftViewW = vw;
      refreshAlbumLoop();
    }
    if (stripPointers.size > 0) {
      driftCruise = 0;
      flickV = 0;
      return;
    }
    if (Math.abs(flickV) > 8 && dt > 0) {
      driftCruise = 0;
      if (driftPos == null || Math.abs(driftPos - albumRow.scrollLeft) > 2) driftPos = albumRow.scrollLeft;
      driftPos += flickV * dt;
      commitStrip(driftPos);
      flickV *= Math.exp(-ALBUM_FLICK_DECAY * dt);
      if (Math.abs(flickV) <= 8) flickV = 0;
      return;
    }
    flickV = 0;
    if (userCoasting || stripHovered() || motionReduced()) {
      driftCruise = 0;
      return;
    }
    if (!(dt > 0)) return;
    if (driftPos == null || Math.abs(driftPos - albumRow.scrollLeft) > 2) driftPos = albumRow.scrollLeft;
    driftCruise = Math.min(1, driftCruise + dt / ALBUM_DRIFT_RAMP);
    const ramp = driftCruise * driftCruise * (3 - 2 * driftCruise);
    driftPos += ALBUM_DRIFT * ramp * dt;
    commitStrip(driftPos);
  }
  function armAlbumDrift() {
    if (driftRaf) return;
    albumBlock.addEventListener("pointerdown", onStripPointerDown);
    albumBlock.addEventListener("click", (e) => {
      if (!blockClick || performance.now() - blockClick > 700) return;
      blockClick = 0;
      e.preventDefault();
      e.stopPropagation();
    }, true);
    albumRow.addEventListener("dragstart", (e) => e.preventDefault());
    addEventListener("pointerdown", (e) => { lastPointerType = e.pointerType; }, true);
    addEventListener("pointermove", (e) => { lastPointerType = e.pointerType; }, true);
    addEventListener("pointerup", (e) => endStripPointer(e, false));
    addEventListener("pointercancel", (e) => endStripPointer(e, true));
    addEventListener("blur", () => {
      stripPointers.clear();
      stopDragMove();
      drag = null;
      flickV = 0;
      albumRow.classList.remove("is-dragging");
    });
    driftRaf = requestAnimationFrame(stepAlbumDrift);
  }
  function cardInView(row, key) {
    const port = row.getBoundingClientRect();
    let best = null;
    let bestRank = 0;
    row.querySelectorAll(":scope > .card").forEach((el) => {
      if (el.dataset.album !== String(key)) return;
      const r = el.getBoundingClientRect();
      const overlap = Math.min(r.right, port.right) - Math.max(r.left, port.left);
      if (overlap <= 0) return;
      const rank = overlap + (el.classList.contains("is-clone") ? 0 : 0.25);
      if (rank > bestRank) { bestRank = rank; best = el; }
    });
    return best;
  }
  /* A category's photos swipe sideways in the viewer. Same chevrons as a row:
     shown while a later photo remains, hidden on the last one or while zoomed. */
  function syncPhotoSwipe() {
    const album = currentAlbum();
    const photos = (album && album.photos) || [];
    const category = !!(album && (album.kind === "theme" || album.kind === "model"));
    const more = view.screen === "photo" && category && zoom.s <= 1.01 && view.index < photos.length - 1;
    if (photoSwipe.hidden !== !more) photoSwipe.hidden = !more;
  }
  function renderHome() {
    const all = albumByKey("all");
    libCount.textContent = all ? String(all.photos.length.toLocaleString("zh-CN")) : "";
    tiles(all ? all.photos : [], libGrid);
    modelRow.innerHTML = models().map((a) => card(a, "model")).join("");
    albumRow.innerHTML = themes().map((a) => card(a, "album")).join("");
    mountAlbumLoop();
    albumBoard.innerHTML = themes().map((a) => card(a, "album")).join("");
    scanFaces(modelRow);
    scanFaces(albumRow);
    scanFaces(albumBoard);
    syncSwipes();
    paintWorld();
  }
  function paintWorld() {
    const el = $("#worldPhoto");
    if (!el) return;
    const all = albumByKey("all");
    const hero = all && all.photos[0];
    el.style.backgroundImage = hero ? `url("${hero.thumb}")` : "";
  }
  function ensureAlbum(key) {
    const album = albumByKey(key);
    if (!album) return;
    const titleEl = $("#albumTitle");
    if (titleEl && titleEl.dataset.owned !== "glisse") titleEl.textContent = album.title;
    const mode = arrangeMode(album);
    paintArrange(album);
    const sig = key + "\0" + sortKey + "\0" + timeDir + "\0" + mode;
    if (renderedKey === sig) return;
    renderedKey = sig;
    if (mode === "time") {
      const groups = rowsByPost(album);
      album.photos = groups.flat();
      tilesByPost(groups, albumGrid);
    } else {
      album.photos = ordered(album);
      tiles(album.photos, albumGrid);
    }
    albumPane.scrollTop = 0;
  }

  function place(animate) {
    if (!flying) {
      photo.style.transition = animate && !reduced ? "transform .28s cubic-bezier(.32,.72,0,1)" : "none";
      photo.style.transform = zoom.s === 1 && zoom.x === 0 && zoom.y === 0 && !animate
        ? ""
        : `translate3d(${zoom.x}px, ${zoom.y}px, 0) scale(${zoom.s})`;
      if (zoom.s === 1 && zoom.x === 0 && zoom.y === 0 && animate) {
        photo.style.transition = "transform .28s cubic-bezier(.32,.72,0,1)";
        photo.style.transform = "translate3d(0,0,0) scale(1)";
      }
    }
    syncPhotoSwipe();
  }
  function resetZoom(animate) {
    zoom = { x: 0, y: 0, s: 1 };
    if (!flying) {
      photo.style.transition = animate && !reduced ? "transform .28s cubic-bezier(.32,.72,0,1)" : "none";
      photo.style.transform = "";
    }
    syncPhotoSwipe();
  }
  function clampPan() {
    const w = photo.offsetWidth || 0;
    const h = photo.offsetHeight || 0;
    const maxX = Math.max(0, (w * (zoom.s - 1)) / 2);
    const maxY = Math.max(0, (h * (zoom.s - 1)) / 2);
    zoom.x = Math.max(-maxX, Math.min(maxX, zoom.x));
    zoom.y = Math.max(-maxY, Math.min(maxY, zoom.y));
  }
  function mountImage(ph) {
    if (!ph) return;
    if (ph.w > 0 && ph.h > 0) photo.style.aspectRatio = ph.w + " / " + ph.h;
    else photo.style.removeProperty("aspect-ratio");
    if (photo.dataset.src !== ph.src) {
      photo.dataset.src = ph.src;
      if (photo.crossOrigin !== "anonymous") photo.crossOrigin = "anonymous";
      photo.src = ph.src;
    }
    if (photoBleed && photoBleed.dataset.src !== ph.src) {
      photoBleed.dataset.src = ph.src;
      if (photoBleed.crossOrigin !== "anonymous") photoBleed.crossOrigin = "anonymous";
      photoBleed.src = ph.src;
    }
  }
  function preload(index) {
    const photos = currentAlbum().photos;
    [index - 1, index + 1].forEach((i) => { if (photos[i]) { const im = new Image(); im.src = photos[i].src; } });
  }
  function fillSheet() {
    const ph = currentPhoto();
    const text = ph && typeof ph.prompt === "string" ? ph.prompt : "";
    sheetBody.textContent = text.trim() ? text : "";
    sheetBody.scrollTop = 0;
  }
  function setSheet(open) {
    sheetOpen = !!open;
    if (sheetOpen) fillSheet();
    sheet.classList.toggle("open", sheetOpen);
    sheet.inert = !sheetOpen;
    sheet.setAttribute("aria-hidden", sheetOpen ? "false" : "true");
    const info = $("#infoBtn");
    if (info) info.setAttribute("aria-expanded", sheetOpen ? "true" : "false");
    publishChrome();
  }
  function flyFrom(el) {
    if (!el || reduced) return;
    const first = el.getBoundingClientRect();
    const last = photo.getBoundingClientRect();
    if (last.width < 8 || first.width < 8) return;
    const dx = first.left - last.left;
    const dy = first.top - last.top;
    const sx = first.width / last.width;
    const sy = first.height / last.height;
    flying = true;
    photo.style.transformOrigin = "top left";
    photo.style.transition = "none";
    photo.style.transform = `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      photo.style.transition = "transform .52s cubic-bezier(.22,1.08,.32,1)";
      photo.style.transform = "translate(0,0) scale(1)";
      const done = () => { flying = false; photo.style.transformOrigin = ""; photo.removeEventListener("transitionend", done); };
      photo.addEventListener("transitionend", done);
      setTimeout(done, 560);
    }));
  }

  /* Shared-element zoom. The albums block grows into the all-albums page.
     An album cover grows into that album's grid, carried by a hero still. */
  const ZOOM_MS = 620;
  const ZOOM_EASE = "cubic-bezier(.16, .84, .24, 1)";
  function cancelAnims() {
    liveAnims.splice(0).forEach((a) => { try { a.cancel(); } catch (e) { /* already finished */ } });
  }
  function relRect(el) {
    const a = app.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    return { x: r.left - a.left, y: r.top - a.top, w: r.width, h: r.height, ax: a.width, ay: a.height };
  }
  function clearHeroes() {
    app.querySelectorAll(".zoom-hero").forEach((n) => n.remove());
    albumGrid.querySelectorAll(".tile").forEach((t) => {
      if (t.dataset.zoomHide) { t.style.opacity = ""; delete t.dataset.zoomHide; }
    });
  }
  function releasePane(pane) {
    pane.classList.remove("zoom");
    pane.style.transition = "";
    pane.style.transform = "";
    pane.style.transformOrigin = "";
    pane.style.borderRadius = "";
    pane.style.opacity = "";
    pane.style.clipPath = "";
  }
  function findCard(scope, key) {
    if (!scope || key == null || key === "") return null;
    let list = [];
    try { list = [...scope.querySelectorAll('.card[data-album="' + CSS.escape(String(key)) + '"]')]; }
    catch (e) { return null; }
    return list.find((el) => !el.classList.contains("is-clone")) || list[0] || null;
  }
  function revealEl(el) {
    try { el.scrollIntoView({ block: "nearest", inline: "center", behavior: "instant" }); }
    catch (e) { try { el.scrollIntoView({ block: "nearest", inline: "center" }); } catch (err) { /* ignore */ } }
  }
  function track(anim) {
    if (anim) liveAnims.push(anim);
    return anim;
  }
  function whenDone(gen, anims, finish) {
    let closed = false;
    const done = () => {
      if (closed || gen !== zoomGen) return;
      closed = true;
      finish();
    };
    anims.forEach((a) => { if (a) a.onfinish = done; });
    setTimeout(done, ZOOM_MS + 80);
  }
  /* Grow a pane out of sourceEl. Opaque the whole way, so the page reads as
     one surface expanding instead of a crossfade. */
  function zoomFrom(pane, sourceEl, opening, finish) {
    const gen = ++zoomGen;
    cancelAnims();
    clearHeroes();
    const rect = relRect(sourceEl);
    const fit = rect.ax > 8 && rect.ay > 8 ? Math.min(rect.w / rect.ax, rect.h / rect.ay) : 0;
    const s = Math.max(0.32, Math.min(0.52, fit || 0.36));
    if (!fit) { finish(); return; }
    const ox = rect.x + rect.w / 2;
    const oy = rect.y + rect.h / 2;
    const origin = ox.toFixed(1) + "px " + oy.toFixed(1) + "px";
    const radius = Math.round(22 / s);
    pane.classList.add("zoom");
    pane.hidden = false;
    pane.style.transition = "none";
    pane.style.transformOrigin = origin;
    pane.style.opacity = "1";
    pane.style.clipPath = "";
    app.classList.add("is-zooming");
    const small = { transform: "scale(" + s.toFixed(3) + ")", transformOrigin: origin, borderRadius: radius + "px", opacity: opening ? 1 : 0 };
    const full = { transform: "scale(1)", transformOrigin: origin, borderRadius: "0px", opacity: 1 };
    pane.style.transform = opening ? "scale(" + s.toFixed(3) + ")" : "scale(1)";
    pane.style.borderRadius = opening ? radius + "px" : "0px";
    const anim = track(pane.animate(opening ? [small, full] : [full, small], {
      duration: ZOOM_MS,
      easing: ZOOM_EASE,
      fill: "both",
    }));
    whenDone(gen, [anim], () => {
      cancelAnims();
      releasePane(pane);
      app.classList.remove("is-zooming");
      finish();
    });
  }
  function zoomAlbums(sourceEl, opening, finish) {
    zoomFrom(albumsPane, sourceEl, opening, finish);
  }
  function zoomAlbum(card, opening, finish) {
    albumPane.classList.add("zoom");
    app.classList.add("in-album");
    albumPane.hidden = false;
    if (opening) albumPane.scrollTop = 0;
    zoomFrom(albumPane, card, opening, finish);
  }

  function roots() {
    return view.screen === "collections" || view.screen === "albums" || view.screen === "album" || (view.screen === "photo" && view.album !== "all" && view.album !== "search")
      ? "collections" : "library";
  }
  function paintTabs() {
    const tab = view.screen === "search" ? "" : roots();
    document.querySelectorAll(".tab").forEach((b) => b.classList.toggle("on", b.dataset.tab === tab));
    $("#searchBtn").classList.toggle("on", view.screen === "search");
    device.classList.toggle("on-photo", view.screen === "photo");
    const album = currentAlbum();
    document.title = view.screen === "album" && album ? album.title : view.screen === "albums" ? "相簿" : view.screen === "collections" ? "精选集" : "资料库";
    if (themeMeta) themeMeta.setAttribute("content", view.screen === "photo" ? "#000000" : view.screen === "library" ? "#000000" : "#f5f5f7");
    const backLabel = $("#photoBackLabel");
    if (backLabel && backLabel.isConnected) backLabel.textContent = "Back";
    publishChrome();
  }
  function syncInert() {
    library.inert = view.screen !== "library";
    collections.inert = view.screen !== "collections";
    albumsPane.inert = view.screen !== "albums";
    albumPane.inert = view.screen !== "album";
    searchPane.inert = view.screen !== "search";
  }

  let albumTimer = 0;
  let albumsTimer = 0;
  let viewTimer = 0;
  function hideAlbumSoon(anim) {
    app.classList.remove("in-album");
    clearTimeout(albumTimer);
    const hide = () => { if (view.screen !== "album" && !(view.screen === "photo" && view.album !== "all")) albumPane.hidden = true; };
    if (anim && !reduced) albumTimer = setTimeout(hide, 420);
    else hide();
  }
  function hideAlbumsSoon(anim) {
    clearTimeout(albumsTimer);
    const hide = () => {
      if (view.screen !== "albums") { albumsPane.hidden = true; releasePane(albumsPane); }
    };
    if (anim && !reduced && !albumsPane.hidden) {
      albumsPane.classList.add("zoom");
      albumsPane.style.transition = "opacity .24s linear, transform .24s var(--ease)";
      albumsPane.style.opacity = "0";
      albumsPane.style.transform = "scale(.98)";
      albumsTimer = setTimeout(hide, 240);
    } else hide();
  }
  function settleUnderlays() {
    collections.hidden = view.screen !== "collections";
    if (view.screen !== "albums") { albumsPane.hidden = true; releasePane(albumsPane); }
    if (view.screen !== "album" && !(view.screen === "photo" && view.album !== "all" && view.album !== "search")) {
      albumPane.hidden = true;
      app.classList.remove("in-album");
      releasePane(albumPane);
    }
    app.classList.remove("is-zooming");
  }
  function syncChrome(next, anim, prevView) {
    const prev = prevView ? prevView.screen : "";
    const showAlbum = next.screen === "album" || (next.screen === "photo" && next.album !== "all" && next.album !== "search");
    library.hidden = !(next.screen === "library" || (next.screen === "photo" && (next.album === "all" || !showAlbum)));
    searchPane.hidden = next.screen !== "search";
    const intent = openZoom;
    openZoom = null;
    const zoomAlbumFrom = intent && intent.kind === "album" && showAlbum && prev !== "album" && prev !== "photo" && anim && !reduced && intent.el && intent.el.isConnected
      ? intent.el : null;
    const zoomAlbumsFrom = intent && intent.kind === "albums" && next.screen === "albums" && anim && !reduced && intent.el && intent.el.isConnected
      ? intent.el : null;
    let zoomAlbumBack = null;
    if (!showAlbum && prev === "album" && anim && !reduced && (next.screen === "collections" || next.screen === "albums")) {
      if (next.screen === "collections") collections.hidden = false;
      if (next.screen === "albums") { albumsPane.hidden = false; void albumsPane.offsetWidth; }
      void app.offsetWidth;
      const scope = next.screen === "albums" ? albumBoard : albumRow;
      const card = findCard(scope, prevView.album);
      if (card) {
        revealEl(card);
        if (scope === albumRow) rebaseAlbumLoop();
        zoomAlbumBack = (scope === albumRow && cardInView(albumRow, prevView.album)) || card;
      }
    }
    let zoomAlbumsBack = null;
    if (!zoomAlbumBack && prev === "albums" && next.screen === "collections" && anim && !reduced && albumBlock) {
      collections.hidden = false;
      void app.offsetWidth;
      revealEl(albumBlock);
      zoomAlbumsBack = albumBlock;
    }

    if (zoomAlbumsFrom || zoomAlbumsBack || (zoomAlbumFrom && prev === "collections") || (zoomAlbumBack && next.screen === "collections")) collections.hidden = false;
    else collections.hidden = next.screen !== "collections";
    if ((zoomAlbumFrom && prev === "albums") || (zoomAlbumBack && next.screen === "albums")) albumsPane.hidden = false;

    clearTimeout(albumTimer);
    clearTimeout(albumsTimer);

    if (showAlbum) {
      albumPane.hidden = false;
      if (prev !== "album" && prev !== "photo") albumPane.scrollTop = 0;
      if (zoomAlbumFrom) zoomAlbum(zoomAlbumFrom, true, settleUnderlays);
      else if (anim && prev !== "album" && prev !== "photo" && !reduced) {
        releasePane(albumPane);
        void albumPane.offsetWidth;
        requestAnimationFrame(() => app.classList.add("in-album"));
      } else {
        releasePane(albumPane);
        app.classList.add("in-album");
      }
    } else if (zoomAlbumBack) {
      zoomAlbum(zoomAlbumBack, false, () => {
        albumPane.hidden = true;
        app.classList.remove("in-album");
        settleUnderlays();
      });
    } else if (prev === "album" || app.classList.contains("in-album")) hideAlbumSoon(anim);

    if (next.screen === "albums") {
      albumsPane.hidden = false;
      if (zoomAlbumsFrom) {
        albumsPane.scrollTop = 0;
        zoomAlbums(zoomAlbumsFrom, true, settleUnderlays);
      } else {
        if (prev !== "album") albumsPane.scrollTop = 0;
        releasePane(albumsPane);
      }
    } else if (zoomAlbumsBack) {
      zoomAlbums(zoomAlbumsBack, false, () => {
        albumsPane.hidden = true;
        settleUnderlays();
      });
    } else if (prev === "albums" && !zoomAlbumBack && !zoomAlbumFrom) hideAlbumsSoon(anim && !showAlbum);

    const tabOn = next.screen !== "photo";
    $("#tabbar").hidden = !tabOn;
    if (!collections.hidden) refreshAlbumLoop();
    if (next.screen === "collections") requestAnimationFrame(() => { refreshAlbumLoop(); syncSwipes(); });
    if (next.screen === "photo") {
      viewer.hidden = false;
      viewer.style.transition = "";
      viewer.style.transform = "";
      if (anim && prev !== "photo" && !reduced) {
        void viewer.offsetWidth;
        requestAnimationFrame(() => viewer.classList.add("is-open"));
      } else viewer.classList.add("is-open");
      if (prev !== "photo") {
        const backBtn = $("#photoBack");
        if (backBtn) backBtn.focus({ preventScroll: true });
      }
    } else if (prev === "photo") {
      setSheet(false);
      resetZoom(false);
      viewer.classList.remove("is-open");
      clearTimeout(viewTimer);
      const hide = () => { if (view.screen !== "photo") viewer.hidden = true; };
      if (anim && !reduced) viewTimer = setTimeout(hide, 380);
      else hide();
    }
  }

  function back() {
    if (history.state && history.state.screen && history.state.screen !== "library") history.back();
    else if (view.screen === "photo") go({ screen: view.album === "all" ? "library" : "album", album: view.album, index: view.index }, "push");
    else if (view.screen !== "library") go({ screen: "library", album: "all", index: 0 }, "push");
  }
  function urlFor(v) {
    const base = location.pathname + location.search;
    if (!v || v.screen === "library") return base;
    const q = new URLSearchParams();
    if (v.screen === "collections") q.set("t", "collections");
    else if (v.screen === "albums") q.set("t", "albums");
    else if (v.screen === "search") q.set("t", "search");
    else {
      q.set("a", v.album);
      if (v.screen === "photo") {
        const album = albumByKey(v.album);
        const ph = album && album.photos[v.index];
        if (ph) { q.set("p", ph.postId); q.set("k", String(ph.k)); }
      }
    }
    return base + "#" + q.toString();
  }
  function payload() {
    const data = { screen: view.screen, album: view.album, index: view.index };
    if (view.screen === "photo") {
      const ph = currentPhoto();
      if (ph) { data.postId = ph.postId; data.k = ph.k; }
    }
    return data;
  }

  function go(next, mode) {
    const album = next.album && albumByKey(next.album) ? next.album : (view.album || "all");
    const comingAlbum = next.screen === "library" || next.screen === "collections" || next.screen === "albums" ? "all" : album;
    if (next.screen === "album" || (next.screen === "photo" && comingAlbum !== "all" && comingAlbum !== "search")) ensureAlbum(comingAlbum);
    const photos = (albumByKey(comingAlbum) || { photos: [] }).photos;
    let index = next.index || 0;
    if (next.postId && photos.length) {
      let found = photos.findIndex((p) => p.postId === String(next.postId) && (next.k == null || p.k === next.k));
      if (found < 0) found = photos.findIndex((p) => p.postId === String(next.postId));
      if (found >= 0) index = found;
    }
    if (index < 0 || index >= photos.length) index = 0;
    const coming = { screen: next.screen, album: comingAlbum, index };
    const prevView = view;
    const from = openFrom;
    openFrom = null;
    view = coming;
    if (coming.screen === "photo") {
      resetZoom(false);
      mountImage(photos[index] || (albumByKey(coming.album) || {}).photos?.[index]);
      preload(index);
      if (sheetOpen) fillSheet();
    } else if (prevView.screen === "photo") setSheet(false);
    syncChrome(coming, mode !== "replace", prevView);
    syncInert();
    paintTabs();
    syncPhotoSwipe();
    if (coming.screen === "photo" && from) requestAnimationFrame(() => flyFrom(from));
    if (coming.screen === "search") setTimeout(() => query.focus(), 40);
    const data = payload();
    const url = urlFor(view);
    if (mode === "push") history.pushState(data, "", url);
    else if (mode === "replace") history.replaceState(data, "", url);
  }

  function readLocation() {
    const raw = location.hash.replace(/^#/, "");
    if (!raw) return { screen: "library" };
    const q = new URLSearchParams(raw);
    if (q.get("t") === "collections") return { screen: "collections" };
    if (q.get("t") === "albums") return { screen: "albums" };
    if (q.get("t") === "search") return { screen: "search" };
    const pid = q.get("p");
    const kRaw = q.get("k");
    const k = kRaw == null || kRaw === "" ? null : +kRaw;
    const wanted = q.get("a");
    const find = (key) => {
      const album = albumByKey(key);
      if (!album || !pid) return -1;
      let i = album.photos.findIndex((p) => p.postId === pid && (k == null || p.k === k));
      if (i < 0) i = album.photos.findIndex((p) => p.postId === pid);
      return i;
    };
    if (pid && !wanted) {
      const i = find("all");
      return i >= 0 ? { screen: "photo", album: "all", index: i } : { screen: "library" };
    }
    if (wanted && albumByKey(wanted)) {
      if (pid) {
        const i = find(wanted);
        if (i >= 0) return { screen: "photo", album: wanted, index: i };
      }
      return { screen: "album", album: wanted };
    }
    return { screen: "library" };
  }

  function runSearch() {
    const needle = query.value.trim().toLowerCase();
    if (!needle) { searchAlbums.innerHTML = ""; searchGrid.innerHTML = ""; return; }
    const albums = ALBUMS.filter((a) => a.kind !== "all" && a.title.toLowerCase().includes(needle));
    searchAlbums.innerHTML = albums.map((a) => card(a, a.kind === "model" ? "model" : "album")).join("");
    scanFaces(searchAlbums);
    const hits = [];
    const seen = new Set();
    (albumByKey("all").photos || []).forEach((p) => {
      if (seen.has(p.src)) return;
      if ((p.prompt || "").toLowerCase().includes(needle)) { seen.add(p.src); hits.push(p); }
    });
    tiles(hits, searchGrid);
  }

  function step(dir) {
    if (view.screen !== "photo" || zoom.s > 1.01 || flying) return;
    const photos = currentAlbum().photos;
    const n = view.index + dir;
    if (n < 0 || n >= photos.length) { zoom.x = 0; zoom.y = 0; zoom.s = 1; place(true); return; }
    const token = ++slideToken;
    const w = stage.clientWidth || device.clientWidth || 320;
    zoom = { x: -dir * w, y: 0, s: 1 };
    photo.style.transition = reduced ? "none" : "transform .28s cubic-bezier(.32,.72,0,1)";
    photo.style.transform = `translate3d(${zoom.x}px,0,0)`;
    const finish = () => {
      if (token !== slideToken) return;
      slideToken++;
      view.index = n;
      mountImage(photos[n]);
      preload(n);
      if (sheetOpen) fillSheet();
      syncPhotoSwipe();
      photo.style.transition = "none";
      photo.style.transform = `translate3d(${dir * w}px,0,0)`;
      requestAnimationFrame(() => {
        photo.style.transition = reduced ? "none" : "transform .28s cubic-bezier(.32,.72,0,1)";
        photo.style.transform = "translate3d(0,0,0)";
        zoom = { x: 0, y: 0, s: 1 };
      });
      history.replaceState(payload(), "", urlFor(view));
    };
    const onEnd = (e) => { if (e.target === photo && e.propertyName === "transform") finish(); };
    photo.addEventListener("transitionend", onEnd);
    setTimeout(() => { photo.removeEventListener("transitionend", onEnd); finish(); }, reduced ? 0 : 320);
  }

  function bindStage() {
    const pts = new Map();
    let mode = "";
    let origin = null;
    let dx = 0;
    let dy = 0;
    let moved = false;
    let pinch0 = 1;
    let scale0 = 1;
    let lastTap = 0;
    const down = (e) => {
      if (flying || (e.button != null && e.button !== 0)) return;
      try { stage.setPointerCapture(e.pointerId); } catch (err) { /* already captured */ }
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 1) {
        mode = "";
        origin = { x: e.clientX, y: e.clientY, zx: zoom.x, zy: zoom.y };
        dx = 0; dy = 0; moved = false;
      } else if (pts.size >= 2) {
        mode = "pinch";
        const [a, b] = [...pts.values()];
        pinch0 = Math.hypot(a.x - b.x, a.y - b.y) || 1;
        scale0 = zoom.s;
      }
    };
    const move = (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (mode === "pinch" && pts.size >= 2) {
        const [a, b] = [...pts.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
        zoom.s = Math.min(4, Math.max(1, scale0 * (d / pinch0)));
        if (zoom.s === 1) { zoom.x = 0; zoom.y = 0; }
        else clampPan();
        flying = false;
        place(false);
        moved = true;
        return;
      }
      if (pts.size !== 1 || !origin) return;
      dx = e.clientX - origin.x;
      dy = e.clientY - origin.y;
      if (!mode) {
        if (Math.hypot(dx, dy) < 8) return;
        moved = true;
        if (zoom.s > 1.01) mode = "pan";
        else if (Math.abs(dx) > Math.abs(dy) * 1.15) mode = "h";
        else if (dy > 6 && Math.abs(dy) > Math.abs(dx)) mode = "v";
        else mode = "x";
      }
      if (mode === "h") {
        e.preventDefault();
        const photos = currentAlbum().photos;
        let x = dx;
        if ((view.index <= 0 && x > 0) || (view.index >= photos.length - 1 && x < 0)) x *= 0.32;
        zoom.x = x; zoom.y = 0; zoom.s = 1;
        flying = false;
        place(false);
      } else if (mode === "v") {
        e.preventDefault();
        viewer.style.transition = "none";
        viewer.style.transform = `translate3d(0, ${Math.max(0, dy)}px, 0)`;
      } else if (mode === "pan") {
        e.preventDefault();
        zoom.x = origin.zx + dx;
        zoom.y = origin.zy + dy;
        clampPan();
        flying = false;
        place(false);
      }
    };
    const up = (e) => {
      if (!pts.has(e.pointerId) && e.type !== "pointercancel") return;
      pts.delete(e.pointerId);
      if (pts.size > 0) {
        if (pts.size < 2 && mode === "pinch") mode = zoom.s > 1.01 ? "pan" : "";
        return;
      }
      const was = mode;
      mode = "";
      if (was === "h") {
        if (dx <= -48) step(1);
        else if (dx >= 48) step(-1);
        else { zoom.x = 0; zoom.y = 0; zoom.s = 1; place(true); }
      } else if (was === "v") {
        if (dy > 88) {
          viewer.style.transition = reduced ? "none" : "transform .28s cubic-bezier(.32,.72,0,1)";
          viewer.style.transform = "translate3d(0, 100%, 0)";
          setTimeout(() => back(), reduced ? 0 : 220);
        } else {
          viewer.style.transition = "";
          viewer.style.transform = "";
        }
      } else if (was === "pan" || was === "pinch") {
        if (zoom.s <= 1.02) { zoom.s = 1; zoom.x = 0; zoom.y = 0; }
        clampPan();
        place(true);
      } else if (!moved) {
        const now = performance.now();
        if (sheetOpen) { setSheet(false); lastTap = 0; }
        else if (now - lastTap < 280) {
          if (zoom.s > 1) resetZoom(true);
          else { zoom.s = 2.2; zoom.x = 0; zoom.y = 0; place(true); }
          lastTap = 0;
        } else lastTap = now;
      }
      origin = null;
    };
    stage.addEventListener("pointerdown", down);
    stage.addEventListener("pointermove", move, { passive: false });
    stage.addEventListener("pointerup", up);
    stage.addEventListener("pointercancel", up);
    stage.addEventListener("contextmenu", (e) => e.preventDefault());
  }

  function openTile(host, el) {
    const album = host === libGrid ? "all" : host === albumGrid ? view.album : "search";
    if (album === "search") {
      const hits = [...searchGrid.querySelectorAll(".tile")];
      const photos = hits.map((_, i) => {
        const src = hits[i].querySelector("img").getAttribute("src");
        return (albumByKey("all").photos || []).find((p) => p.thumb === src || p.src === src);
      }).filter(Boolean);
      let search = albumByKey("search");
      if (!search) { search = { key: "search", title: "搜索", kind: "search", photos }; ALBUMS.push(search); }
      else search.photos = photos;
    }
    openFrom = el;
    go({ screen: "photo", album, index: +el.dataset.i }, "push");
  }

  function bind() {
    document.querySelectorAll(".tab").forEach((b) => b.addEventListener("click", () => {
      if (view.screen === b.dataset.tab) return;
      go({ screen: b.dataset.tab, album: "all", index: 0 }, "push");
    }));
    $("#searchBtn").addEventListener("click", () => {
      if (view.screen === "search") { query.focus(); return; }
      go({ screen: "search", album: "all", index: 0 }, "push");
    });
    query.addEventListener("input", runSearch);
    const openAlbum = (e) => {
      const b = e.target.closest(".card");
      if (!b) return;
      if (b.closest("#albumRow") || b.closest("#albumBoard")) openZoom = { kind: "album", el: b };
      go({ screen: "album", album: b.dataset.album, index: 0 }, "push");
    };
    modelRow.addEventListener("click", openAlbum);
    albumRow.addEventListener("click", openAlbum);
    albumBoard.addEventListener("click", openAlbum);
    albumBlock.addEventListener("click", (e) => {
      if (e.target.closest(".card") || view.screen !== "collections") return;
      openZoom = { kind: "albums", el: albumBlock };
      go({ screen: "albums", album: "all", index: 0 }, "push");
    });
    modelRow.addEventListener("scroll", syncSwipes, { passive: true });
    albumRow.addEventListener("scroll", () => {
      if (loopLock || driftDrive) return;
      /* Chrome fires the scroll event after scrollLeft returns, so a drift
         step would otherwise look like a user coast and stop the next one. */
      if (expectedScroll != null && Math.abs(albumRow.scrollLeft - expectedScroll) <= 1) return;
      expectedScroll = null;
      syncSwipes();
      userCoasting = true;
      driftPos = albumRow.scrollLeft;
      watchAlbumLoop();
    }, { passive: true });
    addEventListener("resize", () => {
      loopGeom = null;
      driftViewW = -1;
      refreshAlbumLoop();
      syncSwipes();
    });
    armAlbumDrift();
    searchAlbums.addEventListener("click", openAlbum);
    libGrid.addEventListener("click", (e) => {
      const b = e.target.closest(".tile");
      if (b && view.screen !== "photo") openTile(libGrid, b);
    });
    albumGrid.addEventListener("click", (e) => {
      const b = e.target.closest(".tile");
      if (b && view.screen !== "photo") openTile(albumGrid, b);
    });
    searchGrid.addEventListener("click", (e) => {
      const b = e.target.closest(".tile");
      if (b && view.screen !== "photo") openTile(searchGrid, b);
    });
    $("#albumBar").addEventListener("click", (e) => {
      if (e.target.closest("#albumBack")) back();
    });
    $("#albumsBack").addEventListener("click", () => back());
    $("#albumSort").addEventListener("click", (e) => {
      const b = e.target.closest("[data-sort]");
      if (!b) return;
      chooseSort(b.dataset.sort);
    });
    $("#albumArrange").addEventListener("click", (e) => {
      const b = e.target.closest("[data-arrange]");
      if (!b) return;
      chooseArrange(b.dataset.arrange);
    });
    paintSort();
    $("#viewerBar").addEventListener("click", (e) => {
      if (e.target.closest("#photoBack")) back();
      else if (e.target.closest("#infoBtn")) { e.stopPropagation(); setSheet(!sheetOpen); }
    });
    $("#viewerBar").addEventListener("keydown", (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      const backBtn = e.target.closest && e.target.closest("#photoBack");
      const info = e.target.closest && e.target.closest("#infoBtn");
      if (!backBtn && !info) return;
      if (e.target.closest("button, a, input")) return;
      e.preventDefault();
      if (backBtn) back();
      else { e.stopPropagation(); setSheet(!sheetOpen); }
    });
    $("#grab").addEventListener("click", () => setSheet(false));
    addEventListener("keydown", (e) => {
      const gate = $("#gate");
      if (gate && !gate.hidden) return;
      if (view.screen === "photo") {
        if (e.key === "Escape") { if (sheetOpen) setSheet(false); else back(); }
        else if (e.key === "ArrowRight") { e.preventDefault(); step(1); }
        else if (e.key === "ArrowLeft") { e.preventDefault(); step(-1); }
      } else if ((view.screen === "album" || view.screen === "albums" || view.screen === "search" || view.screen === "collections") && e.key === "Escape") back();
    });
    addEventListener("popstate", () => {
      const s = history.state || { screen: "library", album: "all", index: 0 };
      go({ screen: s.screen || "library", album: s.album || "all", index: s.index || 0, postId: s.postId, k: s.k }, "quiet");
    });
    const focusables = (root) => [...root.querySelectorAll("a[href], button, input, [role='button']")].filter((n) => !n.disabled && !n.closest("[inert]") && n.getClientRects().length);
    setSheet(false);
    addEventListener("keydown", (e) => {
      if (e.key !== "Tab") return;
      const gate = $("#gate");
      const root = gate && !gate.hidden ? gate : view.screen === "photo" && !viewer.hidden ? viewer : null;
      if (!root) return;
      const nodes = focusables(root);
      if (!nodes.length) return;
      const first = nodes[0], last = nodes[nodes.length - 1];
      if (!root.contains(document.activeElement)) { e.preventDefault(); (e.shiftKey ? last : first).focus(); return; }
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
    bindStage();
  }

  const GATE_DEFAULT = {
    adult_notice: true,
    adult_notice_text: "本站包含 NSFW 内容：AI 生成的成人时尚写真（均为虚构成年模特，无裸露）。请确认后继续浏览。",
    adult_notice_text_en: "This site contains NSFW content: AI-generated adult fashion portraits (all fictional adult models, no nudity). Please confirm to continue browsing.",
    adult_notice_confirm: "我已知晓，进入",
    adult_notice_confirm_en: "I understand, enter",
    adult_notice_leave: "离开",
    adult_notice_leave_en: "Leave",
  };
  function gate(cfg) {
    if (cfg && cfg.adult_notice === false) {
      document.documentElement.classList.remove("gate-pending");
      device.inert = false;
      return;
    }
    cfg = Object.assign({}, GATE_DEFAULT, cfg || {});
    const zh = cfg.adult_notice_text || "";
    const en = cfg.adult_notice_text_en || "";
    const yesZh = cfg.adult_notice_confirm || "进入";
    const yesEn = cfg.adult_notice_confirm_en || "";
    const noZh = cfg.adult_notice_leave || "离开";
    const noEn = cfg.adult_notice_leave_en || "";
    $("#gateText").textContent = zh;
    $("#gateTextEn").textContent = en;
    $("#gateYesZh").textContent = yesZh;
    $("#gateYesEn").textContent = yesEn;
    $("#gateNoZh").textContent = noZh;
    $("#gateNoEn").textContent = noEn;
    $("#gateYes").setAttribute("aria-label", [yesZh, yesEn].filter(Boolean).join(" "));
    $("#gateNo").setAttribute("aria-label", [noZh, noEn].filter(Boolean).join(" "));
    const g = $("#gate");
    document.documentElement.classList.add("gate-pending");
    g.hidden = false;
    device.inert = true;
    setTimeout(() => $("#gateYes").focus(), 50);
    $("#gateYes").onclick = () => {
      g.hidden = true;
      document.documentElement.classList.remove("gate-pending");
      device.inert = false;
      paintWorld();
    };
  }

  function chromeState() {
    const album = ALBUMS.length ? currentAlbum() : null;
    const open = view.screen === "album" || (view.screen === "photo" && album && album.kind !== "all" && album.kind !== "search");
    const shown = open ? album : null;
    return {
      title: shown ? shown.title : "",
      model: !!(shown && shown.kind === "model"),
      arrange: arrangeMode(shown),
      sheetOpen: !!sheetOpen,
    };
  }
  function publishChrome() {
    dispatchEvent(new CustomEvent("yll-chrome"));
  }
  window.__yll = {
    state: chromeState,
    arrange(mode) { chooseArrange(mode); },
    subscribe(fn) {
      const on = () => fn(chromeState());
      addEventListener("yll-chrome", on);
      return () => removeEventListener("yll-chrome", on);
    },
  };

  readArrange();
  if (history.scrollRestoration) history.scrollRestoration = "manual";
  const cfgP = fetch("site.config.json", { cache: "no-cache" }).then((r) => r.ok ? r.json() : null).catch(() => null)
    .then((c) => { gate(c && typeof c === "object" ? c : null); return c; });
  const focalP = fetch("data/focal.json", { cache: "no-cache" }).then((r) => r.ok ? r.json() : null).catch(() => null);
  Promise.all([
    cfgP,
    fetch("data/posts.json", { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error("posts.json " + r.status); return r.json(); }),
    focalP,
  ]).then(([, data, focal]) => {
    takeFaces(focal);
    ALBUMS = buildAlbums(data || {});
    renderHome();
    bind();
    const start = readLocation();
    history.replaceState({ screen: "library", album: "all", index: 0 }, "", location.pathname + location.search);
    if (start.screen === "collections" || start.screen === "search" || start.screen === "albums") go(start, "push");
    else if (start.screen === "album") go(start, "push");
    else if (start.screen === "photo") {
      if (start.album !== "all") go({ screen: "album", album: start.album, index: 0 }, "push");
      go({ screen: "photo", album: start.album, index: start.index }, "push");
    } else go({ screen: "library", album: "all", index: 0 }, "replace");
  }).catch((e) => {
    console.error(e);
    libGrid.textContent = "作品数据加载失败，请稍后刷新。";
  });
})();
