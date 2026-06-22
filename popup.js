// Meet MOM Generator — popup logic

const $ = (id) => document.getElementById(id);
const els = {
  dot: $('dot'), statusText: $('statusText'),
  start: $('startBtn'), stop: $('stopBtn'), clear: $('clearBtn'),
  refresh: $('refreshBtn'), title: $('title'),
  provider: $('provider'), geminiBlock: $('geminiBlock'), ollamaBlock: $('ollamaBlock'),
  geminiKey: $('geminiKey'), geminiModel: $('geminiModel'),
  ollamaUrl: $('ollamaUrl'), model: $('model'),
  transcript: $('transcript'), segCount: $('segCount'),
  gen: $('genBtn'), resultBlock: $('resultBlock'),
  preview: $('momPreview'), copy: $('copyBtn'), download: $('downloadBtn')
};

let lastMom = null; // parsed MOM object for download

// ---- Persisted settings -----------------------------------------------------
function applyProviderUI() {
  const gemini = els.provider.value === 'gemini';
  els.geminiBlock.classList.toggle('hidden', !gemini);
  els.ollamaBlock.classList.toggle('hidden', gemini);
}

chrome.storage.local.get(
  ['provider', 'ollamaUrl', 'model', 'title', 'geminiKey', 'geminiModel'],
  (s) => {
    if (s.provider) els.provider.value = s.provider;
    if (s.ollamaUrl) els.ollamaUrl.value = s.ollamaUrl;
    if (s.model) els.model.value = s.model;
    if (s.title) els.title.value = s.title;
    if (s.geminiKey) els.geminiKey.value = s.geminiKey;
    if (s.geminiModel) els.geminiModel.value = s.geminiModel;
    applyProviderUI();
  }
);
const saveSettings = () =>
  chrome.storage.local.set({
    provider: els.provider.value,
    ollamaUrl: els.ollamaUrl.value.trim(),
    model: els.model.value.trim(),
    title: els.title.value.trim(),
    geminiKey: els.geminiKey.value.trim(),
    geminiModel: els.geminiModel.value.trim()
  });
['provider', 'ollamaUrl', 'model', 'title', 'geminiKey', 'geminiModel'].forEach((k) =>
  els[k].addEventListener('change', saveSettings)
);
els.provider.addEventListener('change', applyProviderUI);

// ---- Talk to the content script --------------------------------------------
async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function send(type) {
  const tab = await activeTab();
  if (!tab || !/^https:\/\/meet\.google\.com\//.test(tab.url || '')) {
    return { ok: false, notMeet: true };
  }
  try {
    return await chrome.tabs.sendMessage(tab.id, { type });
  } catch (e) {
    return { ok: false, error: String(e) };
  }
}

function setStatus(kind, text) {
  els.dot.className = 'dot ' + kind;
  els.statusText.textContent = text;
}

async function refreshState() {
  const st = await send('MOM_GET');
  if (st && st.notMeet) {
    setStatus('warn', 'Not a Google Meet tab. You can still paste a transcript below.');
    return;
  }
  if (!st || (!st.ok && st.error)) {
    setStatus('err', 'Could not reach the page. Reload the Meet tab.');
    return;
  }
  els.segCount.textContent = st.segments || 0;
  if (st.transcript && st.transcript.length) els.transcript.value = st.transcript;

  if (st.captureActive) {
    setStatus('live', st.captionsDetected
      ? 'Capturing live captions…'
      : 'Capturing — but no captions detected. Turn on CC in Meet.');
    els.start.disabled = true;
    els.stop.disabled = false;
  } else {
    setStatus(st.captionsDetected ? 'idle' : 'warn',
      st.captionsDetected ? 'Ready. Press Start.' : 'Ready. Turn on captions (CC) in Meet, then Start.');
    els.start.disabled = false;
    els.stop.disabled = true;
  }
}

els.start.addEventListener('click', async () => {
  const r = await send('MOM_START');
  if (r && r.notMeet) return setStatus('warn', 'Open a Google Meet tab first.');
  refreshState();
});
els.stop.addEventListener('click', async () => { await send('MOM_STOP'); refreshState(); });
els.clear.addEventListener('click', async () => {
  await send('MOM_CLEAR');
  els.transcript.value = '';
  els.segCount.textContent = '0';
});
els.refresh.addEventListener('click', refreshState);

