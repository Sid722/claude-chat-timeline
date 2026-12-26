// Claude Chat Timeline: lists your messages in a side panel; click one to jump to it.
// You can cross out entries you don't need, and optionally hide them.
// Runs entirely in your browser. Nothing is sent anywhere.
(() => {
  const SELECTORS = ['[data-testid="user-message"]', '.font-user-message'];
  const MAX_LEN = 90;
  const STORE_KEY = 'cct-crossed';
  let panel, list, search, toggleBtn, hideCrossedBtn;
  let lastSignature = '';
  let hideCrossed = false;

  // ---------- storage helpers ----------
  function readStore(key, fallback) {
    try {
      const v = localStorage.getItem(key);
      return v === null ? fallback : JSON.parse(v);
    } catch (e) { return fallback; }
  }
  function writeStore(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
  }

  // Each chat has its own set of crossed-out entries, keyed by the chat's URL.
  function chatKey() { return location.pathname; }

  function getCrossed() {
    const all = readStore(STORE_KEY, {});
    return new Set(all[chatKey()] || []);
  }
  function setCrossed(set) {
    const all = readStore(STORE_KEY, {});
    if (set.size) all[chatKey()] = Array.from(set);
    else delete all[chatKey()];
    writeStore(STORE_KEY, all);
  }

  // Stable id for a message, based on its text (survives reloads).
  function messageId(text) {
    let h = 5381;
    const s = text.replace(/\s+/g, ' ').trim();
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
    return 'm' + (h >>> 0).toString(36) + '_' + s.length;
  }

  // ---------- DOM helpers ----------
  function findUserMessages() {
    for (const sel of SELECTORS) {
      const nodes = document.querySelectorAll(sel);
      if (nodes.length) return Array.from(nodes);
    }
    return [];
  }

  function shorten(text) {
    const clean = text.replace(/\s+/g, ' ').trim();
    return clean.length > MAX_LEN ? clean.slice(0, MAX_LEN - 1) + '…' : clean;
  }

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

    const hide = document.createElement('button');
    hide.id = 'cct-hide';
    hide.title = 'Hide timeline';
    hide.textContent = '×';
    hide.onclick = () => setOpen(false);

    const bottomBtn = document.createElement('button');
    bottomBtn.id = 'cct-bottom';
    bottomBtn.title = 'Jump to the bottom of the chat';
    bottomBtn.textContent = '↓';
    bottomBtn.onclick = scrollToBottom;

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

  function jumpTo(el) {
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    el.classList.remove('cct-flash');
    void el.offsetWidth; // restart animation
    el.classList.add('cct-flash');
  }

  // claude.ai scrolls the conversation inside its own container, not the window,
  // so find the nearest scrollable ancestor of the messages and scroll that.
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

  function refresh() {
    if (!panel) return;
    const msgs = findUserMessages();
    const signature = chatKey() + '|' + msgs.length + '|' +
      msgs.map(m => m.textContent.length).join(',');
    if (signature === lastSignature) return;
    lastSignature = signature;

    list.innerHTML = '';
    if (!msgs.length) {
      const empty = document.createElement('li');
      empty.className = 'cct-empty';
      empty.dataset.full = '';
      empty.textContent = 'No messages found yet.';
      list.appendChild(empty);
      applyFilter();
      return;
    }

    const crossed = getCrossed();
    msgs.forEach((msg, i) => {
      const text = msg.textContent;
      const id = messageId(text);
      const isCrossed = crossed.has(id);

      const li = document.createElement('li');
      li.dataset.full = text.toLowerCase();
      li.title = text.trim().slice(0, 400);
      if (isCrossed) li.classList.add('cct-crossed');

      const num = document.createElement('span');
      num.className = 'cct-num';
      num.textContent = i + 1;

      const txt = document.createElement('span');
      txt.className = 'cct-text';
      txt.textContent = shorten(text) || '(attachment)';

      const x = document.createElement('button');
      x.className = 'cct-x';
      x.textContent = isCrossed ? '↺' : '✕';
      x.title = isCrossed ? 'Restore this entry' : 'Cross out this entry';
      x.onclick = (e) => {
        e.stopPropagation();
        toggleCrossed(li, id);
      };

      li.append(num, txt, x);
      li.onclick = () => jumpTo(msg);
      list.appendChild(li);
    });
    applyFilter();
  }

  let timer;
  const observer = new MutationObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(refresh, 600);
  });

  buildPanel();
  refresh();
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });
})();
