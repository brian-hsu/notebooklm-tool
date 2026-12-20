// Notebook Toolkit：首頁批次選取／批次刪除
(() => {
  const D = window.NBX_DOM;
  if (!D || window.__nbxLoaded) return;
  window.__nbxLoaded = true;

  const state = {
    selecting: false,
    busy: false, // 刪除中：放行程式觸發的點擊
    loading: false, // 全選前自動捲動載入中
    selected: new Set(), // 存筆記本 key（ID；抓不到 ID 時用元素），切換格狀／清單也不會遺失
    lastClicked: null, // key
    cards: [], // 最近一次掃描結果 [{el, moreBtn, id}]
    loadingCount: 0,
    abort: false,
    sort: 'default', // default | created-desc | created-asc
    baseOrder: new Map(), // key -> 網站原本的順序（用來還原、以及同一天的先後）
    sortReadyFor: null, // 已為哪個網址「載入全部 + 排序」過
  };

  const SORT_STORAGE_KEY = 'nbx:sort';
  const SORTS = {
    default: { label: '網站預設順序', short: '排序' },
    'created-desc': { label: '建立時間：新 → 舊', short: '建立時間 ↓' },
    'created-asc': { label: '建立時間：舊 → 新', short: '建立時間 ↑' },
  };
  try {
    const saved = localStorage.getItem(SORT_STORAGE_KEY);
    if (saved && SORTS[saved]) state.sort = saved;
  } catch {
    /* localStorage 不可用時就用預設 */
  }

  const keyOf = (c) => c.id || c.el;

  // ---------- 頁面判斷 ----------
  const isHomePage = () => !/^\/notebook\//.test(location.pathname);

  // ---------- DOM 建構小工具（頁面啟用 Trusted Types，不能用 innerHTML） ----------
  function h(tag, attrs = {}, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style') el.style.cssText = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const c of children.flat()) {
      if (c == null || c === false) continue;
      el.append(c instanceof Node ? c : String(c));
    }
    return el;
  }

  // ---------- 浮動工具列 ----------
  const countEl = h('span', { class: 'nbx-count' }, '已選 0 個');
  const deleteBtn = h('button', { class: 'nbx-btn nbx-danger', 'data-act': 'delete', disabled: true }, '刪除');
  const bar = h(
    'div',
    { class: 'nbx-bar', role: 'toolbar', 'aria-label': '筆記本批次操作' },
    h(
      'button',
      { class: 'nbx-btn nbx-toggle', 'data-act': 'toggle', title: '批次選取筆記本 (Esc 離開)' },
      h('span', { class: 'nbx-ico' }, '☑'),
      h('span', {}, '批次選取')
    ),
    h(
      'div',
      { class: 'nbx-actions' },
      countEl,
      h('button', { class: 'nbx-btn', 'data-act': 'all', title: '自動載入並選取全部筆記本' }, '全選'),
      h('button', { class: 'nbx-btn', 'data-act': 'none' }, '清除'),
      deleteBtn,
      h('button', { class: 'nbx-btn', 'data-act': 'done' }, '完成')
    )
  );
  // 排序按鈕 + 選單
  const sortLabel = h('span', {}, SORTS[state.sort].short);
  const sortBtn = h(
    'button',
    { class: 'nbx-btn nbx-sort-btn', 'data-act': 'sort', title: '排序筆記本', 'aria-haspopup': 'menu' },
    h('span', { class: 'nbx-ico' }, '⇅'),
    sortLabel
  );
  const sortMenu = h(
    'div',
    { class: 'nbx-menu', role: 'menu', hidden: true },
    Object.entries(SORTS).map(([mode, s]) =>
      h('button', { class: 'nbx-menu-item', role: 'menuitemradio', 'data-sort': mode }, s.label)
    )
  );
  const sortWrap = h('div', { class: 'nbx-sort' }, sortBtn, sortMenu);
  bar.append(h('span', { class: 'nbx-sep' }), sortWrap);

  const modalBody = h('div', { class: 'nbx-modal-body' });
  const modalFoot = h('div', { class: 'nbx-modal-foot' });
  const modalWrap = h(
    'div',
    { class: 'nbx-modal-wrap', hidden: true },
    h('div', { class: 'nbx-modal', role: 'dialog', 'aria-modal': 'true' }, modalBody, modalFoot)
  );
  const root = h('div', { id: D.ROOT_ID }, bar, modalWrap);

  bar.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (!act) return;
    if (act === 'toggle') setSelecting(true);
    else if (act === 'done') setSelecting(false);
    else if (act === 'all') selectAll();
    else if (act === 'none') clearSelection();
    else if (act === 'delete') confirmDelete();
    else if (act === 'sort') toggleSortMenu();
  });

  sortMenu.addEventListener('click', (e) => {
    const mode = e.target.closest('[data-sort]')?.dataset.sort;
    if (!mode) return;
    toggleSortMenu(false);
    setSort(mode);
  });
  window.addEventListener('click', (e) => {
    if (!sortMenu.hidden && !sortWrap.contains(e.target)) toggleSortMenu(false);
  });

  function mount() {
    if (!document.body.contains(root)) document.body.appendChild(root);
  }

  // ---------- 卡片裝飾 ----------
  function decorate() {
    if (state.busy) return;
    state.cards = D.findCards();

    // 已從畫面消失的選取項目移除（列表暫時是空的時候不動，避免切換檢視時清空選取）
    if (state.cards.length) {
      const live = new Set(state.cards.map(keyOf));
      for (const k of state.selected) if (!live.has(k)) state.selected.delete(k);
    }

    for (const card of state.cards) {
      const { el } = card;
      el.classList.toggle('nbx-card', state.selecting);
      el.classList.toggle('nbx-selected', state.selecting && state.selected.has(keyOf(card)));
      const host =
        el.tagName === 'TR' ? el.firstElementChild || el : el.querySelector(':scope > mat-card') || el;
      let check = host.querySelector(':scope > .nbx-check');
      if (state.selecting) {
        if (!check) {
          check = document.createElement('div');
          check.className = 'nbx-check';
          check.setAttribute('aria-hidden', 'true');
          host.prepend(check);
        }
        if (getComputedStyle(host).position === 'static') host.classList.add('nbx-rel');
      } else if (check) {
        check.remove();
        host.classList.remove('nbx-rel');
      }
    }
    updateBar();
  }

  function cleanupDecorations() {
    document.querySelectorAll('.nbx-check').forEach((n) => n.remove());
    document.querySelectorAll('.nbx-card, .nbx-selected, .nbx-rel').forEach((n) =>
      n.classList.remove('nbx-card', 'nbx-selected', 'nbx-rel')
    );
  }

  function updateBar() {
    const home = isHomePage();
    root.classList.toggle('nbx-hidden', !home);
    bar.classList.toggle('nbx-on', state.selecting);
    const n = state.selected.size;
    countEl.textContent = state.loading
      ? `載入中… ${state.loadingCount} 個`
      : `已選 ${n} / ${state.cards.length} 個`;
    deleteBtn.disabled = n === 0 || state.busy;
    deleteBtn.textContent = n ? `刪除 (${n})` : '刪除';
  }

  function setSelecting(on) {
    state.selecting = on;
    if (!on) {
      state.selected.clear();
      state.lastClicked = null;
      cleanupDecorations();
    }
    decorate();
  }

  function toggleCard(card, value) {
    const k = keyOf(card);
    const v = value ?? !state.selected.has(k);
    if (v) state.selected.add(k);
    else state.selected.delete(k);
    card.el.classList.toggle('nbx-selected', v);
  }

  // 首頁是無限捲動：全選前先把所有筆記本載進來
  async function selectAll() {
    if (state.loading) return;
    state.loading = true;
    state.loadingCount = state.cards.length;
    bar.classList.add('nbx-loading');
    updateBar();
    await D.loadAll({
      onProgress: (n) => {
        state.loadingCount = n;
        updateBar();
      },
      isAborted: () => !state.selecting,
    });
    state.loading = false;
    bar.classList.remove('nbx-loading');
    if (!state.selecting) return;
    if (state.sort !== 'default') {
      state.sortReadyFor = location.href; // 已全部載入，順便排好
      applySort();
    }
    decorate();
    state.cards.forEach((c) => toggleCard(c, true));
    updateBar();
  }

  function clearSelection() {
    state.selected.clear();
    state.lastClicked = null;
    decorate();
  }

  // ---------- 排序 ----------
  function toggleSortMenu(open = sortMenu.hidden) {
    sortMenu.hidden = !open;
    sortBtn.setAttribute('aria-expanded', String(open));
    sortMenu.querySelectorAll('[data-sort]').forEach((b) => {
      b.setAttribute('aria-checked', String(b.dataset.sort === state.sort));
    });
  }

  /** 記錄網站原本的順序：預設排序時每次重記；已排序時只補記新出現的項目 */
  function recordBaseOrder(cards) {
    if (state.sort === 'default') state.baseOrder.clear();
    for (const c of cards) {
      const k = keyOf(c);
      if (!state.baseOrder.has(k)) state.baseOrder.set(k, state.baseOrder.size);
    }
  }

  function sortedCards(cards, mode) {
    const base = (c) => state.baseOrder.get(keyOf(c)) ?? Infinity;
    if (mode === 'default') return [...cards].sort((a, b) => base(a) - base(b));
    const dir = mode === 'created-asc' ? 1 : -1;
    const rows = cards.map((c) => ({ c, t: D.cardCreatedTime(c.el), b: base(c) }));
    rows.sort((x, y) => {
      if (x.t == null || y.t == null) {
        if (x.t == null && y.t == null) return x.b - y.b;
        return x.t == null ? 1 : -1; // 看不懂日期的放最後
      }
      return (x.t - y.t) * dir || x.b - y.b; // 同一天：維持網站原本順序
    });
    return rows.map((r) => r.c);
  }

  /** 依目前的排序方式重排畫面上的卡片 */
  function applySort() {
    if (state.busy || state.loading || !isHomePage()) return;
    const cards = D.findCards();
    if (!cards.length) return;
    recordBaseOrder(cards);
    if (state.sort === 'default') return;
    D.reorder(sortedCards(cards, state.sort));
  }

  /** 首頁一次只載入 25 個：排序前先載入全部，才不會只排到一部分 */
  async function ensureSortedAll() {
    if (state.loading || state.busy) return;
    state.sortReadyFor = location.href;
    state.loading = true;
    state.loadingCount = D.findCards().length;
    bar.classList.add('nbx-loading');
    sortLabel.textContent = '載入中…';
    updateBar();
    recordBaseOrder(D.findCards()); // 先記下載入前的原始順序
    await D.loadAll({
      onProgress: (n) => {
        state.loadingCount = n;
        recordBaseOrder(D.findCards());
        sortLabel.textContent = `載入中… ${n}`;
        updateBar();
      },
    });
    state.loading = false;
    bar.classList.remove('nbx-loading');
    sortLabel.textContent = SORTS[state.sort].short;
    applySort();
    decorate();
  }

  function setSort(mode) {
    if (!SORTS[mode] || state.loading) return;
    const prev = state.sort;
    state.sort = mode;
    try {
      localStorage.setItem(SORT_STORAGE_KEY, mode);
    } catch {
      /* 忽略 */
    }
    sortLabel.textContent = SORTS[mode].short;
    sortBtn.classList.toggle('nbx-active', mode !== 'default');
    if (mode === 'default') {
      // 還原成網站原本的順序
      if (prev !== 'default') D.reorder(sortedCards(D.findCards(), 'default'));
      state.sortReadyFor = null;
      decorate();
    } else if (state.sortReadyFor === location.href) {
      applySort();
      decorate();
    } else {
      ensureSortedAll();
    }
  }

  // ---------- 攔截卡片點擊（選取模式下不要打開筆記本） ----------
  function cardOf(target) {
    return state.cards.find((c) => c.el.contains(target)) || null;
  }

  function onClickCapture(e) {
    if (!state.selecting || state.busy || !isHomePage()) return;
    if (D.isOurs(e.target) && !e.target.closest('.nbx-check')) return;
    const card = cardOf(e.target);
    if (!card) return;
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
    if (e.type !== 'click') return;

    const k = keyOf(card);
    if (e.shiftKey && state.lastClicked && state.lastClicked !== k) {
      const keys = state.cards.map(keyOf);
      const a = keys.indexOf(state.lastClicked);
      const b = keys.indexOf(k);
      if (a !== -1 && b !== -1) {
        const [s, t] = a < b ? [a, b] : [b, a];
        const value = !state.selected.has(k) || state.selected.has(state.lastClicked);
        for (let i = s; i <= t; i++) toggleCard(state.cards[i], value);
      }
    } else {
      toggleCard(card);
    }
    state.lastClicked = k;
    updateBar();
  }
  // 在 window capture 階段攔截，先於 Angular 綁在卡片上的事件
  ['click', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'auxclick'].forEach((t) =>
    window.addEventListener(t, onClickCapture, true)
  );

  window.addEventListener(
    'keydown',
    (e) => {
      if (!state.selecting || state.busy || !isHomePage()) return;
      if (e.target.closest?.('input, textarea, [contenteditable="true"]')) return;
      if (!modalWrap.hidden) {
        if (e.key === 'Escape') closeModal();
        return;
      }
      if (e.key === 'Escape') {
        setSelecting(false);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        selectAll();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (state.selected.size) {
          e.preventDefault();
          confirmDelete();
        }
      }
    },
    true
  );

  // ---------- 對話框 ----------
  function openModal(content, buttons) {
    modalBody.replaceChildren(...content.flat().filter(Boolean));
    modalFoot.replaceChildren(
      ...buttons.map((b) => h('button', { class: `nbx-btn ${b.cls || ''}`, onclick: b.onClick }, b.label))
    );
    modalWrap.hidden = false;
    modalFoot.lastElementChild?.focus();
  }
  function closeModal() {
    modalWrap.hidden = true;
  }

  function listEl(rows, max = 12) {
    return h(
      'ul',
      { class: 'nbx-list' },
      rows.slice(0, max).map((r) => h('li', {}, r.title, r.sub ? h('span', { class: 'nbx-muted' }, `　${r.sub}`) : null)),
      rows.length > max ? h('li', { class: 'nbx-muted' }, `…以及其他 ${rows.length - max} 個`) : null
    );
  }

  function confirmDelete() {
    if (!state.selected.size || state.busy) return;
    const targets = state.cards.filter((c) => state.selected.has(keyOf(c)));
    if (!targets.length) return;
    const titles = targets.map((c) => D.cardTitle(c.el));
    const subs = targets.map((c) => D.cardSubtitle(c.el));
    openModal(
      [
        h('h2', {}, `刪除 ${targets.length} 個筆記本？`),
        h('p', {}, '以下筆記本及其來源、筆記會被', h('strong', {}, '永久刪除，無法復原'), '。'),
        listEl(titles.map((title, i) => ({ title, sub: subs[i] }))),
      ],
      [
        { label: '取消', onClick: closeModal },
        {
          label: `永久刪除 ${targets.length} 個`,
          cls: 'nbx-danger nbx-solid',
          onClick: () => runDelete(targets.map((c, i) => ({ ...c, title: titles[i] }))),
        },
      ]
    );
  }

  // ---------- 刪除流程（模擬使用者操作：⋮ → 刪除 → 確認） ----------
  async function deleteOne(item) {
    // Angular 重繪後元素可能被替換：用筆記本 ID（沒有才用標題）重新找
    const match = (c) => (item.id ? c.id === item.id : D.cardTitle(c.el) === item.title);
    let card = item.el.isConnected && item.moreBtn.isConnected ? item : D.findCards().find(match);
    if (!card) throw new Error('找不到這個筆記本（可能已被刪除或不在目前列表）');
    const moreBtn = card.moreBtn;

    moreBtn.scrollIntoView({ block: 'center' });
    await D.sleep(80);
    moreBtn.click();

    const menuItem = await D.waitFor(D.findDeleteMenuItem, 3000);
    if (!menuItem) throw new Error('選單中沒有「刪除」（可能是共用給你的筆記本）');
    menuItem.click();

    const confirmBtn = await D.waitFor(D.findConfirmButton, 4000);
    if (!confirmBtn) throw new Error('沒有出現確認對話框');
    confirmBtn.click();

    const gone = await D.waitFor(
      () => (item.id ? !D.findCards().some(match) : !card.el.isConnected),
      15000,
      150
    );
    if (!gone) throw new Error('等待刪除逾時');
    // 等對話框關閉、列表穩定
    await D.waitFor(() => !D.findConfirmButton(), 3000);
    await D.sleep(250);
  }

  async function runDelete(items) {
    state.busy = true;
    state.abort = false;
    updateBar();
    const ok = [];
    const failed = [];

    const render = (i, title) =>
      openModal(
        [
          h('h2', {}, `正在刪除… ${i} / ${items.length}`),
          h('div', { class: 'nbx-progress' }, h('div', { style: `width:${(i / items.length) * 100}%` })),
          h('p', { class: 'nbx-muted' }, title || ''),
          h('p', { class: 'nbx-muted' }, '請勿操作頁面，完成前也不要切換分頁。'),
        ],
        [{ label: '停止', onClick: () => (state.abort = true) }]
      );

    for (let i = 0; i < items.length; i++) {
      if (state.abort) break;
      render(i, items[i].title);
      try {
        await deleteOne(items[i]);
        ok.push(items[i].title);
      } catch (err) {
        failed.push({ title: items[i].title, reason: err.message });
        D.pressEscape();
        await D.sleep(400);
      }
    }

    state.busy = false;
    state.selected.clear();
    state.lastClicked = null;
    const skipped = items.length - ok.length - failed.length;
    openModal(
      [
        h('h2', {}, failed.length ? '刪除完成（部分失敗）' : '刪除完成'),
        h(
          'p',
          {},
          `成功 ${ok.length} 個` +
            (failed.length ? `，失敗 ${failed.length} 個` : '') +
            (skipped ? `，未處理 ${skipped} 個（已停止）` : '') +
            '。'
        ),
        failed.length
          ? h(
              'ul',
              { class: 'nbx-list' },
              failed.map((f) => h('li', {}, f.title, h('br'), h('span', { class: 'nbx-muted' }, f.reason)))
            )
          : null,
      ],
      [{ label: '好', cls: 'nbx-solid', onClick: closeModal }]
    );
    decorate();
  }

  // ---------- 監看 SPA 變化 ----------
  let timer = null;
  const schedule = () => {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      mount();
      if (state.sort !== 'default' && isHomePage() && !state.busy && !state.loading) {
        if (state.sortReadyFor !== location.href && D.findCards().length) ensureSortedAll();
        else applySort();
      } else if (state.sort === 'default') {
        applySort(); // 只記錄原始順序
      }
      if (!isHomePage() && state.selecting) setSelecting(false);
      else if (state.selecting) decorate();
      else updateBar();
    }, 200);
  };
  new MutationObserver((muts) => {
    if (muts.every((m) => D.isOurs(m.target))) return;
    schedule();
  }).observe(document.body, { childList: true, subtree: true });

  let lastHref = location.href;
  setInterval(() => {
    if (location.href !== lastHref) {
      lastHref = location.href;
      schedule();
    }
  }, 500);

  mount();
  sortBtn.classList.toggle('nbx-active', state.sort !== 'default');
  decorate();
  schedule();

  // 方便在 DevTools 除錯：window.__nbx.scan()
  window.__nbx = {
    scan: () =>
      D.findCards().map((c) => ({ id: c.id, title: D.cardTitle(c.el), sub: D.cardSubtitle(c.el), el: c.el })),
    state,
  };
})();