// ---- MOM generation via local Ollama ---------------------------------------
const SYSTEM_PROMPT = `You are an expert meeting secretary. You are given a raw, speaker-attributed transcript of a meeting (captions may contain minor errors). Produce thorough, accurate Minutes of Meeting.

Return ONLY a JSON object with EXACTLY these keys:
{
  "title": string,
  "date": string,
  "attendees": string[],
  "agenda": string[],
  "summary": string,
  "discussion": [{ "topic": string, "points": string[] }],
  "decisions": string[],
  "actionItems": [{ "task": string, "owner": string, "due": string }],
  "nextSteps": string[]
}

Rules:
- Infer attendees from the speaker names in the transcript.
- "summary" is a concise 3-6 sentence overview paragraph.
- "discussion" groups the conversation into the main topics with key points each.
- Capture every decision and every action item. If an owner or due date is not stated, use "Unassigned" / "TBD".
- Do not invent facts not supported by the transcript. Output valid JSON only, no markdown, no commentary.`;

function setGenLoading(on, label) {
  els.gen.disabled = on;
  els.gen.innerHTML = on
    ? `<span class="spinner"></span>${label || 'Generating…'}`
    : '⚙️ Generate MOM';
}

// Extract a JSON object from a model's text response.
function parseMomJson(content) {
  try {
    return JSON.parse(content);
  } catch {
    const m = content.match(/\{[\s\S]*\}/);
    if (!m) throw new Error('Model did not return JSON.');
    return JSON.parse(m[0]);
  }
}

async function callOllama(userContent) {
  const url = els.ollamaUrl.value.trim().replace(/\/$/, '');
  const model = els.model.value.trim() || 'llama3.1';
  const res = await fetch(`${url}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      stream: false,
      format: 'json',
      options: { temperature: 0.2 },
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: userContent }
      ]
    })
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Ollama responded ${res.status}. ${body.slice(0, 200)}`);
  }
  const data = await res.json();
  return data?.message?.content || '';
}

async function callGemini(userContent) {
  const key = els.geminiKey.value.trim();
  if (!key) throw new Error('Enter your Gemini API key (aistudio.google.com/apikey).');
  const model = els.geminiModel.value.trim() || 'gemini-2.5-flash';
  const endpoint =
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent?key=${encodeURIComponent(key)}`;

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
      contents: [{ role: 'user', parts: [{ text: userContent }] }],
      generationConfig: { temperature: 0.2, responseMimeType: 'application/json' }
    })
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Gemini responded ${res.status}. ${body.slice(0, 300)}`);
  }
  const data = await res.json();
  const parts = data?.candidates?.[0]?.content?.parts || [];
  return parts.map((p) => p.text || '').join('');
}

els.gen.addEventListener('click', async () => {
  const transcript = els.transcript.value.trim();
  if (!transcript) {
    setStatus('warn', 'No transcript captured yet.');
    return;
  }
  const title = els.title.value.trim();
  const userContent =
    (title ? `Meeting title: ${title}\n\n` : '') + `Transcript:\n${transcript}`;
  const provider = els.provider.value;

  setGenLoading(true);
  try {
    const content =
      provider === 'gemini'
        ? await callGemini(userContent)
        : await callOllama(userContent);

    const mom = parseMomJson(content);
    if (title) mom.title = title;
    if (!mom.date) mom.date = new Date().toLocaleString();
    lastMom = mom;
    renderPreview(mom);
    els.resultBlock.classList.remove('hidden');
    setStatus('idle', 'MOM generated. Download as .doc below.');
  } catch (e) {
    const msg = String(e.message || e);
    if (/Failed to fetch|NetworkError|ERR_CONNECTION/.test(msg)) {
      setStatus('err',
        provider === 'gemini'
          ? 'Cannot reach Gemini. Check your internet connection.'
          : 'Cannot reach Ollama. Is it running? See README for OLLAMA_ORIGINS setup.');
    } else if (/Ollama responded 403/.test(msg)) {
      setStatus('err', 'Ollama blocked the request (403). Set OLLAMA_ORIGINS=* and restart Ollama.');
    } else if (/Gemini responded 400|API_KEY_INVALID|API key/i.test(msg)) {
      setStatus('err', 'Gemini rejected the request — check your API key / model name.');
    } else if (/Gemini responded 429/.test(msg)) {
      setStatus('err', 'Gemini rate limit hit. Wait a moment or use gemini-1.5-flash.');
    } else {
      setStatus('err', msg);
    }
  } finally {
    setGenLoading(false);
  }
});

