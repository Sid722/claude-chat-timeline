// Claude Chat Timeline: lists your messages in a side panel; click one to jump to it.
// You can cross out entries you don't need, and optionally hide them.
//
// claude.ai unloads messages that are far off-screen in long chats, so this script
// remembers every message it has seen (per chat) instead of only listing what is
// currently on the page. Clicking an unloaded entry scrolls until it loads again.
//
// Runs entirely in your browser. Nothing is sent anywhere.
(() => {
  const SELECTORS = ['[data-testid="user-message"]', '.font-user-message'];
  const MAX_LEN = 90;
  const MAX_STORED_TEXT = 2000;
  const CROSSED_KEY = 'cct-crossed';
  const CACHE_KEY = 'cct-cache';
  const MAX_CACHED_CHATS = 30;

  let panel, list, search, toggleBtn, hideCrossedBtn;
  let hideCrossed = false;
  let entries = [];        // remembered messages for the current chat: [{ id, text }]
  let currentChat = null;
  let lastSignature = '';

  // ---------- storage ----------
  function readStore(key, fallback) {
    try {
      const v = localStorage.getItem(key);
      return v === null ? fallback : JSON.parse(v);
    } catch (e) { return fallback; }
  }
  function writeStore(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
  }

  function chatKey() { return location.pathname; }

  function getCrossed() {
    const all = readStore(CROSSED_KEY, {});
    return new Set(all[chatKey()] || []);
  }
  function setCrossed(set) {
    const all = readStore(CROSSED_KEY, {});
    if (set.size) all[chatKey()] = Array.from(set);
    else delete all[chatKey()];
    writeStore(CROSSED_KEY, all);
  }

  function loadCache() {
    const all = readStore(CACHE_KEY, {});
    const c = all[chatKey()];
    return c && Array.isArray(c.entries) ? c.entries : [];
  }
  function saveCache() {
    const all = readStore(CACHE_KEY, {});
    all[chatKey()] = { t: Date.now(), entries };
    const keys = Object.keys(all);
    if (keys.length > MAX_CACHED_CHATS) {
      keys.sort((a, b) => (all[a].t || 0) - (all[b].t || 0));
      for (const k of keys.slice(0, keys.length - MAX_CACHED_CHATS)) delete all[k];
    }
    writeStore(CACHE_KEY, all);
  }

  // ---------- messages ----------
  function normalize(text) { return text.replace(/\s+/g, ' ').trim(); }

  // Stable id for a message, based on its text (survives reloads).
  function messageId(text) {
    let h = 5381;
    for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
    return 'm' + (h >>> 0).toString(36) + '_' + text.length;
  }

  function findUserMessages() {
    for (const sel of SELECTORS) {
      const nodes = document.querySelectorAll(sel);
      if (nodes.length) return Array.from(nodes);
    }
    return [];
  }

  // Messages currently on the page, in order, with ids. Repeated identical
  // messages get a #n suffix so each keeps its own entry.
  function domMessages() {
    const seen = {};
    return findUserMessages().map(el => {
      const text = normalize(el.textContent);
      let id = messageId(text);
      const n = seen[id] || 0;
      seen[id] = n + 1;
      if (n) id += '#' + n;
      return { el, id, text };
    });
  }

  function positions() {
    const p = new Map();
    entries.forEach((e, i) => p.set(e.id, i));
    return p;
  }

  // Merge what's on the page into the remembered list without losing entries
  // that claude.ai has unloaded.
  function merge(dom) {
    let p = positions();

    // 1. Add new messages next to their neighbours on the page.
    dom.forEach((m, i) => {
      if (p.has(m.id)) {
        entries[p.get(m.id)].text = m.text.slice(0, MAX_STORED_TEXT);
        return;
      }
      let at;
      if (i > 0) {
        at = p.get(dom[i - 1].id) + 1; // previous one is always known by now
      } else {
        let next = -1;
        for (let j = 1; j < dom.length; j++) {
          if (p.has(dom[j].id)) { next = p.get(dom[j].id); break; }
        }
        at = next >= 0 ? next : entries.length;
      }
      entries.splice(at, 0, { id: m.id, text: m.text.slice(0, MAX_STORED_TEXT) });
      p = positions();
    });

    // 2. Drop stale entries (e.g. a message you edited): anything remembered
    //    between two messages that sit right next to each other on the page.
    for (let i = 0; i + 1 < dom.length; i++) {
      const a = p.get(dom[i].id);
      const b = p.get(dom[i + 1].id);
      if (b > a + 1) {
        entries.splice(a + 1, b - a - 1);
        p = positions();
      }
    }
  }

  function shorten(text) {
    return text.length > MAX_LEN ? text.slice(0, MAX_LEN - 1) + '…' : text;
  }

  // ---------- scrolling ----------
  // claude.ai scrolls the conversation inside its own container, not the window.
  function findScrollContainer(el) {
    let node = el && el.parentElement;
    while (node && node !== document.body) {
      const oy = getComputedStyle(node).overflowY;
      if ((oy === 'auto' || oy === 'scroll' || oy === 'overlay') &&
          node.scrollHeight > node.clientHeight + 1) return node;
      node = node.parentElement;
    }
    return null;
  }

  function scrollToBottom() {
    const msgs = findUserMessages();
    const container = findScrollContainer(msgs[msgs.length - 1]);
    if (container) {
      container.scrollTo({ top: container.scrollHeight, behavior: 'smooth' });
    } else {
      const root = document.scrollingElement || document.documentElement;
      window.scrollTo({ top: root.scrollHeight, behavior: 'smooth' });
    }
  }

  function flash(el) {
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    el.classList.remove('cct-flash');
    void el.offsetWidth; // restart animation
    el.classList.add('cct-flash');
  }

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  let jumpToken = 0;

  // Jump to an entry. If claude.ai has unloaded it, scroll toward it until it loads.
  async function jumpToEntry(id) {
    const token = ++jumpToken;
    const target = entries.findIndex(e => e.id === id);
    for (let tries = 0; tries < 60 && token === jumpToken; tries++) {
      const dom = domMessages();
      const hit = dom.find(m => m.id === id);
      if (hit) { flash(hit.el); return; }
      if (!dom.length) return;

      const firstIdx = entries.findIndex(e => e.id === dom[0].id);
      const dir = firstIdx === -1 || target < firstIdx ? -1 : 1;
      const container = findScrollContainer(dom[0].el);
      const step = (container ? container.clientHeight : window.innerHeight) * 0.9 * dir;
      if (container) container.scrollBy(0, step);
      else window.scrollBy(0, step);
      await sleep(250);
    }
  }

  // ---------- panel ----------
  function buildPanel() {
    panel = document.createElement('div');
    panel.id = 'cct-panel';

    const header = document.createElement('div');
    header.id = 'cct-header';
    const title = document.createElement('span');
    title.textContent = 'Chat timeline';

    const actions = document.createElement('div');
    actions.id = 'cct-actions';

    hideCrossedBtn = document.createElement('button');
    hideCrossedBtn.id = 'cct-hide-crossed';
    hideCrossedBtn.onclick = () => {
      hideCrossed = !hideCrossed;
      writeStore('cct-hide-crossed', hideCrossed);
      updateHideCrossedLabel();
      applyFilter();
    };

    const bottomBtn = document.createElement('button');
    bottomBtn.id = 'cct-bottom';
    bottomBtn.title = 'Jump to the bottom of the chat';
    bottomBtn.textContent = '↓';
    bottomBtn.onclick = () => { jumpToken++; scrollToBottom(); };

    const hide = document.createElement('button');
    hide.id = 'cct-hide';
    hide.title = 'Hide timeline';
    hide.textContent = '×';
    hide.onclick = () => setOpen(false);

    actions.append(hideCrossedBtn, bottomBtn, hide);
    header.append(title, actions);

    search = document.createElement('input');
    search.id = 'cct-search';
    search.type = 'text';
    search.placeholder = 'Filter questions…';
    search.oninput = applyFilter;

    list = document.createElement('ol');
    list.id = 'cct-list';

    panel.append(header, search, list);
    document.body.appendChild(panel);

    toggleBtn = document.createElement('button');
    toggleBtn.id = 'cct-toggle';
    toggleBtn.title = 'Show chat timeline';
    toggleBtn.textContent = '☰';
    toggleBtn.onclick = () => setOpen(true);
    document.body.appendChild(toggleBtn);

    hideCrossed = readStore('cct-hide-crossed', false) === true;
    updateHideCrossedLabel();
    setOpen(readStore('cct-open', true) !== false);
  }

  function updateHideCrossedLabel() {
    hideCrossedBtn.textContent = hideCrossed ? 'Show crossed' : 'Hide crossed';
    hideCrossedBtn.title = hideCrossed
      ? 'Show crossed-out entries again'
      : 'Hide entries you have crossed out';
  }

  function setOpen(open) {
    panel.style.display = open ? 'flex' : 'none';
    toggleBtn.style.display = open ? 'none' : 'block';
    writeStore('cct-open', open);
  }

  function applyFilter() {
    const q = search.value.toLowerCase();
    let crossedCount = 0;
    for (const li of list.children) {
      if (li.classList.contains('cct-empty')) continue;
      const isCrossed = li.classList.contains('cct-crossed');
      if (isCrossed) crossedCount++;
      const matches = li.dataset.full.includes(q);
      li.style.display = matches && !(hideCrossed && isCrossed) ? '' : 'none';
    }
    hideCrossedBtn.style.visibility = crossedCount ? 'visible' : 'hidden';
  }

  function toggleCrossed(li, id) {
    const crossed = getCrossed();
    if (crossed.has(id)) crossed.delete(id);
    else crossed.add(id);
    setCrossed(crossed);
    const nowCrossed = crossed.has(id);
    li.classList.toggle('cct-crossed', nowCrossed);
    const btn = li.querySelector('.cct-x');
    btn.textContent = nowCrossed ? '↺' : '✕';
    btn.title = nowCrossed ? 'Restore this entry' : 'Cross out this entry';
    applyFilter();
  }

  function render() {
    list.innerHTML = '';
    if (!entries.length) {
      const empty = document.createElement('li');
      empty.className = 'cct-empty';
      empty.dataset.full = '';
      empty.textContent = 'No messages found yet.';
      list.appendChild(empty);
      applyFilter();
      return;
    }

    const crossed = getCrossed();
    entries.forEach((entry, i) => {
      const isCrossed = crossed.has(entry.id);

      const li = document.createElement('li');
      li.dataset.full = entry.text.toLowerCase();
      li.title = entry.text.slice(0, 400);
      if (isCrossed) li.classList.add('cct-crossed');

      const num = document.createElement('span');
      num.className = 'cct-num';
      num.textContent = i + 1;

      const txt = document.createElement('span');
      txt.className = 'cct-text';
      txt.textContent = shorten(entry.text) || '(attachment)';

      const x = document.createElement('button');
      x.className = 'cct-x';
      x.textContent = isCrossed ? '↺' : '✕';
      x.title = isCrossed ? 'Restore this entry' : 'Cross out this entry';
      x.onclick = (e) => {
        e.stopPropagation();
        toggleCrossed(li, entry.id);
      };

      li.append(num, txt, x);
      li.onclick = () => jumpToEntry(entry.id);
      list.appendChild(li);
    });
    applyFilter();
  }

  function refresh() {
    if (!panel) return;
    const key = chatKey();
    if (key !== currentChat) {
      currentChat = key;
      entries = loadCache();
      lastSignature = '';
    }
    const dom = domMessages();
    const signature = key + '|' + dom.map(m => m.id).join(',');
    if (signature === lastSignature) return;
    lastSignature = signature;

    if (dom.length) {
      merge(dom);
      saveCache();
    }
    render();
  }

  // Throttle (not debounce): while you scroll, claude.ai keeps loading and
  // unloading messages, so refresh regularly instead of waiting for it to stop,
  // or messages that flash by would never be recorded.
  let timer = null;
  const observer = new MutationObserver(() => {
    if (timer) return;
    timer = setTimeout(() => { timer = null; refresh(); }, 150);
  });

  buildPanel();
  refresh();
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });
})();
