/* =========================================================
   ほしいもの — wishlist app
   データは GitHub の data.json に置き、読み取りは公開、
   書き込みは本人のトークン（この端末の localStorage）で行う。
   ========================================================= */
(() => {
  "use strict";

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  const LS = {
    size: "wishlist.size",
    theme: "wishlist.theme",
    gh: "wishlist.github",
    draft: "wishlist.draft",
  };

  const REMOTE = window.WISHLIST_REMOTE || null; // { owner, repo, branch }

  const DEFAULT_DATA = {
    version: 1,
    updatedAt: null,
    site: {
      title: "ほしいもの",
      intro: "気になっているものを、少しずつ。",
      contact: "",
      giftNote: "",
      giftText: "贈ってくださる場合は、ミキまでひとことご連絡ください。住所をお伝えします。",
    },
    categories: [
      { id: "gadget", name: "ガジェット", mark: "◍" },
      { id: "photo", name: "写真・カメラ", mark: "◐" },
      { id: "book", name: "本・画集", mark: "▤" },
      { id: "life", name: "暮らし", mark: "◒" },
      { id: "other", name: "その他", mark: "○" },
    ],
    items: [],
  };

  let state = structuredClone(DEFAULT_DATA);
  let activeCat = "all";
  let editingId = null;
  let ghSha = null;
  let dirtyLocal = false;

  /* ---------------- storage ---------------- */

  function ghConfig() {
    try { return JSON.parse(localStorage.getItem(LS.gh) || "{}"); } catch { return {}; }
  }
  function ghReady() {
    const c = ghConfig();
    return Boolean(c.owner && c.repo && c.token);
  }
  function repoCoords() {
    const c = ghConfig();
    return {
      owner: c.owner || REMOTE?.owner,
      repo: c.repo || REMOTE?.repo,
      branch: c.branch || REMOTE?.branch || "main",
      token: c.token || "",
    };
  }

  async function loadData() {
    // 1) 同じ場所の data.json
    const local = await tryJson("data.json");
    if (local) return local;
    // 2) GitHub raw（外部ホスティング時）
    const { owner, repo, branch } = repoCoords();
    if (owner && repo) {
      const raw = await tryJson(
        `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/data.json?t=${Date.now()}`
      );
      if (raw) return raw;
    }
    return null;
  }

  async function tryJson(url) {
    try {
      const r = await fetch(url, { cache: "no-store" });
      if (!r.ok) return null;
      const j = await r.json();
      return j && typeof j === "object" ? j : null;
    } catch { return null; }
  }

  function normalize(d) {
    const base = structuredClone(DEFAULT_DATA);
    const out = {
      ...base,
      ...d,
      site: { ...base.site, ...(d?.site || {}) },
      categories: Array.isArray(d?.categories) && d.categories.length ? d.categories : base.categories,
      items: Array.isArray(d?.items) ? d.items : [],
    };
    return out;
  }

  function saveLocalDraft() {
    try {
      localStorage.setItem(LS.draft, JSON.stringify(state));
      dirtyLocal = true;
    } catch (e) { console.warn(e); }
  }

  /* ---------------- GitHub write ---------------- */

  async function ghGetSha(c) {
    const res = await fetch(
      `https://api.github.com/repos/${c.owner}/${c.repo}/contents/data.json?ref=${c.branch}`,
      { headers: { Authorization: `Bearer ${c.token}`, Accept: "application/vnd.github+json" } }
    );
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`GitHub ${res.status}`);
    const j = await res.json();
    return j.sha;
  }

  async function persist() {
    state.updatedAt = new Date().toISOString();
    saveLocalDraft();
    const c = { ...repoCoords(), ...ghConfig() };
    if (!ghReady()) {
      setModeNote("この端末に保存（GitHub未設定）");
      return { ok: true, mode: "local" };
    }

    const body = JSON.stringify(state, null, 2);
    const content = b64EncodeUnicode(body);
    const put = async (sha) => fetch(
      `https://api.github.com/repos/${c.owner}/${c.repo}/contents/data.json`,
      {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${c.token}`,
          Accept: "application/vnd.github+json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          message: `wishlist: update ${new Date().toISOString()}`,
          content,
          branch: c.branch,
          ...(sha ? { sha } : {}),
        }),
      }
    );

    try {
      if (!ghSha) ghSha = await ghGetSha(c);
      let res = await put(ghSha);
      if (res.status === 409) { // 競合したら取り直して一度だけ再試行
        ghSha = await ghGetSha(c);
        res = await put(ghSha);
      }
      if (!res.ok) throw new Error(`GitHub ${res.status}`);
      const j = await res.json();
      ghSha = j?.content?.sha || ghSha;
      dirtyLocal = false;
      setModeNote("GitHubに保存");
      return { ok: true, mode: "github" };
    } catch (e) {
      console.error(e);
      setModeNote("GitHub保存に失敗（この端末に保存）");
      return { ok: false, mode: "local", error: e.message };
    }
  }

  function b64EncodeUnicode(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = "";
    bytes.forEach((b) => { bin += String.fromCharCode(b); });
    return btoa(bin);
  }

  /* ---------------- rendering ---------------- */

  function render() {
    $("#siteTitle").textContent = state.site.title || "ほしいもの";
    $("#siteIntro").textContent = state.site.intro || "";
    document.title = `${state.site.title || "ほしいもの"}`;

    renderCats();
    renderList();
    renderUpdated();
    fillCategorySelect();
    renderCatList();
    if (ghReady()) setModeNote("GitHubに保存");
    else $("#modeNote").hidden = true;
  }

  function counts() {
    const m = {};
    state.items.forEach((it) => { m[it.category] = (m[it.category] || 0) + 1; });
    return m;
  }

  function renderCats() {
    const n = counts();
    const cats = $("#cats");
    cats.innerHTML = "";
    const all = document.createElement("button");
    all.className = "cat";
    all.setAttribute("role", "tab");
    all.dataset.cat = "all";
    all.setAttribute("aria-selected", String(activeCat === "all"));
    all.innerHTML = `<span class="cat__mark">✦</span><span>すべて</span><span class="cat__n">${state.items.length}</span>`;
    cats.appendChild(all);

    state.categories.forEach((c) => {
      const b = document.createElement("button");
      b.className = "cat";
      b.setAttribute("role", "tab");
      b.dataset.cat = c.id;
      b.setAttribute("aria-selected", String(activeCat === c.id));
      b.innerHTML = `<span class="cat__mark">${esc(c.mark || "◍")}</span><span>${esc(c.name)}</span><span class="cat__n">${n[c.id] || 0}</span>`;
      cats.appendChild(b);
    });

    cats.onclick = (e) => {
      const b = e.target.closest(".cat");
      if (!b) return;
      activeCat = b.dataset.cat;
      $$(".cat", cats).forEach((x) => x.setAttribute("aria-selected", String(x === b)));
      renderList();
      window.scrollTo({ top: 0, behavior: "smooth" });
    };
  }

  function itemsForView() {
    let list = state.items.slice();
    if (activeCat !== "all") list = list.filter((i) => i.category === activeCat);
    list.sort((a, b) => {
      const p = (b.priority || 0) - (a.priority || 0);
      if (p !== 0) return p;
      return String(b.createdAt || "").localeCompare(String(a.createdAt || ""));
    });
    return list;
  }

  function renderList() {
    const list = $("#list");
    const items = itemsForView();
    list.innerHTML = "";
    $("#count").textContent =
      activeCat === "all"
        ? `${state.items.length} 件`
        : `${catName(activeCat)} ・ ${items.length} 件`;

    const empty = $("#empty");
    empty.hidden = items.length > 0;
    empty.querySelector(".empty__text").textContent =
      state.items.length === 0
        ? "商品ページのURLを貼るだけで、サムネイルが並びます。"
        : "このカテゴリーにはまだ何もありません。";

    items.forEach((it) => list.appendChild(card(it)));
  }

  function safeUrl(u) {
    const s = String(u || "").trim();
    return /^https?:\/\//i.test(s) ? s : "#";
  }

  function card(it) {
    const el = document.createElement("article");
    el.className = "card";
    el.dataset.id = it.id;

    const media = document.createElement("a");
    media.className = "card__media";
    media.href = safeUrl(it.url);
    media.target = "_blank";
    media.rel = "noopener noreferrer";
    if (it.image && /^https?:\/\//i.test(it.image)) {
      const img = document.createElement("img");
      img.src = it.image;
      img.alt = it.title || "";
      img.loading = "lazy";
      img.decoding = "async";
      img.referrerPolicy = "no-referrer";
      img.addEventListener("error", () => {
        media.replaceChildren(ph(it));
        img.remove();
      }, { once: true });
      media.appendChild(img);
    } else {
      media.appendChild(ph(it));
    }

    if (it.priority) {
      const rank = document.createElement("span");
      rank.className = "card__rank";
      rank.innerHTML = [1, 2, 3].map((n) => `<span class="${n <= it.priority ? "on" : ""}">●</span>`).join("");
      media.appendChild(rank);
    }

    const body = document.createElement("div");
    body.className = "card__body";
    body.innerHTML = `
      <p class="card__shop">${esc(shopOf(it))}</p>
      <h3 class="card__title"><a href="${esc(safeUrl(it.url))}" target="_blank" rel="noopener noreferrer">${esc(it.title || "無題")}</a></h3>
      ${it.note ? `<p class="card__note">${esc(it.note)}</p>` : ""}
      <div class="card__foot">
        ${it.price ? `<span class="card__price">${esc(it.price)}<small>円</small></span>` : `<span></span>`}
        <span class="card__acts">
          <button class="mini" data-act="edit" title="編集" aria-label="編集">
            <svg viewBox="0 0 24 24"><path d="M4 20h4l10-10-4-4L4 16v4Z"/><path d="m14 6 4 4"/></svg>
          </button>
          <button class="mini mini--danger" data-act="del" title="削除" aria-label="削除">
            <svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13"/></svg>
          </button>
        </span>
      </div>`;

    el.append(media, body);
    el.addEventListener("click", (e) => {
      const b = e.target.closest("[data-act]");
      if (!b) return;
      e.preventDefault();
      if (b.dataset.act === "edit") openEditor(it.id);
      if (b.dataset.act === "del") removeItem(it.id);
    });
    return el;
  }

  function ph(it) {
    const d = document.createElement("div");
    d.className = "card__media--ph";
    d.textContent = (it.title || "◍").slice(0, 1);
    return d;
  }

  function shopOf(it) {
    if (it.shop) return it.shop;
    const u = (it.url || "").toLowerCase();
    if (u.includes("amazon")) return "Amazon";
    if (u.includes("yodobashi")) return "ヨドバシ";
    if (u.includes("rakuten")) return "楽天";
    if (u.includes("yahoo")) return "Yahoo!";
    if (u.includes("apple.com")) return "Apple";
    try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return "shop"; }
  }

  function catName(id) {
    const c = state.categories.find((x) => x.id === id);
    return c ? c.name : "その他";
  }

  function renderUpdated() {
    const el = $("#updated");
    if (!state.updatedAt) { el.textContent = ""; return; }
    const d = new Date(state.updatedAt);
    const f = new Intl.DateTimeFormat("ja-JP", { year: "numeric", month: "long", day: "numeric" });
    el.textContent = `最終更新 ${f.format(d)}`;
  }

  function setModeNote(text) {
    const el = $("#modeNote");
    el.textContent = text;
    el.hidden = false;
  }

  /* ---------------- size / theme ---------------- */

  function applySize(v) {
    const list = $("#list");
    list.dataset.size = v;
    $$(".sizer__btn").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.size === v)));
    localStorage.setItem(LS.size, v);
  }

  function applyTheme(v) {
    const root = document.documentElement;
    if (v === "auto") root.removeAttribute("data-theme");
    else root.setAttribute("data-theme", v);
    localStorage.setItem(LS.theme, v);
  }

  /* ---------------- editor ---------------- */

  const dlg = $("#editor");
  const form = $("#editorForm");
  let current = { priority: 2, category: null };

  function fillCategorySelect() {
    const sel = $("#fCategory");
    const prev = sel.value;
    sel.innerHTML = state.categories
      .map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`)
      .join("");
    if (prev && state.categories.some((c) => c.id === prev)) sel.value = prev;
  }

  function openEditor(id) {
    editingId = id || null;
    const it = id ? state.items.find((x) => x.id === id) : null;
    $("#editorTitle").textContent = it ? "編集する" : "追加する";
    $("#deleteBtn").hidden = !it;

    $("#fUrl").value = it?.url || "";
    $("#fTitle").value = it?.title || "";
    $("#fPrice").value = (it?.price || "").replace(/[^\d,]/g, "");
    $("#fNote").value = it?.note || "";
    $("#fImage").value = it?.image || "";
    fillCategorySelect();
    $("#fCategory").value = it?.category || state.categories[0]?.id || "";
    current.priority = it?.priority ?? 2;
    paintStars();

    const pv = $("#preview");
    if (it?.image) {
      $("#previewImg").src = it.image;
      $("#previewShop").textContent = shopOf(it);
      $("#previewTitle").textContent = it.title || "";
      pv.hidden = false;
    } else {
      pv.hidden = true;
    }
    $("#fetchHint").textContent = "Amazon・ヨドバシ・その他のショップに対応。うまく取れないときは手で入れてください。";

    dlg.showModal();
    setTimeout(() => (it ? $("#fTitle") : $("#fUrl")).focus(), 60);
  }

  function paintStars() {
    const labels = { 1: "ちょっと気になる", 2: "ふつう", 3: "とてもほしい" };
    $$("#starRow .star").forEach((s) => {
      s.classList.toggle("on", Number(s.dataset.v) <= current.priority);
    });
    $("#starLabel").textContent = labels[current.priority] || "";
  }

  function readForm() {
    return {
      url: $("#fUrl").value.trim(),
      title: $("#fTitle").value.trim(),
      price: $("#fPrice").value.trim(),
      note: $("#fNote").value.trim(),
      image: $("#fImage").value.trim(),
      category: $("#fCategory").value || state.categories[0]?.id,
      priority: current.priority,
    };
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (e.submitter?.value !== "save") { dlg.close(); return; }
    const v = readForm();
    if (!v.title) { $("#fTitle").focus(); return; }

    if (editingId) {
      const it = state.items.find((x) => x.id === editingId);
      Object.assign(it, v);
    } else {
      state.items.unshift({
        id: uid(),
        ...v,
        shop: shopOf({ url: v.url }),
        createdAt: new Date().toISOString(),
      });
    }
    dlg.close();
    render();
    const r = await persist();
    toast(r.ok ? (r.mode === "github" ? "保存しました" : "この端末に保存しました") : "保存に失敗しました（端末に保存）");
  });

  $("#deleteBtn").addEventListener("click", () => {
    if (!editingId) return;
    const id = editingId;
    dlg.close();
    removeItem(id);
  });

  async function removeItem(id) {
    const it = state.items.find((x) => x.id === id);
    if (!it) return;
    if (!confirm(`「${it.title}」を消しますか？`)) return;
    state.items = state.items.filter((x) => x.id !== id);
    render();
    const r = await persist();
    toast(r.ok ? "削除しました" : "削除しました（端末のみ）");
  }

  /* ---------------- metadata fetch ---------------- */

  const aborters = new WeakMap();

  async function fetchMeta(url) {
    const out = { title: "", image: "", shop: "", price: "" };
    if (!url) return out;
    let u;
    try { u = new URL(url); } catch { return out; }
    const host = u.hostname.replace(/^www\./, "");
    out.shop = shopOf({ url });

    // Amazon: ASIN から画像を確定できる
    const asin = (url.match(/\/(?:dp|gp\/product|gp\/aw\/d)\/([A-Z0-9]{10})/) || [])[1];
    if (asin) {
      out.image = `https://m.media-amazon.com/images/P/${asin}.01._SCLZZZZZZZ_.jpg`;
    }

    // 1) microlink（多くのショップで動く）
    try {
      const ac = new AbortController();
      const to = setTimeout(() => ac.abort(), 12000);
      const r = await fetch(
        `https://api.microlink.io/?url=${encodeURIComponent(url)}&meta=true`,
        { signal: ac.signal }
      );
      clearTimeout(to);
      if (r.ok) {
        const j = await r.json();
        const d = j?.data || {};
        const t = (d.title || "").trim();
        const bad = /page not found|product gallery|amazon\.co\.jp|access denied|robot/i.test(t);
        if (t && !bad) out.title = cleanupTitle(t);
        if (d.image?.url && !/logo|sprite|icon/i.test(d.image.url)) out.image = d.image.url;
        if (d.description) out.price = extractPrice(d.description) || out.price;
        if (d.publisher) out.shop = d.publisher.name || out.shop;
      }
    } catch { /* 次へ */ }

    // 2) r.jina.ai（Amazon などボット遮断サイト用）
    if (!out.title || /^amazon/i.test(out.title)) {
      try {
        const ac = new AbortController();
        const to = setTimeout(() => ac.abort(), 15000);
        const r = await fetch(`https://r.jina.ai/${url}`, { signal: ac.signal });
        clearTimeout(to);
        if (r.ok) {
          const txt = await r.text();
          const m = txt.match(/^Title:\s*(.+)$/m);
          if (m) out.title = cleanupTitle(m[1]);
          const imgs = [...txt.matchAll(/https:\/\/m\.media-amazon\.com\/images\/I\/[A-Za-z0-9+_.-]+\.jpg/g)].map((x) => x[0]);
          if (!out.image && imgs.length) out.image = imgs[0];
          const pm = txt.match(/[¥￥]\s?[\d,]{3,}/);
          if (pm && !out.price) out.price = pm[0].replace(/[¥￥\s]/g, "");
        }
      } catch { /* 諦める */ }
    }

    out.title = (out.title || "").replace(/\s*[-|｜]\s*(Amazon\.co\.jp|ヨドバシ\.com|楽天市場).*$/i, "").trim();
    return out;
  }

  function cleanupTitle(t) {
    return t
      .replace(/^Amazon\.co\.jp\s*[:：]\s*/i, "")
      .replace(/\s*[:：]\s*Amazon\.co\.jp.*$/i, "")
      .replace(/\s*[-|｜]\s*ヨドバシ\.com.*$/i, "")
      .replace(/\s*[-|｜]\s*楽天市場.*$/i, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 120);
  }

  function extractPrice(s) {
    const m = (s || "").match(/[¥￥]\s?([\d,]{3,})/);
    return m ? m[1] : "";
  }

  $("#fetchBtn").addEventListener("click", async () => {
    const url = $("#fUrl").value.trim();
    if (!url) { $("#fUrl").focus(); return; }
    const btn = $("#fetchBtn");
    btn.disabled = true;
    btn.textContent = "読み取り中…";
    $("#fetchHint").textContent = "ページを見ています…";
    try {
      const m = await fetchMeta(url);
      if (m.title) { $("#fTitle").value = m.title; autoFilled.title = true; }
      if (m.image) { $("#fImage").value = m.image; autoFilled.image = true; }
      if (m.price) { $("#fPrice").value = m.price; autoFilled.price = true; }
      if (m.image) {
        $("#previewImg").src = m.image;
        $("#previewShop").textContent = m.shop || shopOf({ url });
        $("#previewTitle").textContent = $("#fTitle").value || "";
        $("#preview").hidden = false;
      }
      $("#fetchHint").textContent = m.title
        ? "読み取りました。違っていたら手で直してください。"
        : "自動で読めませんでした。名前と画像を手で入れてください（Amazonは画像だけ自動です）。";
    } finally {
      btn.disabled = false;
      btn.textContent = "読み取る";
    }
  });

  const autoFilled = { title: false, image: false, price: false };

  $("#fUrl").addEventListener("change", () => {
    const url = $("#fUrl").value.trim();
    if (!url) return;
    // 直前に自動で入れた値は、URLを変えたら消す（別商品の名前が残らないように）
    if (autoFilled.title) { $("#fTitle").value = ""; autoFilled.title = false; }
    if (autoFilled.image) { $("#fImage").value = ""; autoFilled.image = false; }
    if (autoFilled.price) { $("#fPrice").value = ""; autoFilled.price = false; }
    $("#preview").hidden = true;
    $("#fetchBtn").click();
  });

  ["fTitle", "fImage", "fPrice"].forEach((id) => {
    $("#" + id).addEventListener("input", () => {
      autoFilled[id.replace("f", "").toLowerCase()] = false;
    });
  });

  /* ---------------- gift ---------------- */

  function openGift() {
    const s = state.site;
    $("#giftText").textContent =
      s.giftText || "贈ってくださる場合は、ミキまでひとことご連絡ください。住所をお伝えします。";
    const note = $("#giftNote");
    note.hidden = !s.giftNote;
    note.textContent = s.giftNote || "";
    const mail = $("#giftMail");
    if (s.contact) {
      mail.hidden = false;
      mail.onclick = () => {
        location.href = `mailto:${s.contact}?subject=${encodeURIComponent("ほしいものリストの贈り先について")}&body=${encodeURIComponent("リストを見ました。贈り先の住所を教えていただけますか？")}`;
      };
    } else mail.hidden = true;
    $("#gift").showModal();
  }

  $("#giftBtn").addEventListener("click", openGift);

  $("#giftCopy").addEventListener("click", async () => {
    const t = "ほしいものリストを見ました。贈り先の住所を教えていただけますか？";
    try {
      await navigator.clipboard.writeText(t);
      toast("文面をコピーしました");
    } catch { toast("コピーできませんでした"); }
  });

  /* ---------------- settings ---------------- */

  function openSettings() {
    $("#sTitle").value = state.site.title || "";
    $("#sIntro").value = state.site.intro || "";
    $("#sContact").value = state.site.contact || "";
    $("#sGiftNote").value = state.site.giftNote || "";
    const c = ghConfig();
    $("#sOwner").value = c.owner || REMOTE?.owner || "";
    $("#sRepo").value = c.repo || REMOTE?.repo || "";
    $("#sToken").value = c.token || "";
    $("#sBranch").value = c.branch || REMOTE?.branch || "main";
    renderCatList();
    $("#settings").showModal();
  }

  function renderCatList() {
    const ul = $("#catList");
    ul.innerHTML = "";
    state.categories.forEach((c) => {
      const li = document.createElement("li");
      li.innerHTML = `
        <input class="input" value="${esc(c.name)}" data-id="${esc(c.id)}" aria-label="カテゴリー名">
        <button class="mini mini--danger" data-del="${esc(c.id)}" title="削除" aria-label="削除">
          <svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13"/></svg>
        </button>`;
      ul.appendChild(li);
    });
    ul.oninput = (e) => {
      const id = e.target.dataset.id;
      const c = state.categories.find((x) => x.id === id);
      if (c) c.name = e.target.value;
    };
    ul.onclick = (e) => {
      const b = e.target.closest("[data-del]");
      if (!b) return;
      const id = b.dataset.del;
      const used = state.items.filter((i) => i.category === id).length;
      if (used && !confirm(`このカテゴリーには ${used} 件あります。削除して「その他」へ移しますか？`)) return;
      state.categories = state.categories.filter((c) => c.id !== id);
      const fallback = state.categories[0]?.id || "other";
      state.items.forEach((i) => { if (i.category === id) i.category = fallback; });
      if (activeCat === id) activeCat = "all";
      renderCatList(); fillCategorySelect(); renderCats(); renderList();
    };
  }

  $("#addCat").addEventListener("click", () => {
    const name = $("#newCat").value.trim();
    if (!name) return;
    const id = "c" + uid().slice(0, 6);
    state.categories.push({ id, name, mark: "◍" });
    $("#newCat").value = "";
    renderCatList(); fillCategorySelect(); renderCats();
  });

  $("#settingsSave").addEventListener("click", async () => {
    state.site.title = $("#sTitle").value.trim() || "ほしいもの";
    state.site.intro = $("#sIntro").value.trim();
    state.site.contact = $("#sContact").value.trim();
    state.site.giftNote = $("#sGiftNote").value.trim();
    const cfg = {
      owner: $("#sOwner").value.trim(),
      repo: $("#sRepo").value.trim(),
      token: $("#sToken").value.trim(),
      branch: $("#sBranch").value.trim() || "main",
    };
    localStorage.setItem(LS.gh, JSON.stringify(cfg));
    ghSha = null;
    $("#settings").close();
    render();
    const r = await persist();
    toast(r.ok ? "設定を保存しました" : "GitHub保存に失敗しました（端末のみ）");
  });

  $("#exportBtn").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "wishlist-data.json";
    a.click();
    URL.revokeObjectURL(a.href);
  });
  $("#importBtn").addEventListener("click", () => $("#importFile").click());
  $("#importFile").addEventListener("change", async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      const j = JSON.parse(await f.text());
      state = normalize(j);
      render();
      await persist();
      toast("読み込みました");
    } catch { toast("読み込めませんでした"); }
  });

  /* ---------------- misc ui ---------------- */

  function uid() {
    return (crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random())).slice(0, 12);
  }
  function esc(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  let toastT;
  function toast(msg) {
    const el = $("#toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastT);
    toastT = setTimeout(() => el.classList.remove("show"), 2400);
  }

  $$(".sizer__btn").forEach((b) =>
    b.addEventListener("click", () => applySize(b.dataset.size))
  );

  $("#addBtn").addEventListener("click", () => openEditor(null));
  $("#emptyAdd").addEventListener("click", () => openEditor(null));
  $("#settingsBtn").addEventListener("click", openSettings);

  $("#themeBtn").addEventListener("click", () => {
    const cur = localStorage.getItem(LS.theme) || "auto";
    const next = cur === "auto" ? "light" : cur === "light" ? "dark" : "auto";
    applyTheme(next);
    toast(next === "auto" ? "テーマ：自動" : next === "light" ? "テーマ：ライト" : "テーマ：ダーク");
  });

  $$("[data-close]").forEach((b) =>
    b.addEventListener("click", (e) => e.target.closest("dialog")?.close())
  );

  $$("#starRow .star").forEach((s) =>
    s.addEventListener("click", () => { current.priority = Number(s.dataset.v); paintStars(); })
  );

  document.addEventListener("keydown", (e) => {
    if (e.target.matches("input, textarea, select")) return;
    if (document.querySelector("dialog[open]")) return;
    if (e.key === "a" || e.key === "A") { e.preventDefault(); openEditor(null); }
  });

  /* ---------------- boot ---------------- */

  async function boot() {
    applySize(localStorage.getItem(LS.size) || "m");
    applyTheme(localStorage.getItem(LS.theme) || "auto");

    renderSkeleton();
    const remote = await loadData();
    let draft = null;
    try { draft = JSON.parse(localStorage.getItem(LS.draft) || "null"); } catch { /* ignore */ }
    // 端末に新しい変更が残っていれば、そちらを優先する
    const draftNewer = draft && (!remote || String(draft.updatedAt || "") > String(remote.updatedAt || ""));
    let data = draftNewer ? draft : remote;
    state = normalize(data || DEFAULT_DATA);
    render();

    if (ghReady()) {
      // 書き込み権限がある端末では sha を先に取っておく
      try { ghSha = await ghGetSha({ ...repoCoords(), ...ghConfig() }); } catch { /* ignore */ }
    }
    if (!remote && data) setModeNote("この端末に保存（GitHub未設定）");
  }

  function renderSkeleton() {
    const list = $("#list");
    list.innerHTML = "";
    for (let i = 0; i < 8; i++) {
      const el = document.createElement("div");
      el.className = "card card--skel";
      el.innerHTML = `<div class="sk sk-img"></div><div class="sk sk-line"></div><div class="sk sk-line w60"></div><div style="height:14px"></div>`;
      list.appendChild(el);
    }
  }

  boot();
})();
