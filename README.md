# B.Tech Career Guide – Student Skill Roadmap & Career Guidance Platform

A web app that helps B.Tech students find the skills and topics they need for a chosen **stream** or **target job role**. Roadmaps are generated live by Google Gemini and can be explored interactively and downloaded as a PDF.

## Features

- Two modes: **Stream** and **Job Role**, switchable at any time (each mode keeps its own selection and roadmap).
- 12 curated options per mode with instant, case-insensitive local search (`No Search Results Found` when nothing matches).
- Separate custom input for any stream or role (`Search Custom B.Tech Stream` / `Search Custom Job Role`).
- Gemini-generated skills and topics (structured JSON output, validated with Pydantic, de-duplicated).
- Invalid or gibberish input returns `valid: false` and a clear message.
- Skill cards with individual expand/collapse plus **Expand All** / **Collapse All**.
- **Download PDF** (fpdf2): title, date, category, every skill and topic, multi-page layout, `Page X of Y` footer, Unicode font.
- Stateless: no database. The API key stays on the server.

## Prerequisites

- Python 3.10 or newer
- A Google AI Studio API key: https://aistudio.google.com/apikey

## Project structure

```text
btech-career-guide/
├── app.py
├── requirements.txt
├── .env.example
├── .gitignore
├── README.md
├── fonts/                      # DejaVu Sans (Unicode PDF font) + licence
├── services/
│   ├── __init__.py
│   ├── gemini_service.py
│   └── pdf_service.py
├── templates/
│   └── index.html
└── static/
    ├── css/style.css
    └── js/main.js
```

## Setup

### 1. Create and activate a virtual environment

Windows CMD:

```bat
python -m venv venv
venv\Scripts\activate.bat
```

Windows PowerShell:

```powershell
python -m venv venv
venv\Scripts\Activate.ps1
```

macOS / Linux:

```bash
python3 -m venv venv
source venv/bin/activate
```

### 2. Install dependencies

```bash
pip install -r requirements.txt
```

### 3. Configure your API key

Copy `.env.example` to `.env` (`copy .env.example .env` on Windows, `cp .env.example .env` on macOS/Linux), then edit `.env`:

```env
GEMINI_API_KEY=your_real_key_here
GEMINI_MODEL=gemini-3.8-flash
```

The `.env` file is loaded automatically from the project root. Never commit it or share it.

### 4. Run

```bash
python app.py
```

Open http://127.0.0.1:5000 in your browser. Set `PORT` in `.env` to use a different port.

## Troubleshooting

| Problem | What to do |
|---|---|
| "missing a Gemini API key" (503) | `.env` is missing, or still contains `your_gemini_api_key_here`. Add your key and restart. |
| "API key is invalid" (503) | Re-copy the key from Google AI Studio; make sure it has no quotes or spaces. |
| "model was not found" (503) | Check `GEMINI_MODEL` against the current model list at https://ai.google.dev/gemini-api/docs/models. |
| Quota / rate limit (429) | Wait a minute and retry, or check your usage limits in Google AI Studio. |
| Port already in use | Set `PORT=5001` in `.env`, or stop the other process using port 5000. |
| "No Search Results Found" after a custom search | The input was judged not to be a valid stream or role. Check spelling or try a more standard name. |
| PDF does not download | Generate a roadmap first, then click **Download PDF**. Check the browser's download/pop-up settings. If the Unicode font files in `fonts/` are removed, the PDF falls back to a basic font that may replace unusual characters with `?`. |

## Verification checklist

- [ ] `python app.py` starts without errors, even with no API key set.
- [ ] Without a key, picking a stream shows a configuration error banner (not a crash).
- [ ] With a valid key, picking a stream shows 8–12 skills with topics.
- [ ] Same for a job role; switching tabs keeps each roadmap.
- [ ] Typing `zzzz` in the search box shows `No Search Results Found`; the custom box still works.
- [ ] Submitting gibberish in the custom box shows `No Search Results Found` with an explanation.
- [ ] Clicking a skill toggles it; Expand All / Collapse All work.
- [ ] Download PDF produces a multi-page PDF with `Page X of Y` footers.
