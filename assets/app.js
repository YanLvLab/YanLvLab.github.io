/* Photos — reads data/posts.json and site.config.json. Does not rewrite either file. */
(() => {
  "use strict";

  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const NEVER = new Set(["其他", "偏殿", "韩书允", "林知夏", "姜宥娜"]);

  const device = $("#device");
  const screenGrid = $("#screenGrid");
  const albumList = $("#albumList");
  const photoGrid = $("#photoGrid");
  const gridTitle = $("#gridTitle");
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
  let view = { screen: "albums", album: "all", index: 0 };
  let sheetOpen = false;
  let zoom = { x: 0, y: 0, s: 1 };
  let slideToken = 0;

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

  /* Membership is the published catalogue, not a new sort:
     in_feed works keep every image in their category album;
     image_models keeps a picture in that model album;
     所有照片 is the union. A null label on an out-of-feed picture stays out,
     the same way the previous halls and model galleries left it out.
     Secondary series tags are not extra albums — category is the hall. */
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
      key: name, title: name, photos: photosOf(groups.get(name)),
    }));
    const galleries = models.map((name) => {
      const photos = [];
      posts.forEach((p) => {
        const labs = p.image_models || [];
        for (let k = 0; k < p.images.length; k++) if (labs[k] === name) photos.push(photoOf(p, k));
      });
      photos.sort(newest);
      return { key: name, title: name, photos };
    }).filter((a) => a.photos.length);

    const seen = new Set();
    const all = [];
    const push = (ph) => { if (seen.has(ph.src)) return; seen.add(ph.src); all.push(ph); };
    themes.forEach((a) => a.photos.forEach(push));
    galleries.forEach((a) => a.photos.forEach(push));
    all.sort(newest);
    return [{ key: "all", title: "所有照片", photos: all }, ...themes, ...galleries];
  }

  const albumByKey = (key) => ALBUMS.find((a) => a.key === key) || null;
  const currentAlbum = () => albumByKey(view.album) || ALBUMS[0];
  const currentPhoto = () => {
    const a = currentAlbum();
    return a && a.photos[view.index] ? a.photos[view.index] : null;
  };

  function renderAlbums() {
    albumList.innerHTML = ALBUMS.map((a, i) => {
      const eager = i < 3 ? ' loading="eager"' : ' loading="lazy"';
      const cover = `<span class="cover"><img src="${esc(a.photos[0].thumb)}" alt="" decoding="async"${eager}></span>`;
      return `<button type="button" class="album" data-album="${esc(a.key)}">${cover}<span class="meta"><span class="name">${esc(a.title)}</span><span class="count">${a.photos.length.toLocaleString("zh-CN")}</span></span></button>`;
    }).join("");
  }

  function ensureGrid(key) {
    const album = albumByKey(key);
    if (!album) return;
    gridTitle.textContent = album.title;
    if (renderedKey === key) return;
    renderedKey = key;
    photoGrid.innerHTML = album.photos.map((p, i) => (
      `<button type="button" class="tile" data-i="${i}"><img src="${esc(p.thumb)}" alt="" loading="lazy" decoding="async"></button>`
    )).join("");
    screenGrid.scrollTop = 0;
  }

  function place(animate) {
    photo.style.transition = animate && !reduced ? "transform .28s cubic-bezier(.32,.72,0,1)" : "none";
    photo.style.transform = `translate3d(${zoom.x}px, ${zoom.y}px, 0) scale(${zoom.s})`;
  }
  function resetZoom(animate) {
    zoom = { x: 0, y: 0, s: 1 };
    place(!!animate);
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
    if (sheetOpen) fillSheet();
    sheet.classList.toggle("open", sheetOpen);
    sheet.inert = !sheetOpen;
    sheet.setAttribute("aria-hidden", sheetOpen ? "false" : "true");
    infoBtn.setAttribute("aria-expanded", sheetOpen ? "true" : "false");
  }
  function syncInert() {
    $("#screenAlbums").inert = view.screen !== "albums";
    screenGrid.inert = view.screen === "photo";
  }
  function back() {
    if (history.state && history.state.screen && history.state.screen !== "albums") history.back();
    else if (view.screen === "photo") go({ screen: "grid", album: view.album, index: view.index }, "push");
    else if (view.screen === "grid") go({ screen: "albums", album: "all", index: 0 }, "push");
  }

  function urlFor(v) {
    const base = location.pathname + location.search;
    if (!v || v.screen === "albums") return base;
    const q = new URLSearchParams();
    q.set("a", v.album);
    if (v.screen === "photo") {
      const album = albumByKey(v.album);
      const ph = album && album.photos[v.index];
      if (ph) { q.set("p", ph.postId); q.set("k", String(ph.k)); }
    }
    return base + "#" + q.toString();
  }
  function payload() {
    return { screen: view.screen, album: view.album, index: view.index };
  }
  function paintChrome() {
    const album = currentAlbum();
    document.title = view.screen === "albums" || !album ? "相簿" : album.title;
    if (themeMeta) themeMeta.setAttribute("content", view.screen === "photo" ? "#000000" : "#f2f2f7");
    if (album) photoBackLabel.textContent = album.title;
  }

  let gridTimer = 0;
  let viewTimer = 0;
  function syncChrome(next, anim, prev) {
    const gridOn = next.screen === "grid" || next.screen === "photo";
    const photoOn = next.screen === "photo";
    if (gridOn) {
      screenGrid.hidden = false;
      if (anim && prev === "albums" && !reduced) {
        void screenGrid.offsetWidth;
        requestAnimationFrame(() => device.classList.add("in-grid"));
      } else device.classList.add("in-grid");
    } else {
      device.classList.remove("in-grid");
      clearTimeout(gridTimer);
      const hide = () => { if (view.screen === "albums") screenGrid.hidden = true; };
      if (anim && !reduced) gridTimer = setTimeout(hide, 400);
      else hide();
    }
    if (photoOn) {
      viewer.hidden = false;
      viewer.style.transition = "";
      viewer.style.transform = "";
      if (anim && prev !== "photo" && !reduced) {
        void viewer.offsetWidth;
        requestAnimationFrame(() => viewer.classList.add("is-open"));
      } else viewer.classList.add("is-open");
      if (prev !== "photo") photoBack.focus({ preventScroll: true });
    } else if (prev === "photo") {
      setSheet(false);
      resetZoom(false);
      viewer.classList.remove("is-open");
      viewer.style.transition = "";
      viewer.style.transform = "";
      clearTimeout(viewTimer);
      const hide = () => { if (view.screen !== "photo") viewer.hidden = true; };
      if (anim && !reduced) viewTimer = setTimeout(hide, 380);
      else hide();
    }
  }

  function go(next, mode) {
    const album = next.album && albumByKey(next.album) ? next.album : "all";
    const photos = (albumByKey(album) || { photos: [] }).photos;
    let index = next.index || 0;
    if (index < 0 || index >= photos.length) index = 0;
    const coming = { screen: next.screen, album, index };
    if (coming.screen !== "albums") ensureGrid(album);
    const prevScreen = view.screen;
    view = coming;
    if (coming.screen === "photo") {
      const ph = photos[index];
      resetZoom(false);
      mountImage(ph);
      preload(index);
      if (sheetOpen) fillSheet();
    } else if (prevScreen === "photo") setSheet(false);
    syncChrome(coming, mode !== "replace", prevScreen);
    syncInert();
    paintChrome();
    const data = payload();
    const url = urlFor(view);
    if (mode === "push") history.pushState(data, "", url);
    else if (mode === "replace") history.replaceState(data, "", url);
  }

  function readLocation() {
    const raw = location.hash.replace(/^#/, "");
    if (!raw) return { screen: "albums" };
    const q = new URLSearchParams(raw);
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
      return i >= 0 ? { screen: "photo", album: "all", index: i } : { screen: "albums" };
    }
    if (wanted && albumByKey(wanted)) {
      if (pid) {
        const i = find(wanted);
        if (i >= 0) return { screen: "photo", album: wanted, index: i };
      }
      return { screen: "grid", album: wanted };
    }
    return { screen: "albums" };
  }

  function step(dir) {
    if (view.screen !== "photo" || zoom.s > 1.01) return;
    const photos = currentAlbum().photos;
    const n = view.index + dir;
    if (n < 0 || n >= photos.length) { zoom.x = 0; zoom.y = 0; zoom.s = 1; place(true); return; }
    const token = ++slideToken;
    const w = stage.clientWidth || device.clientWidth || 320;
    zoom = { x: -dir * w, y: 0, s: 1 };
    place(true);
    const finish = () => {
      if (token !== slideToken) return;
      slideToken++;
      view.index = n;
      mountImage(photos[n]);
      preload(n);
      if (sheetOpen) fillSheet();
      zoom = { x: dir * w, y: 0, s: 1 };
      place(false);
      requestAnimationFrame(() => { zoom.x = 0; place(true); });
      history.replaceState(payload(), "", urlFor(view));
    };
    const onEnd = (e) => { if (e.target === photo) finish(); };
    photo.addEventListener("transitionend", onEnd);
    setTimeout(() => { photo.removeEventListener("transitionend", onEnd); finish(); }, reduced ? 0 : 300);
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
      if (e.button != null && e.button !== 0) return;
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

  function bind() {
    albumList.addEventListener("click", (e) => {
      const b = e.target.closest(".album");
      if (!b) return;
      go({ screen: "grid", album: b.dataset.album, index: 0 }, "push");
    });
    photoGrid.addEventListener("click", (e) => {
      const b = e.target.closest(".tile");
      if (!b || view.screen === "photo") return;
      go({ screen: "photo", album: view.album, index: +b.dataset.i }, "push");
    });
    $("#gridBack").addEventListener("click", () => back());
    photoBack.addEventListener("click", () => back());
    infoBtn.addEventListener("click", (e) => { e.stopPropagation(); setSheet(!sheetOpen); });
    $("#grab").addEventListener("click", () => setSheet(false));
    addEventListener("keydown", (e) => {
      const gate = $("#gate");
      if (gate && !gate.hidden) return;
      if (view.screen === "photo") {
        if (e.key === "Escape") { if (sheetOpen) setSheet(false); else back(); }
        else if (e.key === "ArrowRight") { e.preventDefault(); step(1); }
        else if (e.key === "ArrowLeft") { e.preventDefault(); step(-1); }
      } else if (view.screen === "grid" && e.key === "Escape") back();
    });
    addEventListener("popstate", () => {
      const s = history.state || { screen: "albums", album: "all", index: 0 };
      go({ screen: s.screen || "albums", album: s.album || "all", index: s.index || 0 }, "quiet");
    });
    const focusables = (root) => [...root.querySelectorAll("a[href], button")].filter((n) => !n.disabled && !n.closest("[inert]") && n.getClientRects().length);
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
    renderAlbums();
    bind();
    const start = readLocation();
    history.replaceState({ screen: "albums", album: "all", index: 0 }, "", location.pathname + location.search);
    if (start.screen === "grid") go(start, "push");
    else if (start.screen === "photo") {
      go({ screen: "grid", album: start.album, index: 0 }, "push");
      go({ screen: "photo", album: start.album, index: start.index }, "push");
    } else go({ screen: "albums", album: "all", index: 0 }, "replace");
  }).catch((e) => {
    console.error(e);
    albumList.textContent = "作品数据加载失败，请稍后刷新。";
  });
})();
