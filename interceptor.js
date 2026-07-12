// interceptor.js — PAGE context
// ChatGPT streams conversation data as SSE (text/event-stream), not JSON.
// We tap the stream, buffer all "data: {...}" lines, and once the response
// contains a mapping object we forward it to content.js.
(function () {
  'use strict';
  if (window.__ttaw_interceptor_installed) return;
  window.__ttaw_interceptor_installed = true;

  const CONV_RE = /\/backend-api\/conversation\/([a-f0-9-]{36})/;
  const _fetch = window.fetch.bind(window);

  window.fetch = async function (input, init) {
    const url = typeof input === 'string' ? input
              : (input instanceof Request ? input.url : '');
    const match = url.match(CONV_RE);
    const response = await _fetch(input, init);

    if (!match) return response;

    const conversationId = match[1];
    const contentType = response.headers.get('content-type') || '';

    // ── Case 1: plain JSON (older endpoint, import mode) ──────────────────
    if (contentType.includes('application/json')) {
      response.clone().json().then(data => {
        if (data?.mapping) emit(conversationId, data.mapping, data.title || '');
      }).catch(() => {});
      return response;
    }

    // ── Case 2: SSE stream ─────────────────────────────────────────────────
    if (contentType.includes('event-stream') || contentType.includes('text/plain')) {
      const [streamForCaller, streamForUs] = response.body.tee();

      readSSEStream(streamForUs, conversationId);

      return new Response(streamForCaller, {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers,
      });
    }

    return response;
  };

  async function readSSEStream(stream, conversationId) {
    const reader = stream.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let lastMapping = null;
    let lastTitle = '';

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop(); // keep incomplete last line

        for (const line of lines) {
          if (!line.startsWith('data: ')) continue;
          const raw = line.slice(6).trim();
          if (raw === '[DONE]') continue;
          try {
            const obj = JSON.parse(raw);
            // The SSE stream sends incremental message delta events.
            // The LAST event before [DONE] usually contains the full
            // conversation_id and sometimes a mapping snapshot.
            // More reliably: we watch for the full mapping in any chunk.
            if (obj?.mapping) {
              lastMapping = obj.mapping;
              lastTitle = obj.title || lastTitle;
            }
            // Also capture conversation_id in case URL didn't have it
            if (obj?.conversation_id) {
              conversationId = obj.conversation_id;
            }
          } catch (_) {}
        }
      }
    } catch (_) {
    } finally {
      reader.releaseLock();
      if (lastMapping) {
        emit(conversationId, lastMapping, lastTitle);
      } else {
        // Stream had no mapping — this is a pure delta stream (new messages
        // being generated). Trigger a separate GET to fetch full conversation.
        fetchFullConversation(conversationId);
      }
    }
  }

  // When ChatGPT streams a NEW reply (delta-only SSE), the mapping isn't
  // included. After the stream ends we wait briefly — the response needs
  // ~1s to be committed server-side — then fetch the full snapshot.
  function fetchFullConversation(conversationId) {
    setTimeout(() => {
      _fetch(`/backend-api/conversation/${conversationId}`, {
        credentials: 'include',
        headers: { 'Accept': 'application/json' },
      })
        .then(r => r.json())
        .then(data => {
          if (data?.mapping) emit(conversationId, data.mapping, data.title || '');
        })
        .catch(() => {});
    }, 1200);
  }

  function emit(conversationId, mapping, title) {
    window.postMessage({
      source: 'ttaw-interceptor',
      type: 'CONVERSATION_FETCHED',
      conversationId,
      mapping,
      title,
    }, '*');
  }

})();
