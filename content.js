// Talking to a Wall — Content Script (v2: network-first, DOM fallback)
'use strict';
(() => {
  const SIDEBAR_ID = 'ttaw-sidebar-container';
  let sidebarVisible = false;
  let domObserver = null;

  // ── Conversation store ──────────────────────────────────────────────────
  // Keyed by conversationId. Each entry: { messages[], title, source }
  // 'network' source wins over 'dom'; once set it is never downgraded.
  const convStore = new Map();
  let activeConvId = null;

  // ── Install page-context interceptor ───────────────────────────────────
  // Must run as a real <script> tag in the page, not in the extension context,
  // because fetch lives on the page's window, not ours.
  function installInterceptor() {
    if (document.getElementById('ttaw-interceptor')) return;
    const s = document.createElement('script');
    s.id = 'ttaw-interceptor';
    s.src = chrome.runtime.getURL('interceptor.js');
    (document.head || document.documentElement).appendChild(s);
  }

  // ── Flatten mapping tree → ordered message array ────────────────────────
  // The mapping is a node graph. ChatGPT creates branches when the user
  // regenerates a response — each regeneration adds a sibling child node.
  // We follow the LATEST child at each branch point (by create_time),
  // which gives us the conversation the user is currently looking at.
  function flattenMapping(mapping) {
    const ids = Object.keys(mapping);

    // Find root: node whose parent is absent or points outside the map
    const rootId = ids.find(id => {
      const p = mapping[id].parent;
      return !p || !mapping[p];
    });
    if (!rootId) return [];

    const messages = [];

    function walk(nodeId) {
      const node = mapping[nodeId];
      if (!node) return;

      const msg = node.message;
      if (msg) {
        const role  = msg.author?.role;
        const parts = msg.content?.parts;
        if ((role === 'user' || role === 'assistant') && Array.isArray(parts)) {
          const text = parts.filter(p => typeof p === 'string').join('').trim();
          if (text.length > 1) {
            messages.push({
              id:        msg.id || nodeId,
              role:      role === 'assistant' ? 'ai' : 'user',
              text,
              timestamp: msg.create_time ? Math.round(msg.create_time * 1000) : Date.now(),
              index:     messages.length,
            });
          }
        }
      }

      const children = node.children || [];
      if (!children.length) return;

      if (children.length === 1) {
        walk(children[0]);
        return;
      }

      // Branch point: pick the child with the highest create_time.
      // This corresponds to the most recent regeneration — the one the
      // user is currently reading. Ties broken by array position (last).
      let bestId   = children[children.length - 1];
      let bestTime = -Infinity;
      children.forEach(childId => {
        const childMsg = mapping[childId]?.message;
        const t = childMsg?.create_time ?? -Infinity;
        if (t >= bestTime) { bestTime = t; bestId = childId; }
      });

      walk(bestId);
    }

    walk(rootId);
    return messages;
  }

  // ── DOM fallback (existing logic, simplified) ──────────────────────────
  function djb2(text) {
    let h = 5381;
    for (let i = 0; i < Math.min(text.length, 300); i++) {
      h = ((h << 5) + h) ^ text.charCodeAt(i);
      h = h >>> 0;
    }
    return h.toString(36);
  }

  function extractFromDOM() {
    const nodes = document.querySelectorAll('[data-message-author-role]');
    if (!nodes.length) return null;
    const messages = [];
    nodes.forEach(node => {
      const role = node.getAttribute('data-message-author-role');
      if (role !== 'user' && role !== 'assistant') return;
      const proseEl =
        node.querySelector('.markdown') ||
        node.querySelector('[class*="prose"]') ||
        node.querySelector('[class*="content"]') ||
        node;
      const text = (proseEl?.textContent || '').trim();
      if (!text || text.length < 2) return;
      const normalizedRole = role === 'assistant' ? 'ai' : 'user';
      messages.push({
        id: `dom-${normalizedRole}-${djb2(text)}-${text.length}`,
        role: normalizedRole,
        text,
        timestamp: Date.now(),
        index: messages.length,
      });
    });
    return messages.length ? messages : null;
  }

  // ── Derive conversationId from current URL ─────────────────────────────
  function convIdFromURL() {
    const m = location.pathname.match(/\/c\/([a-f0-9-]{36})/);
    return m ? m[1] : null;
  }

  // ── Get best messages for current conversation ──────────────────────────
  function getCurrentMessages() {
    const id = activeConvId || convIdFromURL();
    if (id && convStore.has(id)) {
      return convStore.get(id).messages;
    }
    // Fallback: DOM
    return extractFromDOM() || [];
  }

  // ── Listen for interceptor messages ────────────────────────────────────
  window.addEventListener('message', (event) => {
    if (event.data?.source !== 'ttaw-interceptor') return;
    if (event.data.type === 'CONVERSATION_FETCHED') {
      const { conversationId, mapping, title } = event.data;
      const messages = flattenMapping(mapping);
      if (!messages.length) return;

      convStore.set(conversationId, { messages, title, source: 'network' });
      activeConvId = conversationId;

      if (sidebarVisible) sendToSidebar();
    }
  });

  // ── Sidebar plumbing (unchanged) ────────────────────────────────────────
  function injectSidebar() {
    if (document.getElementById(SIDEBAR_ID)) return;
    const container = document.createElement('div');
    container.id = SIDEBAR_ID;
    Object.assign(container.style, {
      position: 'fixed', top: '0', right: '0', width: '360px', height: '100vh',
      zIndex: '999999', borderLeft: '1px solid rgba(255,255,255,0.08)',
      background: '#0a0a0a', transform: 'translateX(100%)',
      transition: 'transform 0.25s cubic-bezier(0.4,0,0.2,1)',
      boxShadow: '-4px 0 24px rgba(0,0,0,0.6)',
    });
    const iframe = document.createElement('iframe');
    iframe.src = chrome.runtime.getURL('sidebar.html');
    Object.assign(iframe.style, { width: '100%', height: '100%', border: 'none' });
    container.appendChild(iframe);
    document.body.appendChild(container);
    window.addEventListener('message', (event) => {
      if (event.data?.source === 'ttaw-sidebar' && event.data.type === 'SIDEBAR_READY') {
        sendToSidebar();
      }
    });
  }

  function postToSidebar(message) {
    const iframe = document.querySelector(`#${SIDEBAR_ID} iframe`);
    if (!iframe?.contentWindow) return;
    iframe.contentWindow.postMessage({ ...message, source: 'ttaw-content' }, '*');
  }

  function sendToSidebar() {
    const messages = getCurrentMessages();
    const id = activeConvId || convIdFromURL();
    const entry = id ? convStore.get(id) : null;
    postToSidebar({
      type: 'CONVERSATION_UPDATE',
      messages,
      source_type: entry?.source === 'network' ? 'live' : 'dom',
      conversationId: id || null,
      title: entry?.title || '',
    });
  }

  function showSidebar() {
    const c = document.getElementById(SIDEBAR_ID);
    if (!c) return;
    sidebarVisible = true;
    c.style.transform = 'translateX(0)';
    sendToSidebar();
  }

  function hideSidebar() {
    const c = document.getElementById(SIDEBAR_ID);
    if (!c) return;
    sidebarVisible = false;
    c.style.transform = 'translateX(100%)';
  }

  function toggleSidebar() { sidebarVisible ? hideSidebar() : showSidebar(); }

  // ── DOM observer — only used when network hasn't fired yet ──────────────
  function startDOMObserver() {
    if (domObserver) return;
    let debounce = null;
    domObserver = new MutationObserver(() => {
      clearTimeout(debounce);
      debounce = setTimeout(() => {
        // Skip DOM update if we already have network data for this conv
        const id = activeConvId || convIdFromURL();
        if (id && convStore.get(id)?.source === 'network') return;
        if (sidebarVisible) sendToSidebar();
      }, 400);
    });
    domObserver.observe(document.body, { childList: true, subtree: true });
  }

  // ── URL change detection (SPA navigation) ──────────────────────────────
  let lastURL = location.href;
  function watchNavigation() {
    const check = () => {
      if (location.href !== lastURL) {
        lastURL = location.href;
        activeConvId = convIdFromURL();
        if (sidebarVisible) sendToSidebar();
      }
    };
    // popstate covers back/forward; MutationObserver on title covers pushState
    window.addEventListener('popstate', check);
    const titleObserver = new MutationObserver(check);
    const titleEl = document.querySelector('title');
    if (titleEl) titleObserver.observe(titleEl, { childList: true });
    setInterval(check, 800); // lightweight fallback for SPA nav
  }

  // ── Message listener ────────────────────────────────────────────────────
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === 'TOGGLE_SIDEBAR') toggleSidebar();
  });

  // ── Init ────────────────────────────────────────────────────────────────
  function init() {
    installInterceptor();
    injectSidebar();
    startDOMObserver();
    watchNavigation();
    activeConvId = convIdFromURL();
    showSidebar();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(init, 800));
  } else {
    setTimeout(init, 800);
  }
})();
