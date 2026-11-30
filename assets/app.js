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
  const searchPane = $("#searchPane");
  const libGrid = $("#libGrid");
  const libCount = $("#libCount");
  const modelRow = $("#modelRow");
  const albumRow = $("#albumRow");
  const albumGrid = $("#albumGrid");
  const albumTitle = $("#albumTitle");
  const searchAlbums = $("#searchAlbums");
  const searchGrid = $("#searchGrid");
  const query = $("#q");
  const viewer = $("#viewer");
  const stage = $("#stage");
  const photo = $("#photo");
  const photoBack = $("#photoBack");
  const photoBackLabel = $("#photoBackLabel");
  const infoBtn = $("#infoBtn");
  const sheet = $("#sheet");
  const sheetBody = $("#sheetBody");
  const themeMeta = document.querySelector('meta[name="theme-color"]');

  let ALBUMS = [];
  let renderedKey = "";
  let view = { screen: "library", album: "all", index: 0 };
  let sheetOpen = false;
  let zoom = { x: 0, y: 0, s: 1 };
  let slideToken = 0;
  let flying = false;
  let chromeTimer = 0;
  let openFrom = null;

  const categoryOf = (p) => {
    if (p.category && !NEVER.has(p.category)) return p.category;
    const ser = (p.series || []).find((s) => s && !NEVER.has(s));
    return ser || "城市日常";
  };
  const newest = (a, b) => String(b.postId).localeCompare(String(a.postId), "en", { numeric: true }) || a.k - b.k;
  const photoOf = (p, k) => {
    const m = (p.media && p.media[k]) || {};
    return {
      postId: String(p.id),
      k,
      src: p.images[k],
      thumb: (p.thumbs && p.thumbs[k]) || p.images[k],
      w: +m.w || 0,
      h: +m.h || 0,
      prompt: typeof p.prompt === "string" ? p.prompt : "",
    };
  };
  const photosOf = (posts) => {
    const out = [];
    posts.forEach((p) => { for (let k = 0; k < p.images.length; k++) out.push(photoOf(p, k)); });
    out.sort(newest);
    return out;
  };

  /* Same visible set as the previous halls and model galleries.
     in_feed pictures stay in their category. image_models pictures stay in that model album.
     所有照片 is the union. Secondary series tags are not extra albums. */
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
    themes.forEach((a) => a.photos.forEach(push));
    galleries.forEach((a) => a.photos.forEach(push));
    all.sort(newest);
    return [{ key: "all", title: "资料库", kind: "all", photos: all }, ...themes, ...galleries];
  }

  const albumByKey = (key) => ALBUMS.find((a) => a.key === key) || null;
  const currentAlbum = () => albumByKey(view.album) || ALBUMS[0];
  const currentPhoto = () => {
    const a = currentAlbum();
    return a && a.photos[view.index] ? a.photos[view.index] : null;
  };
  const themes = () => ALBUMS.filter((a) => a.kind === "theme");
  const models = () => ALBUMS.filter((a) => a.kind === "model");

  function card(a, kind) {
    const eager = kind === "model" ? ' loading="eager"' : ' loading="lazy"';
    return `<button type="button" class="card ${kind}" data-album="${esc(a.key)}"><img src="${esc(a.photos[0].thumb)}" alt="" decoding="async"${eager}><b>${esc(a.title)}</b><i>${a.photos.length.toLocaleString("zh-CN")}</i></button>`;
  }
  function tiles(photos, host) {
    host.innerHTML = photos.map((p, i) => (
      `<button type="button" class="tile" data-i="${i}"><img src="${esc(p.thumb)}" alt="" loading="lazy" decoding="async"></button>`
    )).join("");
  }
  function renderHome() {
    const all = albumByKey("all");
    libCount.textContent = all ? String(all.photos.length.toLocaleString("zh-CN")) : "";
    tiles(all ? all.photos : [], libGrid);
    modelRow.innerHTML = models().map((a) => card(a, "model")).join("");
    albumRow.innerHTML = themes().map((a) => card(a, "album")).join("");
    const hero = all && all.photos[0];
    if (hero) $("#worldPhoto").style.backgroundImage = `url("${hero.thumb}")`;
  }
  function ensureAlbum(key) {
    const album = albumByKey(key);
    if (!album) return;
    albumTitle.textContent = album.title;
    if (renderedKey === key) return;
    renderedKey = key;
    tiles(album.photos, albumGrid);
    albumPane.scrollTop = 0;
  }

  function place(animate) {
    if (flying) return;
    photo.style.transition = animate && !reduced ? "transform .28s cubic-bezier(.32,.72,0,1)" : "none";
    photo.style.transform = zoom.s === 1 && zoom.x === 0 && zoom.y === 0 && !animate
      ? ""
      : `translate3d(${zoom.x}px, ${zoom.y}px, 0) scale(${zoom.s})`;
    if (zoom.s === 1 && zoom.x === 0 && zoom.y === 0 && animate) {
      photo.style.transition = "transform .28s cubic-bezier(.32,.72,0,1)";
      photo.style.transform = "translate3d(0,0,0) scale(1)";
    }
  }
  function resetZoom(animate) {
    zoom = { x: 0, y: 0, s: 1 };
    if (!flying) {
      photo.style.transition = animate && !reduced ? "transform .28s cubic-bezier(.32,.72,0,1)" : "none";
      photo.style.transform = "";
    }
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
      photo.src = ph.src;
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
    if (sheetOpen) { fillSheet(); pokeChrome(true); }
    sheet.classList.toggle("open", sheetOpen);
    sheet.inert = !sheetOpen;
    sheet.setAttribute("aria-hidden", sheetOpen ? "false" : "true");
    infoBtn.setAttribute("aria-expanded", sheetOpen ? "true" : "false");
  }
  function pokeChrome(hold) {
    viewer.classList.add("show-chrome");
    clearTimeout(chromeTimer);
    if (hold || sheetOpen || reduced) return;
    chromeTimer = setTimeout(() => { if (!sheetOpen) viewer.classList.remove("show-chrome"); }, 2600);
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

  function roots() {
    return view.screen === "collections" || view.screen === "album" || (view.screen === "photo" && view.album !== "all" && view.album !== "search")
      ? "collections" : "library";
  }
  function paintTabs() {
    const tab = view.screen === "search" ? "" : roots();
    document.querySelectorAll(".tab").forEach((b) => b.classList.toggle("on", b.dataset.tab === tab));
    $("#searchBtn").classList.toggle("on", view.screen === "search");
    device.classList.toggle("on-photo", view.screen === "photo");
    const album = currentAlbum();
    document.title = view.screen === "album" && album ? album.title : view.screen === "collections" ? "精选集" : "资料库";
    if (themeMeta) themeMeta.setAttribute("content", view.screen === "photo" ? "#000000" : view.screen === "library" ? "#000000" : "#f5f5f7");
    if (album && view.screen === "photo") photoBackLabel.textContent = album.title === "资料库" ? "资料库" : album.title;
  }
  function syncInert() {
    library.inert = view.screen !== "library";
    collections.inert = view.screen !== "collections";
    albumPane.inert = view.screen !== "album";
    searchPane.inert = view.screen !== "search";
  }

  let albumTimer = 0;
  let viewTimer = 0;
  function syncChrome(next, anim, prev) {
    const showAlbum = next.screen === "album" || (next.screen === "photo" && next.album !== "all" && next.album !== "search");
    library.hidden = !(next.screen === "library" || (next.screen === "photo" && (next.album === "all" || !showAlbum)));
    collections.hidden = next.screen !== "collections";
    searchPane.hidden = next.screen !== "search";
    if (showAlbum) {
      albumPane.hidden = false;
      if (anim && prev !== "album" && prev !== "photo" && !reduced) {
        void albumPane.offsetWidth;
        requestAnimationFrame(() => app.classList.add("in-album"));
      } else app.classList.add("in-album");
    } else {
      app.classList.remove("in-album");
      clearTimeout(albumTimer);
      const hide = () => { if (view.screen !== "album" && !(view.screen === "photo" && view.album !== "all")) albumPane.hidden = true; };
      if (anim && !reduced) albumTimer = setTimeout(hide, 420);
      else hide();
    }
    const tabOn = next.screen !== "photo";
    $("#tabbar").hidden = !tabOn;
    if (next.screen === "photo") {
      viewer.hidden = false;
      viewer.style.transition = "";
      viewer.style.transform = "";
      if (anim && prev !== "photo" && !reduced) {
        void viewer.offsetWidth;
        requestAnimationFrame(() => viewer.classList.add("is-open"));
      } else viewer.classList.add("is-open");
      pokeChrome(false);
      if (prev !== "photo") photoBack.focus({ preventScroll: true });
    } else if (prev === "photo") {
      setSheet(false);
      resetZoom(false);
      viewer.classList.remove("is-open");
      viewer.classList.remove("show-chrome");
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
  function payload() { return { screen: view.screen, album: view.album, index: view.index }; }

  function go(next, mode) {
    const album = next.album && albumByKey(next.album) ? next.album : (view.album || "all");
    const photos = (albumByKey(album) || { photos: [] }).photos;
    let index = next.index || 0;
    if (index < 0 || index >= photos.length) index = 0;
    const coming = { screen: next.screen, album: next.screen === "library" || next.screen === "collections" ? "all" : album, index };
    if (coming.screen === "album" || (coming.screen === "photo" && coming.album !== "all" && coming.album !== "search")) ensureAlbum(coming.album);
    const prevScreen = view.screen;
    const from = openFrom;
    openFrom = null;
    view = coming;
    if (coming.screen === "photo") {
      resetZoom(false);
      mountImage(photos[index] || (albumByKey(coming.album) || {}).photos?.[index]);
      preload(index);
      if (sheetOpen) fillSheet();
    } else if (prevScreen === "photo") setSheet(false);
    syncChrome(coming, mode !== "replace", prevScreen);
    syncInert();
    paintTabs();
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
        else if (!viewer.classList.contains("show-chrome")) { pokeChrome(false); lastTap = 0; }
        else if (now - lastTap < 280) {
          if (zoom.s > 1) resetZoom(true);
          else { zoom.s = 2.2; zoom.x = 0; zoom.y = 0; place(true); }
          lastTap = 0;
        } else { lastTap = now; pokeChrome(false); }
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
      go({ screen: "album", album: b.dataset.album, index: 0 }, "push");
    };
    modelRow.addEventListener("click", openAlbum);
    albumRow.addEventListener("click", openAlbum);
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
    $("#albumBack").addEventListener("click", () => back());
    photoBack.addEventListener("click", () => back());
    infoBtn.addEventListener("click", (e) => { e.stopPropagation(); setSheet(!sheetOpen); pokeChrome(true); });
    $("#grab").addEventListener("click", () => setSheet(false));
    addEventListener("keydown", (e) => {
      const gate = $("#gate");
      if (gate && !gate.hidden) return;
      if (view.screen === "photo") {
        if (e.key === "Escape") { if (sheetOpen) setSheet(false); else back(); }
        else if (e.key === "ArrowRight") { e.preventDefault(); step(1); }
        else if (e.key === "ArrowLeft") { e.preventDefault(); step(-1); }
      } else if ((view.screen === "album" || view.screen === "search" || view.screen === "collections") && e.key === "Escape") back();
    });
    addEventListener("popstate", () => {
      const s = history.state || { screen: "library", album: "all", index: 0 };
      go({ screen: s.screen || "library", album: s.album || "all", index: s.index || 0 }, "quiet");
    });
    const focusables = (root) => [...root.querySelectorAll("a[href], button, input")].filter((n) => !n.disabled && !n.closest("[inert]") && n.getClientRects().length);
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
    adult_notice_confirm: "我已知晓，进入",
    adult_notice_leave: "离开",
  };
  function gate(cfg) {
    if (cfg && cfg.adult_notice === false) { device.inert = false; return; }
    cfg = Object.assign({}, GATE_DEFAULT, cfg || {});
    $("#gateText").textContent = cfg.adult_notice_text || "";
    $("#gateYes").textContent = cfg.adult_notice_confirm || "进入";
    $("#gateNo").textContent = cfg.adult_notice_leave || "离开";
    const g = $("#gate");
    g.hidden = false;
    device.inert = true;
    setTimeout(() => $("#gateYes").focus(), 50);
    $("#gateYes").onclick = () => { g.hidden = true; device.inert = false; };
  }

  if (history.scrollRestoration) history.scrollRestoration = "manual";
  const cfgP = fetch("site.config.json", { cache: "no-cache" }).then((r) => r.ok ? r.json() : null).catch(() => null)
    .then((c) => { gate(c && typeof c === "object" ? c : null); return c; });
  Promise.all([
    cfgP,
    fetch("data/posts.json", { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error("posts.json " + r.status); return r.json(); }),
  ]).then(([, data]) => {
    ALBUMS = buildAlbums(data || {});
    renderHome();
    bind();
    const start = readLocation();
    history.replaceState({ screen: "library", album: "all", index: 0 }, "", location.pathname + location.search);
    if (start.screen === "collections" || start.screen === "search") go(start, "push");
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
