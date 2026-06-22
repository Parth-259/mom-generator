/*
 * Meet MOM Generator — content script
 * -----------------------------------
 * Runs inside https://meet.google.com/* and scrapes the LIVE CAPTIONS that
 * Google Meet renders into the page. It builds a speaker-attributed transcript
 * that the popup can request at any time.
 *
 * IMPORTANT: Google obfuscates and periodically changes its CSS class names.
 * If capture ever stops working, update the SELECTORS below. The script is
 * written defensively and falls back to reading raw caption text if the
 * structured selectors stop matching.
 */

(() => {
  if (window.__meetMomLoaded) return;
  window.__meetMomLoaded = true;

  // --- Tunable selectors (update these if Google changes its markup) --------
  const SELECTORS = {
    // Outer captions box (the floating captions panel at the bottom of Meet)
    container: [
      '.a4cQT',
      'div[jsname="dsyhDe"]',
      'div[aria-label="Captions"]',
      'div[role="region"][aria-label*="aption" i]'
    ],
    // Each caption "row" / speaker turn inside the container
    entry: ['.nMcdL', '.TBMuR', '.ygicle'],
    // Speaker name element inside a row
    name: ['.NWpY1d', '.zs7s8d', '.jxFHg', '.KcIKyf'],
    // Spoken text element inside a row
    text: ['.bh44bd', '.VbkSUe', '.iTTPOb']
  };

  // ------------------------------------------------------------------------
  // captionLog: ordered list of finalized + in-progress caption segments.
  // Each segment = { id, speaker, text }. We key by a DOM-assigned id so a
  // growing caption line updates in place instead of duplicating.
  // ------------------------------------------------------------------------
  let captionLog = [];
  let nextId = 0;
  let captureActive = false;
  let observer = null;
  let containerWatch = null;
  const meetingStart = new Date();

  const firstMatch = (root, selectorList) => {
    for (const sel of selectorList) {
      const el = root.querySelector(sel);
      if (el) return el;
    }
    return null;
  };

  const findContainer = () => firstMatch(document, SELECTORS.container);

  const getEntries = (container) => {
    for (const sel of SELECTORS.entry) {
      const found = container.querySelectorAll(sel);
      if (found.length) return Array.from(found);
    }
    // Fallback: treat each direct child with text as an entry
    return Array.from(container.children).filter(
      (c) => c.innerText && c.innerText.trim().length
    );
  };

  const readEntry = (entry) => {
    const nameEl = firstMatch(entry, SELECTORS.name);
    const textEl = firstMatch(entry, SELECTORS.text);

    let speaker = nameEl ? nameEl.innerText.trim() : '';
    let text = '';

    if (textEl) {
      text = textEl.innerText.trim();
    } else if (nameEl) {
      // Text is everything in the entry except the name node
      const clone = entry.cloneNode(true);
      const cn = firstMatch(clone, SELECTORS.name);
      if (cn) cn.remove();
      text = clone.innerText.trim();
    } else {
      // No structure at all — split first line as speaker, rest as text
      const raw = entry.innerText.trim();
      const lines = raw.split('\n').filter(Boolean);
      if (lines.length > 1) {
        speaker = lines[0].trim();
        text = lines.slice(1).join(' ').trim();
      } else {
        text = raw;
      }
    }
    return { speaker, text };
  };

  const harvest = () => {
    const container = findContainer();
    if (!container) return;

    const entries = getEntries(container);
    for (const entry of entries) {
      let id = entry.getAttribute('data-mom-id');
      if (!id) {
        id = String(nextId++);
        entry.setAttribute('data-mom-id', id);
      }
      const { speaker, text } = readEntry(entry);
      if (!text) continue;

      const existing = captionLog.find((s) => s.id === id);
      if (existing) {
        existing.text = text;
        if (speaker) existing.speaker = speaker;
      } else {
        captionLog.push({ id, speaker: speaker || 'Speaker', text });
      }
    }
  };

  const startCapture = () => {
    if (captureActive) return { ok: true, already: true };
    captureActive = true;

    observer = new MutationObserver(() => {
      if (captureActive) harvest();
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true
    });

    // Periodic safety harvest (captions sometimes mutate without firing on body)
    containerWatch = setInterval(() => {
      if (captureActive) harvest();
    }, 1500);

    harvest();
    return { ok: true, captionsFound: !!findContainer() };
  };

  const stopCapture = () => {
    captureActive = false;
    if (observer) observer.disconnect();
    if (containerWatch) clearInterval(containerWatch);
    observer = null;
    containerWatch = null;
    return { ok: true };
  };

  const buildTranscript = () => {
    // Merge consecutive segments from the same speaker into readable turns.
    const lines = [];
    let last = null;
    for (const seg of captionLog) {
      const t = seg.text.trim();
      if (!t) continue;
      if (last && last.speaker === seg.speaker) {
        last.text += ' ' + t;
      } else {
        last = { speaker: seg.speaker, text: t };
        lines.push(last);
      }
    }
    return lines.map((l) => `${l.speaker}: ${l.text}`).join('\n');
  };

  const getState = () => ({
    captureActive,
    captionsDetected: !!findContainer(),
    segments: captionLog.length,
    transcript: buildTranscript(),
    meetingStart: meetingStart.toISOString(),
    url: location.href
  });

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    switch (msg && msg.type) {
      case 'MOM_START':
        sendResponse(startCapture());
        break;
      case 'MOM_STOP':
        sendResponse(stopCapture());
        break;
      case 'MOM_CLEAR':
        captionLog = [];
        sendResponse({ ok: true });
        break;
      case 'MOM_GET':
        sendResponse(getState());
        break;
      default:
        sendResponse({ ok: false, error: 'unknown message' });
    }
    return true; // keep channel open for async
  });
})();
