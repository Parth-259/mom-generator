# 📝 Meet MOM Generator

A Chrome extension that captures **Google Meet live captions** in real time and
turns them into a detailed **Minutes of Meeting** document. You can generate the
minutes with either:

- **Gemini** (Google's API — free tier, no install, recommended), or
- **Ollama** (a local model — fully offline, no key).

Pick the provider in the extension's **AI provider** dropdown.

The MOM is produced as a **Word document (`.doc`)** that opens directly in
Microsoft Word and can be uploaded straight into Google Docs.

---

## How it works

1. The content script reads Google Meet's **live captions** from the page
   (free, accurate — it uses Google's own speech-to-text). It builds a
   speaker-attributed transcript.
2. When you click **Generate MOM**, the transcript is sent to a **local Ollama**
   model running on your machine.
3. The model returns structured minutes (attendees, agenda, summary, discussion,
   decisions, action items, next steps), which you can preview, copy, or
   **download as a `.doc`**.

---

## One-time setup

You only need to set up the **one** provider you plan to use.

### Option A — Gemini (recommended, nothing to install)

> ⚠️ A **Gemini Advanced / Google One AI Premium "Pro pack"** is a *consumer
> subscription* and does **not** give API access. The **Gemini API** has its own
> separate **free tier** — that's what you use here.

1. Go to **https://aistudio.google.com/apikey** and click **Create API key**
   (free; no billing needed for the free tier).
2. In the extension, set **AI provider → Gemini**, paste the key, and keep the
   model as `gemini-2.5-flash` (or use `gemini-1.5-flash`).

That's it — skip to **Load the extension** below.

### Option B — Ollama (fully local / offline)

### 1. Install & run Ollama (the free local AI)

- Download from <https://ollama.com> and install.
- Pull a model (in a terminal):
  ```bash
  ollama pull llama3.1
  ```
  (`llama3.1` is a good default. `mistral` or `qwen2.5` also work — just put the
  name in the extension's **Model** field.)

### 2. Allow the extension to talk to Ollama

Browsers send an `Origin` header that Ollama blocks by default. Allow it:

**macOS:**
```bash
launchctl setenv OLLAMA_ORIGINS "*"
# then quit & reopen the Ollama app
```
Or run the server manually with:
```bash
OLLAMA_ORIGINS="*" ollama serve
```

> Setting `OLLAMA_ORIGINS="*"` lets any local page reach Ollama. If you prefer to
> be strict, use your extension's id instead: `chrome-extension://<your-id>/*`
> (the id is shown on `chrome://extensions` after loading).

### Load the extension in Chrome

1. Go to `chrome://extensions`.
2. Turn on **Developer mode** (top-right).
3. Click **Load unpacked** and select this `meet-mom-extension` folder.
4. Pin the extension so its icon is visible.

---

## Using it

1. Join your Google Meet.
2. Turn on **captions** in Meet (the **CC** button at the bottom). *Capture only
   works while captions are visible.*
3. Click the extension icon → **▶ Start capture**. The status dot turns green and
   the transcript fills in as people talk.
4. At the end, click **⏹ Stop**, then **⚙️ Generate MOM**.
5. Review the preview, then **Download .doc** (or **Copy**).

You can also paste any transcript into the box manually and generate a MOM from
it, even outside a Meet tab.

---

## Troubleshooting

| Problem | Fix |
|---|---|
| "Cannot reach Ollama" | Make sure `ollama serve` / the Ollama app is running. |
| "Ollama blocked the request (403)" | Set `OLLAMA_ORIGINS="*"` and restart Ollama (step 2). |
| Gemini "rejected the request" / 400 | Check the API key and model name (`gemini-2.5-flash` or `gemini-1.5-flash`). |
| Gemini "rate limit" / 429 | Free tier has per-minute limits — wait a moment, or switch to `gemini-1.5-flash`. |
| Transcript stays empty | Turn on **captions (CC)** in Meet. Captions must be visible on screen. |
| Captions visible but not captured | Google changed its HTML. Edit the `SELECTORS` at the top of `content.js`. |
| Model is slow | Use a smaller model (e.g. `llama3.2:3b`) in the **Model** field. |

---

## Files

| File | Purpose |
|---|---|
| `manifest.json` | Extension manifest (MV3). |
| `content.js` | Scrapes live captions from the Meet page. |
| `popup.html/.css/.js` | The UI, Ollama call, and `.doc` builder. |
| `background.js` | Minimal MV3 service worker. |

---

## Notes & privacy

- Everything runs **locally**: captions never leave your machine except to your
  own local Ollama server.
- Caption scraping depends on Google's markup, which changes occasionally. The
  selectors are isolated at the top of `content.js` for easy updating.
- This reads captions that Meet already displays; it does not secretly record
  audio. Always follow your organization's consent/recording policies.
