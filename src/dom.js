// 與 Gemini Notebook（NotebookLM）頁面 DOM 打交道的工具函式。
// 頁面是 Angular + Material，class 名稱可能隨改版變動，所以這裡盡量用
// 「語意」來找元素：每張筆記本卡片都有一顆「⋮ 更多」按鈕，從按鈕往上找卡片。
(() => {
  const ROOT_ID = 'nbx-root';

  // 卡片的已知外殼（命中就直接用；沒命中再走通用推導）
  const KNOWN_CARD_SELECTORS = [
    'project-button',
    'mat-card',
    'tr',
    '[role="row"]',
    'mat-list-item',
    'li',
  ].join(',');

  const ICON_SELECTORS =
    'mat-icon, .material-icons, .material-symbols-outlined, .material-symbols-rounded, .google-symbols, [class*="material-symbols"]';

  const MORE_ICON_RE = /^(more_vert|more_horiz)$/;
  const MORE_LABEL_RE = /更多|選單|选单|動作|操作|more|menu|action|option/i;
  const DELETE_RE = /刪除|删除|delete/i;
  const CANCEL_RE = /取消|cancel|返回|back/i;

  /** 取得元素的文字（去掉 Material icon 的 ligature 文字） */
  function cleanText(el) {
    if (!el) return '';
    const clone = el.cloneNode(true);
    clone.querySelectorAll(ICON_SELECTORS).forEach((n) => n.remove());
    clone.querySelectorAll(`#${ROOT_ID}, .nbx-check`).forEach((n) => n.remove());
    return (clone.textContent || '').replace(/\s+/g, ' ').trim();
  }

  function iconText(el) {
    const icon = el.querySelector(ICON_SELECTORS);
    return icon ? (icon.textContent || '').trim() : '';
  }

  function isOurs(el) {
    return !!el.closest(`#${ROOT_ID}, .nbx-check`);
  }

  function isInChrome(el) {
    // 排除頁首、工具列、側欄、浮層（選單本身）裡的按鈕
    return !!el.closest(
      'header, [role="banner"], mat-toolbar, nav, .cdk-overlay-container, [role="dialog"], [role="menu"]'
    );
  }

  function isVisible(el) {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  function isMoreButton(btn) {
    if (isOurs(btn) || isInChrome(btn)) return false;
    const icon = iconText(btn);
    if (MORE_ICON_RE.test(icon)) return true;
    const label = `${btn.getAttribute('aria-label') || ''} ${btn.getAttribute('title') || ''}`;
    if (!label.trim()) return false;
    // aria-label 像「更多」「專案動作選單」，且按鈕本身沒有一般文字
    return MORE_LABEL_RE.test(label) && cleanText(btn).length === 0;
  }

  function countMoreButtons(el) {
    let n = 0;
    el.querySelectorAll('button').forEach((b) => {
      if (isMoreButton(b)) n += 1;
    });
    return n;
  }

  /** 由「更多」按鈕推導出它所屬的卡片元素 */
  function cardFromMoreButton(btn) {
    const known = btn.closest(KNOWN_CARD_SELECTORS);
    if (known && countMoreButtons(known) === 1) {
      // 若 known 只是卡片內部的小區塊，繼續往上找到最外層仍只含這顆按鈕的已知外殼
      let best = known;
      let p = known.parentElement ? known.parentElement.closest(KNOWN_CARD_SELECTORS) : null;
      while (p && countMoreButtons(p) === 1) {
        best = p;
        p = p.parentElement ? p.parentElement.closest(KNOWN_CARD_SELECTORS) : null;
      }
      return best;
    }

    // 通用推導：一路往上，直到父層含有多顆「更多」按鈕或尺寸過大
    let el = btn;
    const maxW = window.innerWidth * 0.9;
    while (el.parentElement && el.parentElement !== document.body) {
      const parent = el.parentElement;
      if (countMoreButtons(parent) !== 1) break;
      const r = parent.getBoundingClientRect();
      if (r.height > 480 || r.width > maxW) break;
      el = parent;
    }
    return el === btn ? null : el;
  }

  // ---- 2026/12 實測的 Gemini Notebook 結構 ----
  // 格狀：project-button > mat-card.project-button-card > a[href="/notebook/<id>"] + [data-testid=notebook-more-button]
  // 清單：project-table tr[role=row] > td > a.project-table-title[title][href] ... td > [data-testid=notebook-more-button]
  // 「精選筆記本」(.featured-projects-container) 是 Google 的範例，不可刪，排除。
  const EXCLUDE_SELECTOR = '.featured-projects-container';
  const MORE_HOST_SELECTOR = '[data-testid="notebook-more-button"]';
  const NOTEBOOK_LINK_RE = /\/notebook\/([\w-]+)/;

  function excluded(el) {
    return !!el.closest(EXCLUDE_SELECTOR);
  }

  /** 從卡片取得筆記本 ID（來自 /notebook/<id> 連結） */
  function cardId(card) {
    const a = card.querySelector('a[href*="/notebook/"]');
    const m = a && a.getAttribute('href').match(NOTEBOOK_LINK_RE);
    return m ? m[1] : null;
  }

  /** 找出目前頁面上所有可操作（有「更多」選單）的筆記本卡片 */
  function findCards() {
    const cards = [];
    const seen = new Set();
    const add = (el, moreBtn) => {
      if (!el || seen.has(el) || excluded(el)) return;
      seen.add(el);
      cards.push({ el, moreBtn, id: cardId(el) });
    };

    // 1) 已知結構：精準且快
    document.querySelectorAll(MORE_HOST_SELECTOR).forEach((host) => {
      const btn = host.querySelector('button') || host;
      add(host.closest('project-button, tr[role="row"], tr'), btn);
    });

    // 2) 退路：Google 改版後 testid 消失時，用「⋮」按鈕往上推導
    if (!cards.length) {
      document.querySelectorAll('button').forEach((btn) => {
        if (!isMoreButton(btn) || !isVisible(btn)) return;
        add(cardFromMoreButton(btn), btn);
      });
    }
    // 去掉被其他卡片包住的（避免巢狀重複）
    return cards.filter((c) => !cards.some((o) => o !== c && o.el.contains(c.el)));
  }

  /** 卡片標題 */
  function cardTitle(card) {
    const id = cardId(card);
    const candidates = [
      card.querySelector('.project-table-title[title]')?.getAttribute('title'),
      id && cleanText(document.getElementById(`project-${id}-title`)),
      cleanText(card.querySelector('[id$="-title"], .project-button-title, [class*="title" i]')),
      card.querySelector('a[title]')?.getAttribute('title'),
    ];
    const t = candidates.find((s) => s && s.trim());
    if (t) return t.trim().replace(/^\p{Extended_Pictographic}\s*/u, '').slice(0, 120);
    return cleanText(card).slice(0, 80) || '(未命名筆記本)';
  }

  /** 卡片副標（日期、來源數），用來分辨同名筆記本 */
  function cardSubtitle(card) {
    const id = cardId(card);
    const sub = id && cleanText(document.getElementById(`project-${id}-subtitle`));
    if (sub) return sub;
    if (card.tagName === 'TR') {
      // 清單欄位：標題 | 來源 | 建立時間 | … | 角色 | 動作
      return Array.from(card.children)
        .slice(1, 3)
        .map((td) => cleanText(td))
        .filter(Boolean)
        .join(' · ');
    }
    return '';
  }

  // ---- 建立時間 ----
  // 清單：td.created-time-column「2026年12月1日」；格狀：#project-<id>-subtitle「2026年12月1日 · 39 個來源」
  // 畫面只顯示到「日」，同一天的筆記本由呼叫端用原本順序決定先後。
  const DATE_PATTERNS = [
    /(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/, // 中文、日文
    /(\d{4})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일/, // 韓文
    /(\d{4})\s*[/.-]\s*(\d{1,2})\s*[/.-]\s*(\d{1,2})/, // 2026/12/20、2026-12-20、2026. 12. 20.
  ];

  /** 把畫面上的日期文字轉成時間戳（毫秒）；看不懂就回傳 null */
  function parseDate(text) {
    if (!text) return null;
    for (const re of DATE_PATTERNS) {
      const m = text.match(re);
      if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3]);
    }
    const t = Date.parse(text); // 英文等格式，例如「Dec 20, 2026」
    return Number.isNaN(t) ? null : t;
  }

  function cardCreatedTime(card) {
    let text = '';
    if (card.tagName === 'TR') {
      text = cleanText(card.querySelector('.created-time-column, .mat-column-createTime, .cdk-column-createTime'));
    }
    if (!text) {
      const id = cardId(card);
      text = cleanText(id && document.getElementById(`project-${id}-subtitle`)).split(/[·•|]/)[0];
    }
    return parseDate(text.trim());
  }

  /**
   * 依 sorted 的順序搬動卡片元素（同一個父元素內）。
   * 只搬元素本身，Angular 之後新增/移除項目仍能正常運作；順序已正確時不動 DOM。
   * 回傳是否有搬動。
   */
  function reorder(sorted) {
    const groups = new Map();
    for (const c of sorted) {
      const p = c.el.parentElement;
      if (!p) continue;
      if (!groups.has(p)) groups.set(p, []);
      groups.get(p).push(c.el);
    }
    let moved = false;
    for (const [parent, els] of groups) {
      const wanted = new Set(els);
      const current = Array.from(parent.children).filter((e) => wanted.has(e));
      if (current.length === els.length && current.every((e, i) => e === els[i])) continue;
      const anchor = current[current.length - 1].nextSibling;
      for (const el of els) parent.insertBefore(el, anchor);
      moved = true;
    }
    return moved;
  }

  /** 首頁的捲動容器（無限捲動，一次載入 25 個） */
  function scroller() {
    const known = document.querySelector('.welcome-page-container');
    if (known && known.scrollHeight > known.clientHeight) return known;
    const any = Array.from(document.querySelectorAll('main, main *, body > * *')).find(
      (e) => e.scrollHeight > e.clientHeight + 50 && /auto|scroll/.test(getComputedStyle(e).overflowY)
    );
    return any || document.scrollingElement;
  }

  /** 一直往下捲，直到不再載入新的筆記本（或逾時），回傳數量 */
  async function loadAll({ onProgress, timeout = 90000, isAborted = () => false } = {}) {
    const sc = scroller();
    const startTop = sc.scrollTop;
    const t0 = performance.now();
    let last = findCards().length;
    let stable = 0;
    while (stable < 3 && performance.now() - t0 < timeout && !isAborted()) {
      // 已在最底部時再設一次 scrollTop 不會觸發捲動事件／IntersectionObserver，
      // 所以每輪先往上退一點再捲到底，確保網站偵測到「捲到底」。
      sc.scrollTop = Math.max(0, sc.scrollHeight - sc.clientHeight - 400);
      await sleep(120);
      sc.scrollTop = sc.scrollHeight;
      await sleep(700);
      const n = findCards().length;
      onProgress?.(n);
      if (n === last) stable += 1;
      else stable = 0;
      last = n;
    }
    sc.scrollTop = startTop;
    return last;
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  /** 輪詢直到 fn() 回傳 truthy 值或逾時 */
  async function waitFor(fn, timeout = 4000, interval = 80) {
    const start = performance.now();
    while (performance.now() - start < timeout) {
      const v = fn();
      if (v) return v;
      await sleep(interval);
    }
    return null;
  }

  function overlayRoots() {
    const roots = Array.from(document.querySelectorAll('.cdk-overlay-container'));
    return roots.length ? roots : [document.body];
  }

  /** 已開啟選單中的「刪除」項目 */
  function findDeleteMenuItem() {
    for (const root of overlayRoots()) {
      const items = root.querySelectorAll('[role="menuitem"], .mat-mdc-menu-item, .mat-menu-item, button');
      for (const it of items) {
        if (isOurs(it) || !isVisible(it)) continue;
        const text = `${cleanText(it)} ${it.getAttribute('aria-label') || ''}`;
        if (DELETE_RE.test(text) && !CANCEL_RE.test(text)) return it;
        // 有些選單項目只有 icon「delete」
        if (!cleanText(it) && iconText(it) === 'delete') return it;
      }
    }
    return null;
  }

  /** 確認對話框裡的「刪除」按鈕 */
  function findConfirmButton() {
    const dialogs = document.querySelectorAll(
      'mat-dialog-container, [role="dialog"], [role="alertdialog"], .mat-mdc-dialog-container'
    );
    for (const d of dialogs) {
      if (isOurs(d) || !isVisible(d)) continue;
      const buttons = Array.from(d.querySelectorAll('button')).filter(isVisible);
      const hit = buttons.find((b) => {
        const t = `${cleanText(b)} ${b.getAttribute('aria-label') || ''}`;
        return DELETE_RE.test(t) && !CANCEL_RE.test(t);
      });
      if (hit) return hit;
    }
    return null;
  }

  function pressEscape() {
    const opts = { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true };
    document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', opts));
    document.dispatchEvent(new KeyboardEvent('keydown', opts));
    // 點 backdrop 也能關掉 Material 選單
    document.querySelectorAll('.cdk-overlay-backdrop').forEach((b) => b.click());
  }

  window.NBX_DOM = {
    ROOT_ID,
    cleanText,
    findCards,
    cardTitle,
    cardId,
    cardSubtitle,
    cardCreatedTime,
    parseDate,
    reorder,
    loadAll,
    waitFor,
    sleep,
    findDeleteMenuItem,
    findConfirmButton,
    pressEscape,
    isOurs,
  };
})();