// ---- Rendering --------------------------------------------------------------
const esc = (s) =>
  String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function momToHtml(m) {
  const list = (arr) =>
    Array.isArray(arr) && arr.length
      ? `<ul>${arr.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`
      : '<p><i>None recorded.</i></p>';

  const discussion =
    Array.isArray(m.discussion) && m.discussion.length
      ? m.discussion
          .map((d) => `<p><b>${esc(d.topic)}</b></p>${list(d.points)}`)
          .join('')
      : '<p><i>None recorded.</i></p>';

  const actions =
    Array.isArray(m.actionItems) && m.actionItems.length
      ? `<table><tr><th>Action item</th><th>Owner</th><th>Due</th></tr>${m.actionItems
          .map(
            (a) =>
              `<tr><td>${esc(a.task)}</td><td>${esc(a.owner || 'Unassigned')}</td><td>${esc(
                a.due || 'TBD'
              )}</td></tr>`
          )
          .join('')}</table>`
      : '<p><i>No action items.</i></p>';

  return `
    <h2>${esc(m.title || 'Minutes of Meeting')}</h2>
    <p><b>Date:</b> ${esc(m.date || '')}</p>
    <h3>Attendees</h3>${list(m.attendees)}
    <h3>Agenda</h3>${list(m.agenda)}
    <h3>Summary</h3><p>${esc(m.summary || '')}</p>
    <h3>Discussion</h3>${discussion}
    <h3>Decisions</h3>${list(m.decisions)}
    <h3>Action Items</h3>${actions}
    <h3>Next Steps</h3>${list(m.nextSteps)}
  `;
}

function renderPreview(m) {
  els.preview.innerHTML = momToHtml(m);
}

// ---- Word .doc download -----------------------------------------------------
function buildWordDoc(m) {
  const inner = momToHtml(m);
  return `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office"
      xmlns:w="urn:schemas-microsoft-com:office:word"
      xmlns="http://www.w3.org/TR/REC-html40">
<head>
<meta charset="utf-8" />
<title>${esc(m.title || 'Minutes of Meeting')}</title>
<style>
  body { font-family: Calibri, Arial, sans-serif; font-size: 11pt; color: #1a1a1a; }
  h2 { font-size: 18pt; color: #1f3864; margin-bottom: 2pt; }
  h3 { font-size: 13pt; color: #2b4a9e; border-bottom: 1px solid #c9d3ea; padding-bottom: 2pt; margin-top: 16pt; }
  table { border-collapse: collapse; width: 100%; }
  th, td { border: 1px solid #999; padding: 5pt 7pt; text-align: left; font-size: 10.5pt; }
  th { background: #dbe5f1; }
  ul { margin: 4pt 0; }
</style>
</head>
<body>${inner}</body>
</html>`;
}

function slugify(s) {
  return (s || 'minutes-of-meeting')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '').slice(0, 60) || 'mom';
}

els.download.addEventListener('click', () => {
  if (!lastMom) return;
  const html = buildWordDoc(lastMom);
  const blob = new Blob(['﻿', html], { type: 'application/msword' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${slugify(lastMom.title)}.doc`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
});

els.copy.addEventListener('click', async () => {
  if (!lastMom) return;
  try {
    await navigator.clipboard.writeText(els.preview.innerText);
    els.copy.textContent = 'Copied!';
    setTimeout(() => (els.copy.textContent = 'Copy'), 1500);
  } catch {
    setStatus('warn', 'Copy failed — select the text manually.');
  }
});

// ---- Init -------------------------------------------------------------------
refreshState();
setInterval(refreshState, 2500);
