(() => {
  const CHECKED_STORAGE_KEY = "ebipto_papyrus_checked_same_v1";
  const IS_JUMP_MODE =
    new URLSearchParams(window.location.search).get("jump") === "1";

  const state = {
    summary: null,
    subtitles: null,
    subtitlesLoading: false,
    activeTab: "info",
    query: "",
    selectedSection: "all",
    selectedInfoEp: "all",
    collapsedInfoEps: new Set(),
    selectedSameCat: "all",
    selectedSameEp: "all",
    selectedSameRec: "all",
    expandedSameIds: new Set(),
    selectedTriviaEp: "all",
    expandedTriviaIds: new Set(),
    selectedSubEp: "all",
    browseSubsAnyway: false,
    subShowLimit: 50,
    selectedPersonId: null,
    checkedSameIds: new Set(loadCheckedIds()),
  };

  function loadCheckedIds() {
    try {
      const raw = localStorage.getItem(CHECKED_STORAGE_KEY);
      if (!raw) return [];
      const arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr : [];
    } catch {
      return [];
    }
  }

  function saveCheckedIds() {
    try {
      localStorage.setItem(
        CHECKED_STORAGE_KEY,
        JSON.stringify(Array.from(state.checkedSameIds))
      );
    } catch {
      // 忽略无痕模式存储限制
    }
  }

  function showToast(msg) {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.remove("show"), 2200);
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function getSearchTerms() {
    return state.query
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
  }

  function matchesTerms(text, terms) {
    if (!terms.length) return true;
    const lower = String(text).toLowerCase();
    return terms.every((t) => lower.includes(t));
  }

  function highlightText(rawText, terms) {
    let html = escapeHtml(rawText);
    if (!terms.length) return html;
    terms.forEach((term) => {
      const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const re = new RegExp(`(${escaped})`, "gi");
      html = html.replace(re, "<mark>$1</mark>");
    });
    return html;
  }

  // 把 **关键词** 渲染成可点击联动的标签，同时高亮搜索词
  function renderRichText(rawText, terms) {
    const parts = String(rawText).split(/(\*\*[^*]+\*\*)/g);
    return parts
      .map((part) => {
        if (part.startsWith("**") && part.endsWith("**")) {
          const inner = part.slice(2, -2);
          const safeAttr = escapeHtml(inner.split("（")[0].trim());
          return `<span class="kw-link" data-kw="${safeAttr}" title="点击搜索「${safeAttr}」">${highlightText(
            inner,
            terms
          )}</span>`;
        }
        return highlightText(part, terms);
      })
      .join("");
  }

  function getBiliUrl(epNum, sec = 0) {
    const ep = state.summary?.episodes?.find((e) => e.ep === epNum);
    if (!ep || !ep.bvid) return null;
    const base = `https://www.bilibili.com/video/${ep.bvid}`;
    const params = [];
    if (ep.p && ep.p > 1) {
      params.push(`p=${ep.p}`);
    }
    if (sec > 0) {
      // 提前 2 秒缓冲，防止刚跳过去切掉半句话
      const buffered = Math.max(0, sec - 2);
      params.push(`t=${buffered}`);
    }
    return params.length ? `${base}?${params.join("&")}` : base;
  }

  function renderBiliButton(epNum, sec = 0, label = "去 B 站看正片") {
    const url = getBiliUrl(epNum, sec);
    if (url) {
      return `<a class="bili-btn" href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>`;
    }
    return `<span class="bili-btn disabled">待关联 B 站链接</span>`;
  }

  async function init() {
    try {
      const res = await fetch("./data/summary.json");
      if (!res.ok) throw new Error("无法读取 summary.json");
      state.summary = await res.json();
    } catch (err) {
      document.querySelector(".content-area").innerHTML =
        `<div class="empty-state">数据加载失败：${escapeHtml(err.message)}</div>`;
      return;
    }

    // 默认全部收起情报卡片，打开页面呈现清爽的期数目录
    state.summary.episodes.forEach((e) => {
      if (e.has_info) state.collapsedInfoEps.add(e.ep);
    });

    renderHeaderStats();
    populateEpisodeSelects();
    renderSectionFilters();
    bindEvents();
    updateCheckedCounter();
    renderActiveTab();
  }

  function formatEpisodeRanges(epList) {
    const nums = epList
      .map((e) => parseInt(e.ep, 10))
      .filter((n) => !Number.isNaN(n))
      .sort((a, b) => a - b);
    if (!nums.length) return "暂无收录";
    const ranges = [];
    let start = nums[0];
    let end = nums[0];
    for (let i = 1; i < nums.length; i++) {
      if (nums[i] === end + 1) {
        end = nums[i];
      } else {
        ranges.push(start === end ? `第${start}期` : `第${start}～${end}期`);
        start = end = nums[i];
      }
    }
    ranges.push(start === end ? `第${start}期` : `第${start}～${end}期`);
    return `已收录：${ranges.join("、")}`;
  }

  function renderHeaderStats() {
    const s = state.summary.site;
    document.getElementById("statEp").textContent = s.episode_count;
    document.getElementById("statInfo").textContent = s.info_episode_count;
    document.getElementById("statSame").textContent = s.same_item_count;
    const statTriviaEl = document.getElementById("statTrivia");
    if (statTriviaEl) statTriviaEl.textContent = s.trivia_item_count || 0;
    document.getElementById("statSub").textContent = s.subtitle_line_count;
    document.getElementById("updatedAt").textContent = s.updated_at;

    const rangeText = formatEpisodeRanges(state.summary.episodes || []);
    const tipEl = document.getElementById("statEpTooltip");
    const pillEl = document.getElementById("statEpPill");
    if (tipEl) tipEl.textContent = rangeText;
    if (pillEl) pillEl.setAttribute("title", rangeText);

    if (IS_JUMP_MODE) {
      const statsBar = document.getElementById("statsBar");
      if (statsBar && !document.getElementById("jumpModePill")) {
        const badge = document.createElement("span");
        badge.id = "jumpModePill";
        badge.className = "stat-pill stat-pill-jump";
        badge.textContent = "自用空降版";
        statsBar.appendChild(badge);
      }
    }
  }

  function populateEpisodeSelects() {
    const eps = state.summary.episodes;
    const options =
      `<option value="all">全部期数（共 ${eps.length} 期）</option>` +
      eps.map((e) => `<option value="${e.ep}">第 ${e.ep} 回</option>`).join("");
    document.getElementById("infoEpSelect").innerHTML = options;
    document.getElementById("sameEpSelect").innerHTML = options;
    const triviaSel = document.getElementById("triviaEpSelect");
    if (triviaSel) triviaSel.innerHTML = options;
    document.getElementById("subEpSelect").innerHTML = options;
  }

  function renderSectionFilters() {
    const wrap = document.getElementById("sectionFilterChips");
    const list = state.summary.section_filters;
    wrap.innerHTML =
      `<button class="chip active" data-sec="all">全部环节</button>` +
      list
        .map(
          (s) =>
            `<button class="chip" data-sec="${escapeHtml(s.name)}">${escapeHtml(
              s.name
            )}</button>`
        )
        .join("");
  }

  function bindEvents() {
    const searchInput = document.getElementById("globalSearch");
    const clearBtn = document.getElementById("clearSearchBtn");

    searchInput.addEventListener("input", () => {
      state.query = searchInput.value;
      clearBtn.classList.toggle("hidden", !state.query.trim());
      renderActiveTab();
    });

    clearBtn.addEventListener("click", () => {
      searchInput.value = "";
      state.query = "";
      clearBtn.classList.add("hidden");
      renderActiveTab();
      searchInput.focus();
    });

    // 热门词 & 正文关键词点击联动 & 全局空状态快捷按钮
    document.body.addEventListener("click", (e) => {
      if (e.target.closest(".clear-global-query-btn")) {
        searchInput.value = "";
        state.query = "";
        clearBtn.classList.add("hidden");
        renderActiveTab();
        return;
      }
      if (e.target.closest(".jump-to-subs-btn")) {
        state.activeTab = "subtitles";
        document.querySelectorAll(".tab-btn").forEach((b) => {
          const active = b.dataset.tab === "subtitles";
          b.classList.toggle("active", active);
          b.setAttribute("aria-selected", active ? "true" : "false");
        });
        document.querySelectorAll(".tab-panel").forEach((p) => {
          p.classList.toggle("active", p.id === "panel-subtitles");
        });
        renderSubtitlesTab();
        return;
      }
      const kwTarget = e.target.closest("[data-kw]");
      if (kwTarget) {
        const kw = kwTarget.getAttribute("data-kw");
        searchInput.value = kw;
        state.query = kw;
        clearBtn.classList.remove("hidden");
        renderActiveTab();
        window.scrollTo({ top: 180, behavior: "smooth" });
      }
    });

    // 主导航 Tabs
    document.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const tab = btn.dataset.tab;
        state.activeTab = tab;
        document.querySelectorAll(".tab-btn").forEach((b) => {
          const active = b.dataset.tab === tab;
          b.classList.toggle("active", active);
          b.setAttribute("aria-selected", active ? "true" : "false");
        });
        document.querySelectorAll(".tab-panel").forEach((p) => {
          p.classList.toggle("active", p.id === `panel-${tab}`);
        });
        renderActiveTab();
      });
    });

    // 情报环节筛选
    document.getElementById("sectionFilterChips").addEventListener("click", (e) => {
      const chip = e.target.closest(".chip");
      if (!chip) return;
      state.selectedSection = chip.dataset.sec;
      document
        .querySelectorAll("#sectionFilterChips .chip")
        .forEach((c) => c.classList.toggle("active", c === chip));
      renderInfoTab();
    });

    document.getElementById("infoEpSelect").addEventListener("change", (e) => {
      state.selectedInfoEp = e.target.value;
      renderInfoTab();
    });

    // 情报全部收起 / 展开
    document.getElementById("toggleAllInfoBtn").addEventListener("click", () => {
      const infoEps = state.summary.episodes.filter((e) => e.has_info).map((e) => e.ep);
      const allCollapsed =
        infoEps.length > 0 && infoEps.every((ep) => state.collapsedInfoEps.has(ep));
      if (allCollapsed) {
        state.collapsedInfoEps.clear();
      } else {
        infoEps.forEach((ep) => state.collapsedInfoEps.add(ep));
      }
      renderInfoTab();
    });

    // 单期情报折叠（事件委托）
    document.getElementById("infoList").addEventListener("click", (e) => {
      if (e.target.closest("a.bili-btn")) return;
      const head = e.target.closest(".ep-card-head");
      if (!head) return;
      const ep = head.dataset.ep;
      if (state.collapsedInfoEps.has(ep)) {
        state.collapsedInfoEps.delete(ep);
      } else {
        state.collapsedInfoEps.add(ep);
      }
      renderInfoTab();
    });

    // 同款分类筛选
    document.getElementById("sameCategoryChips").addEventListener("click", (e) => {
      const chip = e.target.closest(".chip");
      if (!chip) return;
      state.selectedSameCat = chip.dataset.cat;
      document
        .querySelectorAll("#sameCategoryChips .chip")
        .forEach((c) => c.classList.toggle("active", c === chip));
      renderSameTab();
    });

    // 同款推荐来源筛选
    document.getElementById("sameRecSelect").addEventListener("change", (e) => {
      state.selectedSameRec = e.target.value;
      renderSameTab();
    });

    // 同款期数筛选
    document.getElementById("sameEpSelect").addEventListener("change", (e) => {
      state.selectedSameEp = e.target.value;
      renderSameTab();
    });

    // 同款卡片一键全部展开 / 全部收起
    document.getElementById("toggleAllSameBtn").addEventListener("click", () => {
      const allIds = state.summary.same_items.map((i) => i.id);
      const allExpanded =
        allIds.length > 0 && allIds.every((id) => state.expandedSameIds.has(id));
      if (allExpanded) {
        state.expandedSameIds.clear();
      } else {
        allIds.forEach((id) => state.expandedSameIds.add(id));
      }
      renderSameTab();
    });

    // 同款卡片折叠/展开 & 打卡按钮 & 点击查看大图（事件委托）
    document.getElementById("sameGrid").addEventListener("click", (e) => {
      const thumbWrap = e.target.closest(".same-thumb-wrap");
      if (thumbWrap) {
        openLightbox(thumbWrap.dataset.src, thumbWrap.dataset.title);
        return;
      }
      const btn = e.target.closest(".check-btn");
      if (btn) {
        const id = btn.dataset.id;
        if (state.checkedSameIds.has(id)) {
          state.checkedSameIds.delete(id);
          showToast("已取消打卡");
        } else {
          state.checkedSameIds.add(id);
          showToast("打卡成功！已保存到本机浏览器");
        }
        saveCheckedIds();
        updateCheckedCounter();
        renderSameTab();
        return;
      }
      if (e.target.closest("a")) return;
      const summaryEl = e.target.closest(".same-card-summary");
      if (summaryEl) {
        const id = summaryEl.dataset.id;
        if (state.expandedSameIds.has(id)) {
          state.expandedSameIds.delete(id);
        } else {
          state.expandedSameIds.add(id);
        }
        renderSameTab();
      }
    });

    const lightbox = document.getElementById("lightbox");
    lightbox.addEventListener("click", (e) => {
      if (e.target === lightbox) lightbox.classList.remove("open");
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") lightbox.classList.remove("open");
    });

    // 一键复制打卡清单
    document.getElementById("copyChecklistBtn").addEventListener("click", async () => {
      const checkedItems = state.summary.same_items.filter((item) =>
        state.checkedSameIds.has(item.id)
      );
      if (!checkedItems.length) {
        showToast("你还没有勾选任何同款哦，先点卡片上的「打卡」试试！");
        return;
      }
      const lines = [
        "【虾及莎草录 · 我的花宫同款打卡清单】",
        ...checkedItems.map(
          (i, idx) => `${idx + 1}. [${i.category_label}] ${i.title}（第${i.ep}回）`
        ),
      ];
      try {
        await navigator.clipboard.writeText(lines.join("\n"));
        showToast(`已复制 ${checkedItems.length} 条打卡清单，快去发群分享吧！`);
      } catch {
        showToast("浏览器限制了自动复制，请手动复制");
      }
    });

    // 虾及百科：期数筛选 / 全部展开收起 / 单卡展开与查看大图
    const triviaEpSel = document.getElementById("triviaEpSelect");
    if (triviaEpSel) {
      triviaEpSel.addEventListener("change", (e) => {
        state.selectedTriviaEp = e.target.value;
        renderTriviaTab();
      });
    }
    const toggleAllTriviaBtn = document.getElementById("toggleAllTriviaBtn");
    if (toggleAllTriviaBtn) {
      toggleAllTriviaBtn.addEventListener("click", () => {
        const allIds = (state.summary.trivia_items || []).map((i) => i.id);
        const allExpanded =
          allIds.length > 0 && allIds.every((id) => state.expandedTriviaIds.has(id));
        if (allExpanded) {
          state.expandedTriviaIds.clear();
        } else {
          allIds.forEach((id) => state.expandedTriviaIds.add(id));
        }
        renderTriviaTab();
      });
    }
    const triviaGrid = document.getElementById("triviaGrid");
    if (triviaGrid) {
      triviaGrid.addEventListener("click", (e) => {
        const thumbWrap = e.target.closest(".same-thumb-wrap");
        if (thumbWrap) {
          openLightbox(thumbWrap.dataset.src, thumbWrap.dataset.title);
          return;
        }
        if (e.target.closest("a")) return;
        const summaryEl = e.target.closest(".same-card-summary");
        if (summaryEl) {
          const id = summaryEl.dataset.id;
          if (state.expandedTriviaIds.has(id)) {
            state.expandedTriviaIds.delete(id);
          } else {
            state.expandedTriviaIds.add(id);
          }
          renderTriviaTab();
        }
      });
    }

    // 台词期数筛选
    document.getElementById("subEpSelect").addEventListener("change", (e) => {
      state.selectedSubEp = e.target.value;
      state.subShowLimit = 50;
      renderSubtitlesTab();
    });

    // 台词引导页按钮（按需浏览 / 加载更多）
    document.getElementById("subList").addEventListener("click", (e) => {
      if (e.target.closest("#browseSubsBtn")) {
        state.browseSubsAnyway = true;
        state.subShowLimit = 50;
        renderSubtitlesTab();
        return;
      }
      if (e.target.closest("#loadMoreSubsBtn")) {
        state.subShowLimit += 50;
        renderSubtitlesTab();
      }
    });

    // 人脉卡片点击 & 清空关键词只看该人物按钮
    document.getElementById("peopleGrid").addEventListener("click", (e) => {
      const card = e.target.closest(".person-card");
      if (!card) return;
      state.selectedPersonId = card.dataset.pid;
      renderPeopleTab();
    });

    document.getElementById("peopleDetail").addEventListener("click", (e) => {
      if (e.target.closest(".clear-person-query-btn")) {
        searchInput.value = "";
        state.query = "";
        clearBtn.classList.add("hidden");
        renderPeopleTab();
      }
    });
  }

  function openLightbox(src, title) {
    const lb = document.getElementById("lightbox");
    const img = document.getElementById("lightboxImg");
    const cap = document.getElementById("lightboxCaption");
    img.src = src;
    img.alt = title;
    cap.textContent = title;
    lb.classList.add("open");
  }

  function updateCheckedCounter() {
    document.getElementById("checkedCount").textContent = state.checkedSameIds.size;
  }

  function renderActiveTab() {
    if (state.activeTab === "info") renderInfoTab();
    else if (state.activeTab === "same") renderSameTab();
    else if (state.activeTab === "trivia") renderTriviaTab();
    else if (state.activeTab === "subtitles") renderSubtitlesTab();
    else if (state.activeTab === "people") renderPeopleTab();
  }

  /* ==================== 1. 情报卷宗 ==================== */
  function renderInfoTab() {
    const container = document.getElementById("infoList");
    const terms = getSearchTerms();

    const filteredEpisodes = state.summary.episodes.filter((ep) => {
      if (!ep.has_info) return false;
      if (state.selectedInfoEp !== "all" && ep.ep !== state.selectedInfoEp) return false;
      return true;
    });

    const cardsHtml = [];

    filteredEpisodes.forEach((ep) => {
      const matchedSections = [];
      ep.sections.forEach((sec) => {
        const secCat = sec.category || sec.section;
        if (state.selectedSection !== "all" && secCat !== state.selectedSection) {
          return;
        }
        const matchedEntries = sec.entries.filter((entry) =>
          matchesTerms(`${sec.section} ${entry.text} ${entry.same_label || ""}`, terms)
        );
        if (matchedEntries.length) {
          matchedSections.push({ section: sec.section, entries: matchedEntries });
        }
      });

      if (!matchedSections.length) return;

      const timelineHtml = ep.timeline.length
        ? `
          <details class="timeline-details">
            <summary>展开本期时间轴目录（共 ${ep.timeline.length} 节）</summary>
            <div class="timeline-grid">
              ${ep.timeline
                .map((item) => {
                  if (IS_JUMP_MODE) {
                    const url = getBiliUrl(ep.ep, item.sec);
                    if (url) {
                      return `<a class="timeline-row timeline-link" href="${url}" target="_blank" rel="noopener noreferrer">
                        <span class="time-code">${item.time}</span>
                        <span>${escapeHtml(item.title)}</span>
                      </a>`;
                    }
                  }
                  return `<div class="timeline-row">
                    <span class="time-code">${item.time}</span>
                    <span>${escapeHtml(item.title)}</span>
                  </div>`;
                })
                .join("")}
            </div>
          </details>
        `
        : "";

      const sectionsHtml = matchedSections
        .map(
          (sec) => `
          <div class="section-block">
            <h3 class="section-title">${escapeHtml(sec.section)}</h3>
            <ul class="entry-list">
              ${sec.entries
                .map((entry) => {
                  const badge = entry.same_type
                    ? `<span class="same-inline-badge badge-${entry.same_type}">${escapeHtml(
                        entry.same_label
                      )}</span>`
                    : "";
                  return `<li class="entry-item ${entry.level === 2 ? "sub-level" : ""}">
                    ${badge}${renderRichText(entry.text, terms)}
                  </li>`;
                })
                .join("")}
            </ul>
          </div>
        `
        )
        .join("");

      const isCollapsed =
        !terms.length &&
        state.selectedInfoEp === "all" &&
        state.collapsedInfoEps.has(ep.ep);
      cardsHtml.push(`
        <article class="ep-card ${isCollapsed ? "collapsed" : ""}">
          <div class="ep-card-head" data-ep="${ep.ep}" title="点击收起或展开本期情报">
            <div class="ep-head-left">
              <span class="ep-badge">第 ${ep.ep} 回</span>
              <h2 class="ep-title">${escapeHtml(ep.title)}</h2>
              ${ep.air_date ? `<span class="ep-date">${escapeHtml(ep.air_date)}</span>` : ""}
            </div>
            <div class="ep-head-right">
              ${IS_JUMP_MODE ? renderBiliButton(ep.ep, 0, "去 B 站看正片") : ""}
              <button class="ep-collapse-btn" type="button">${isCollapsed ? "展开 ▼" : "收起 ▲"}</button>
            </div>
          </div>
          <div class="ep-collapsible">
            ${timelineHtml}
            <div class="ep-body">${sectionsHtml}</div>
          </div>
        </article>
      `);
    });

    const toggleAllBtn = document.getElementById("toggleAllInfoBtn");
    if (toggleAllBtn) {
      const infoEps = state.summary.episodes.filter((e) => e.has_info).map((e) => e.ep);
      const allCollapsed =
        infoEps.length > 0 && infoEps.every((ep) => state.collapsedInfoEps.has(ep));
      toggleAllBtn.textContent = allCollapsed ? "全部展开" : "全部收起";
    }

    const rawQuery = state.query.trim();
    if (cardsHtml.length) {
      container.innerHTML = cardsHtml.join("");
    } else if (rawQuery) {
      container.innerHTML = `
        <div class="empty-state">
          <p style="margin:0 0 12px;">
            当前筛选条件下，没有找到包含关键词「<strong>${escapeHtml(rawQuery)}</strong>」的情报记录。
          </p>
          <div style="display:flex;flex-wrap:wrap;justify-content:center;gap:10px;">
            <button class="action-btn secondary clear-global-query-btn" type="button">
              清空关键词「${escapeHtml(rawQuery)}」，查看全部情报
            </button>
            <button class="action-btn secondary jump-to-subs-btn" type="button">
              去「台词搜原声」搜「${escapeHtml(rawQuery)}」
            </button>
          </div>
        </div>
      `;
    } else {
      container.innerHTML = `<div class="empty-state">当前筛选条件下暂无情报记录。</div>`;
    }
  }

  function splitBilingualTitle(title) {
    const m = String(title || "").match(/^(.+?)[（(]([^）)]+)[）)]\s*$/);
    if (m) {
      return { zh: m[1].trim(), jp: m[2].trim() };
    }
    return { zh: String(title || "").trim(), jp: "" };
  }

  /* ==================== 2. 同款图鉴 ==================== */
  function renderSameTab() {
    const grid = document.getElementById("sameGrid");
    const terms = getSearchTerms();

    const rawQuery = state.query.trim();
    const scopedItems = state.summary.same_items.filter((item) => {
      const eps = item.eps || [item.ep];
      if (state.selectedSameEp !== "all" && !eps.includes(state.selectedSameEp)) {
        return false;
      }
      const rec = item.recommender || "hanamiya";
      if (state.selectedSameRec === "hanamiya" && rec === "listener") {
        return false;
      }
      if (state.selectedSameRec === "listener" && rec === "hanamiya") {
        return false;
      }
      if (state.selectedSameCat === "checked") {
        if (!state.checkedSameIds.has(item.id)) return false;
      } else if (
        state.selectedSameCat !== "all" &&
        item.category !== state.selectedSameCat
      ) {
        return false;
      }
      return true;
    });

    const items = scopedItems.filter((item) => {
      const allTexts = (item.mentions || [{ text: item.text }]).map((m) => m.text).join(" ");
      return matchesTerms(`${item.title} ${allTexts} ${item.category_label}`, terms);
    });

    if (!items.length) {
      if (rawQuery && scopedItems.length) {
        grid.innerHTML = `
          <div class="empty-state" style="grid-column: 1 / -1;">
            <p style="margin:0 0 12px;">
              当前分类/期数下共有 <strong>${scopedItems.length}</strong> 件同款，但没有包含关键词「<strong>${escapeHtml(
          rawQuery
        )}</strong>」的同款记录。
            </p>
            <button class="action-btn secondary clear-global-query-btn" type="button">
              清空关键词「${escapeHtml(rawQuery)}」，查看全部 ${scopedItems.length} 件同款
            </button>
          </div>
        `;
      } else {
        grid.innerHTML = `<div class="empty-state" style="grid-column: 1 / -1;">当前筛选条件下暂无同款记录。</div>`;
      }
      return;
    }

    const toggleAllSameBtn = document.getElementById("toggleAllSameBtn");
    if (toggleAllSameBtn) {
      const allIds = state.summary.same_items.map((i) => i.id);
      const allExpanded =
        allIds.length > 0 && allIds.every((id) => state.expandedSameIds.has(id));
      toggleAllSameBtn.textContent = allExpanded ? "全部收起" : "全部展开";
    }

    grid.innerHTML = items
      .map((item) => {
        const checked = state.checkedSameIds.has(item.id);
        const isExpanded = state.expandedSameIds.has(item.id);
        const { zh: titleZh, jp: titleJp } = splitBilingualTitle(item.title);
        const conf = item.image_confidence || (item.image_verified ? "exact" : "reference");
        const verifyBadge = item.image
          ? conf === "exact"
            ? `<span class="verify-badge verified">✓ 明确同款</span>`
            : `<span class="verify-badge pending">${escapeHtml(
                item.image_badge_text || "款式仅供参考"
              )}</span>`
          : "";
        const thumbHtml = item.image
          ? `<div class="same-thumb-wrap" data-src="${escapeHtml(item.image)}" data-title="${escapeHtml(
              item.title + (item.image_note ? " · " + item.image_note : "")
            )}" title="点击查看大图">
              ${verifyBadge}
              <img class="same-thumb" src="${escapeHtml(item.image)}" alt="${escapeHtml(
              item.title
            )}" loading="lazy" />
            </div>`
          : "";
        const creditHtml = item.image_credit_label
          ? item.image_credit_url
            ? `<p class="same-credit">引用来源：<a href="${escapeHtml(
                item.image_credit_url
              )}" target="_blank" rel="noopener noreferrer">${escapeHtml(
                item.image_credit_label
              )} ↗</a></p>`
            : `<p class="same-credit">引用来源：${escapeHtml(item.image_credit_label)}</p>`
          : "";
        const mentions = item.mentions && item.mentions.length ? item.mentions : [item];
        const epsLabel =
          mentions.length > 1
            ? `第 ${mentions.map((m) => m.ep).join(" / ")} 回`
            : `第 ${item.ep} 回`;
        const descHtml =
          mentions.length > 1
            ? `<div class="same-mentions">${mentions
                .map(
                  (m) =>
                    `<p class="same-desc"><span class="mention-ep">第${escapeHtml(
                      m.ep
                    )}回</span>${renderRichText(m.text, terms)}</p>`
                )
                .join("")}</div>`
            : `<p class="same-desc">${renderRichText(item.text, terms)}</p>`;

        const footHtml =
          mentions.length > 1
            ? `<div class="same-foot same-foot-multi">
                <span>共在 <strong>${mentions.length}</strong> 期提及：</span>
                <div class="same-foot-links">
                  ${mentions
                    .map((m) =>
                      IS_JUMP_MODE && getBiliUrl(m.ep, m.sec || 0)
                        ? renderBiliButton(
                            m.ep,
                            m.sec || 0,
                            m.time ? `第${m.ep}回 ${m.time}` : `第${m.ep}回`
                          )
                        : `<span class="ep-time-plain">第 ${escapeHtml(m.ep)} 回${
                            m.time ? ` · ${escapeHtml(m.time)}` : ""
                          }</span>`
                    )
                    .join("")}
                </div>
              </div>`
            : `<div class="same-foot">
                <span>出自 <strong>第 ${escapeHtml(item.ep)} 回</strong> · ${escapeHtml(
                item.section
              )}</span>
                ${
                  IS_JUMP_MODE && getBiliUrl(item.ep, item.sec || 0)
                    ? renderBiliButton(
                        item.ep,
                        item.sec || 0,
                        item.time ? `空降原声 ${item.time}` : "看这期"
                      )
                    : item.time
                    ? `<span class="ep-time-plain">${escapeHtml(item.time)}</span>`
                    : ""
                }
              </div>`;

        const recType = item.recommender || "hanamiya";
        const recLabel = item.recommender_label || "花宫本人推荐";
        return `
          <article class="same-card ${checked ? "is-checked" : ""} ${isExpanded ? "" : "collapsed"}">
            <div class="same-card-summary" data-id="${escapeHtml(item.id)}" title="点击展开或收起同款详情">
              ${thumbHtml}
              <div class="same-card-top">
                <div class="same-badges-left">
                  <span class="same-inline-badge badge-${item.category}" style="margin-right:0;">${escapeHtml(
                    item.category_label
                  )}</span>
                  <span class="rec-badge rec-${escapeHtml(recType)}">${escapeHtml(recLabel)}</span>
                </div>
                <button class="check-btn ${checked ? "checked" : ""}" data-id="${escapeHtml(
                  item.id
                )}" type="button">
                  ${checked ? "✓ 已打卡" : "+ 打卡"}
                </button>
              </div>
              <h3 class="same-title">${highlightText(titleZh, terms)}</h3>
              ${titleJp ? `<p class="same-title-jp">${highlightText(titleJp, terms)}</p>` : ""}
              ${creditHtml}
              <div class="same-summary-foot">
                <span>${escapeHtml(epsLabel)}</span>
                <span class="same-expand-hint">${isExpanded ? "收起详情 ▲" : "展开详情 ▼"}</span>
              </div>
            </div>
            <div class="same-card-body">
              ${descHtml}
              ${footHtml}
            </div>
          </article>
        `;
      })
      .join("");
  }

  /* ==================== 2.5 虾及百科（异域文化与冷知识） ==================== */
  function renderTriviaTab() {
    const grid = document.getElementById("triviaGrid");
    if (!grid) return;
    const terms = getSearchTerms();
    const rawQuery = state.query.trim();
    const allTrivia = state.summary.trivia_items || [];

    const scopedItems = allTrivia.filter((item) => {
      const eps = item.eps || [item.ep];
      if (state.selectedTriviaEp !== "all" && !eps.includes(state.selectedTriviaEp)) {
        return false;
      }
      return true;
    });

    const items = scopedItems.filter((item) => {
      const allTexts = (item.mentions || [{ text: item.text }]).map((m) => m.text).join(" ");
      return matchesTerms(`${item.title} ${allTexts}`, terms);
    });

    const toggleAllBtn = document.getElementById("toggleAllTriviaBtn");
    if (toggleAllBtn) {
      const allIds = allTrivia.map((i) => i.id);
      const allExpanded =
        allIds.length > 0 && allIds.every((id) => state.expandedTriviaIds.has(id));
      toggleAllBtn.textContent = allExpanded ? "全部收起" : "全部展开";
    }

    if (!items.length) {
      if (rawQuery && scopedItems.length) {
        grid.innerHTML = `
          <div class="empty-state" style="grid-column: 1 / -1;">
            <p style="margin:0 0 12px;">
              当前共有 <strong>${scopedItems.length}</strong> 条百科记录，但没有包含关键词「<strong>${escapeHtml(
          rawQuery
        )}</strong>」的内容。
            </p>
            <button class="action-btn secondary clear-global-query-btn" type="button">
              清空关键词「${escapeHtml(rawQuery)}」，查看全部百科
            </button>
          </div>
        `;
      } else {
        grid.innerHTML = `<div class="empty-state" style="grid-column: 1 / -1;">当前筛选条件下暂无百科记录。</div>`;
      }
      return;
    }

    grid.innerHTML = items
      .map((item) => {
        const isExpanded = state.expandedTriviaIds.has(item.id);
        const { zh: titleZh, jp: titleJp } = splitBilingualTitle(item.title);
        const thumbHtml = item.image
          ? `<div class="same-thumb-wrap" data-src="${escapeHtml(item.image)}" data-title="${escapeHtml(
              item.title + (item.image_note ? " · " + item.image_note : "")
            )}" title="点击查看大图">
              <img class="same-thumb" src="${escapeHtml(item.image)}" alt="${escapeHtml(
              item.title
            )}" loading="lazy" />
            </div>`
          : "";
        const creditHtml = item.image_credit_label
          ? item.image_credit_url
            ? `<p class="same-credit">引用来源：<a href="${escapeHtml(
                item.image_credit_url
              )}" target="_blank" rel="noopener noreferrer">${escapeHtml(
                item.image_credit_label
              )} ↗</a></p>`
            : `<p class="same-credit">引用来源：${escapeHtml(item.image_credit_label)}</p>`
          : "";
        const mentions = item.mentions && item.mentions.length ? item.mentions : [item];
        const epsLabel =
          item.ep && item.ep !== "待定"
            ? mentions.length > 1
              ? `第 ${mentions.map((m) => m.ep).join(" / ")} 回`
              : `第 ${item.ep} 回`
            : item.section || "即将收录";
        const descHtml =
          mentions.length > 1
            ? `<div class="same-mentions">${mentions
                .map(
                  (m) =>
                    `<p class="same-desc"><span class="mention-ep">第${escapeHtml(
                      m.ep
                    )}回</span>${renderRichText(m.text, terms)}</p>`
                )
                .join("")}</div>`
            : `<p class="same-desc">${renderRichText(item.text, terms)}</p>`;
        const footHtml =
          item.ep && item.ep !== "待定"
            ? `<div class="same-foot">
                <span>出自 <strong>第 ${escapeHtml(item.ep)} 回</strong>${
                  item.section ? " · " + escapeHtml(item.section) : ""
                }</span>
                ${
                  IS_JUMP_MODE && getBiliUrl(item.ep, item.sec || 0)
                    ? renderBiliButton(
                        item.ep,
                        item.sec || 0,
                        item.time ? `空降原声 ${item.time}` : "看这期"
                      )
                    : item.time
                    ? `<span class="ep-time-plain">${escapeHtml(item.time)}</span>`
                    : ""
                }
              </div>`
            : `<div class="same-foot"><span>${escapeHtml(
                item.section || "待关联期数"
              )}</span></div>`;

        return `
          <article class="same-card ${isExpanded ? "" : "collapsed"}">
            <div class="same-card-summary" data-id="${escapeHtml(item.id)}" title="点击展开或收起百科详情">
              ${thumbHtml}
              <div class="same-card-top">
                <span class="same-inline-badge badge-trivia">${escapeHtml(
                  item.category_label || "百科 / 冷知识"
                )}</span>
              </div>
              <h3 class="same-title">${highlightText(titleZh, terms)}</h3>
              ${titleJp ? `<p class="same-title-jp">${highlightText(titleJp, terms)}</p>` : ""}
              ${creditHtml}
              <div class="same-summary-foot">
                <span>${escapeHtml(epsLabel)}</span>
                <span class="same-expand-hint">${isExpanded ? "收起详情 ▲" : "展开详情 ▼"}</span>
              </div>
            </div>
            <div class="same-card-body">
              ${descHtml}
              ${footHtml}
            </div>
          </article>
        `;
      })
      .join("");
  }

  /* ==================== 3. 台词搜原声 ==================== */
  async function ensureSubtitlesLoaded() {
    if (state.subtitles) return true;
    if (state.subtitlesLoading) return false;
    state.subtitlesLoading = true;
    document.getElementById("subList").innerHTML =
      `<div class="empty-state">正在展开双语台词卷轴，请稍候...</div>`;
    try {
      const res = await fetch("./data/subtitles.json");
      if (!res.ok) throw new Error("台词数据读取失败");
      const data = await res.json();
      state.subtitles = data.lines || [];
      return true;
    } catch (err) {
      document.getElementById("subList").innerHTML =
        `<div class="empty-state">加载失败：${escapeHtml(err.message)}</div>`;
      return false;
    } finally {
      state.subtitlesLoading = false;
    }
  }

  async function renderSubtitlesTab() {
    const ok = await ensureSubtitlesLoaded();
    if (!ok) return;

    const terms = getSearchTerms();
    const listEl = document.getElementById("subList");
    const statusEl = document.getElementById("subStatus");

    const epScopedTotal =
      state.selectedSubEp === "all"
        ? state.subtitles.length
        : state.subtitles.filter((l) => l.ep === state.selectedSubEp).length;

    // 没输入关键词且未主动点击浏览时，展示清爽引导页，避免铺出成百上千条冗余台词
    if (!terms.length && !state.browseSubsAnyway) {
      statusEl.textContent = `已收录 ${epScopedTotal} 句双语台词，输入关键词即可快速定位期数与时间点`;
      listEl.innerHTML = `
        <div class="sub-guide-card">
          <h3 class="sub-guide-title">输入关键词，瞬间定位具体哪一期、几分几秒</h3>
          <p class="sub-guide-desc">
            平时不自动铺开全部台词，避免几十期时列表太长。在顶部搜索框输入中文或日文（支持空格组合），即可精准查出对应的期数与具体时间点（MM:SS）。
          </p>
          <div class="sub-guide-samples">
            <button class="hot-tag" type="button" data-kw="桃子">试搜：桃子</button>
            <button class="hot-tag" type="button" data-kw="大创">试搜：大创</button>
            <button class="hot-tag" type="button" data-kw="冰箱">试搜：冰箱</button>
            <button class="hot-tag" type="button" data-kw="芭蕾">试搜：芭蕾</button>
            <button class="hot-tag" type="button" data-kw="ダイソー">试搜：ダイソー</button>
          </div>
          <button id="browseSubsBtn" class="action-btn secondary" type="button">
            仍要按顺序浏览台词（共 ${epScopedTotal} 句）
          </button>
        </div>
      `;
      return;
    }

    const filtered = [];
    for (let i = 0; i < state.subtitles.length; i++) {
      const line = state.subtitles[i];
      if (state.selectedSubEp !== "all" && line.ep !== state.selectedSubEp) continue;
      if (!matchesTerms(`${line.zh} ${line.jp} ${line.sp}`, terms)) continue;
      filtered.push({ line, idx: i });
    }

    const shown = filtered.slice(0, state.subShowLimit);
    statusEl.textContent = terms.length
      ? `共精准找到 ${filtered.length} 句匹配台词${filtered.length > shown.length ? `（已展示前 ${shown.length} 句）` : ""}`
      : `按顺序浏览模式：共 ${filtered.length} 句（已展示前 ${shown.length} 句）`;

    if (!shown.length) {
      const rawQuery = state.query.trim();
      listEl.innerHTML = rawQuery
        ? `<div class="empty-state">
            <p style="margin:0 0 12px;">当前期数下没有包含关键词「<strong>${escapeHtml(
              rawQuery
            )}</strong>」的台词。</p>
            <button class="action-btn secondary clear-global-query-btn" type="button">
              清空关键词「${escapeHtml(rawQuery)}」
            </button>
          </div>`
        : `<div class="empty-state">当前期数下暂无台词记录。</div>`;
      return;
    }

    const cardsHtml = shown
      .map(({ line, idx }) => {
        const prev = state.subtitles[idx - 1];
        const next = state.subtitles[idx + 1];
        const ctxRows = [];
        if (prev && prev.ep === line.ep) {
          ctxRows.push(`<div>上句 [${prev.t}]：${escapeHtml(prev.zh)}</div>`);
        }
        if (next && next.ep === line.ep) {
          ctxRows.push(`<div>下句 [${next.t}]：${escapeHtml(next.zh)}</div>`);
        }

        const rightTimeHtml =
          IS_JUMP_MODE && getBiliUrl(line.ep, line.s)
            ? renderBiliButton(line.ep, line.s, `空降 B 站 ${line.t}`)
            : `<span class="ep-time-plain">第 ${line.ep} 回 · ${line.t}</span>`;

        return `
          <article class="sub-card">
            <div class="sub-meta">
              <div class="sub-meta-left">
                <span class="ep-badge">第 ${line.ep} 回</span>
                <span class="time-code">${line.t}</span>
                <span class="speaker-tag">${escapeHtml(line.sp)}</span>
              </div>
              ${rightTimeHtml}
            </div>
            <p class="sub-zh">${highlightText(line.zh, terms)}</p>
            ${line.jp ? `<p class="sub-jp">${highlightText(line.jp, terms)}</p>` : ""}
            ${
              ctxRows.length
                ? `<details class="sub-context">
                    <summary class="context-toggle">查看前后句语境</summary>
                    <div style="margin-top:6px;">${ctxRows.join("")}</div>
                  </details>`
                : ""
            }
          </article>
        `;
      })
      .join("");

    const loadMoreHtml =
      filtered.length > shown.length
        ? `<div style="text-align:center;margin-top:12px;">
            <button id="loadMoreSubsBtn" class="action-btn secondary" type="button">
              加载更多台词（还剩 ${filtered.length - shown.length} 句）
            </button>
          </div>`
        : "";

    listEl.innerHTML = cardsHtml + loadMoreHtml;
  }

  /* ==================== 4. 虾及国人脉图鉴 ==================== */
  async function renderPeopleTab() {
    const grid = document.getElementById("peopleGrid");
    const detail = document.getElementById("peopleDetail");
    const people = state.summary.people;

    if (!state.selectedPersonId && people.length) {
      // 默认选中当前有记录的第一个人物
      const firstWithData = people.find((p) => p.info_count > 0) || people[0];
      state.selectedPersonId = firstWithData.id;
    }

    grid.innerHTML = people
      .map(
        (p) => `
        <button class="person-card ${p.id === state.selectedPersonId ? "active" : ""}" data-pid="${
          p.id
        }" type="button">
          <div class="person-name">${escapeHtml(p.short)}</div>
          <div class="person-jp">${escapeHtml(p.jp)}</div>
          <p class="person-desc">${escapeHtml(p.desc)}</p>
          <span class="person-count">情报提及 ${p.info_count} 次</span>
        </button>
      `
      )
      .join("");

    const current = people.find((p) => p.id === state.selectedPersonId);
    if (!current) {
      detail.innerHTML = "";
      return;
    }

    const terms = getSearchTerms();
    const rawQuery = state.query.trim();
    const allPersonEntries = [];
    const matchedEntries = [];
    state.summary.episodes.forEach((ep) => {
      ep.sections.forEach((sec) => {
        sec.entries.forEach((entry) => {
          if (!entry.people.includes(current.id)) return;
          const item = { ep: ep.ep, section: sec.section, entry };
          allPersonEntries.push(item);
          if (matchesTerms(entry.text, terms)) {
            matchedEntries.push(item);
          }
        });
      });
    });

    if (!allPersonEntries.length) {
      detail.innerHTML = `
        <h3 style="margin:0 0 8px;">${escapeHtml(current.name)}</h3>
        <p class="empty-state" style="padding:18px 0;">当前已收录的期数中暂未提到「${escapeHtml(
          current.short
        )}」的情报，等后续期数补齐后会自动汇总到这里。</p>
      `;
      return;
    }

    if (!matchedEntries.length && rawQuery) {
      detail.innerHTML = `
        <h3 style="margin:0 0 8px;">${escapeHtml(current.name)}</h3>
        <div class="empty-state" style="padding:18px 0;">
          <p style="margin:0 0 12px;">
            「${escapeHtml(current.short)}」共有 <strong>${
        allPersonEntries.length
      }</strong> 条情报记录，但其中没有包含关键词「<strong>${escapeHtml(
        rawQuery
      )}</strong>」的内容。
          </p>
          <button class="action-btn secondary clear-person-query-btn" type="button">
            清空关键词「${escapeHtml(rawQuery)}」，只看 ${escapeHtml(current.short)} 的全部 ${
        allPersonEntries.length
      } 条记录
          </button>
        </div>
      `;
      return;
    }

    const headingText = rawQuery
      ? `关于 ${escapeHtml(current.name)} 包含「${escapeHtml(rawQuery)}」的记录（${
          matchedEntries.length
        } / 共 ${allPersonEntries.length} 条）`
      : `关于 ${escapeHtml(current.name)} 的全部记录（${matchedEntries.length} 条）`;

    const clearFilterBtn = rawQuery
      ? `<button class="action-btn secondary clear-person-query-btn" type="button" style="margin-left:10px;">
          不限关键词，看全部 ${allPersonEntries.length} 条
        </button>`
      : "";

    detail.innerHTML = `
      <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin-bottom:12px;">
        <h3 style="margin:0;">${headingText}</h3>
        ${clearFilterBtn}
      </div>
      <ul class="entry-list">
        ${matchedEntries
          .map(
            (m) => `
          <li class="entry-item">
            <span class="ep-badge" style="margin-right:6px;">第 ${m.ep} 回</span>
            <span style="font-size:12px;color:var(--ink-muted);margin-right:6px;">[${escapeHtml(
              m.section
            )}]</span>
            ${renderRichText(m.entry.text, terms)}
          </li>
        `
          )
          .join("")}
      </ul>
    `;
  }

  init();
})();
