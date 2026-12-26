// Claude Chat Timeline: lists your messages in a side panel; click one to jump to it.
// Runs entirely in your browser. Nothing is sent anywhere.
(() => {
  const SELECTORS = ['[data-testid="user-message"]', '.font-user-message'];
  const MAX_LEN = 90;
  let panel, list, search, toggleBtn;
  let lastSignature = '';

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
    header.textContent = 'Chat timeline';

    const hide = document.createElement('button');
    hide.id = 'cct-hide';
    hide.title = 'Hide timeline';
    hide.textContent = '×';
    hide.onclick = () => setOpen(false);
    header.appendChild(hide);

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

    let open = true;
    try { open = localStorage.getItem('cct-open') !== 'false'; } catch (e) {}
    setOpen(open);
  }

  function setOpen(open) {
    panel.style.display = open ? 'flex' : 'none';
    toggleBtn.style.display = open ? 'none' : 'block';
    try { localStorage.setItem('cct-open', String(open)); } catch (e) {}
  }

  function applyFilter() {
    const q = search.value.toLowerCase();
    for (const li of list.children) {
      li.style.display = li.dataset.full.includes(q) ? '' : 'none';
    }
  }

  function jumpTo(el) {
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    el.classList.remove('cct-flash');
    void el.offsetWidth; // restart animation
    el.classList.add('cct-flash');
  }

  function refresh() {
    if (!panel) return;
    const msgs = findUserMessages();
    const signature = msgs.length + '|' + msgs.map(m => m.textContent.length).join(',');
    if (signature === lastSignature) return;
    lastSignature = signature;

    list.innerHTML = '';
    if (!msgs.length) {
      const empty = document.createElement('li');
      empty.className = 'cct-empty';
      empty.dataset.full = '';
      empty.textContent = 'No messages found yet.';
      list.appendChild(empty);
      return;
    }
    msgs.forEach((msg, i) => {
      const li = document.createElement('li');
      li.dataset.full = msg.textContent.toLowerCase();
      li.title = msg.textContent.trim().slice(0, 400);
      const num = document.createElement('span');
      num.className = 'cct-num';
      num.textContent = i + 1;
      const txt = document.createElement('span');
      txt.textContent = shorten(msg.textContent) || '(attachment)';
      li.append(num, txt);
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
