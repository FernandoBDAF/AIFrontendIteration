# AI Frontend Iteration Starter (Python Orchestrator + Node Runner)

This repo gives you a **minimal-yet-robust loop** to iterate on a Next.js UI with automation:

1. **Python orchestrator** plans a step, triggers the Node runner, then evaluates artifacts.
2. **Node runner (Playwright)** installs, builds, serves your Next.js app, **navigates/uses the UI**, takes screenshots/DOM dumps, and writes a **summary**.
3. Repeat for N iterations or until you decide to stop.

> Keep your actual Next.js app **outside** this repo (or adjust `--app` to point to it).

---

## Contents

```
ai-frontend-iter/
  README.md
  orchestrator/
    orchestrator.py
    requirements.txt
  runner/
    package.json
    actions.js
    run-and-screenshot.js
    steps.sample.json
```

---

## Quick Start

### 0) Prereqs
- Node 18+ (or 20+ recommended)
- Python 3.10+
- A Next.js app somewhere (e.g., `../app` relative to this folder)

### 1) Install runner deps

```bash
cd runner
npm i
npm run install:browsers
```

### 2) Try one run (no steps, just screenshots)

```bash
# from repo root
node runner/run-and-screenshot.js --app ../app --paths "/,/about" --out ./artifacts
```

This will:
- install & build your app
- start it on `:3000`
- visit `/` and `/about`
- save screenshots and DOM dumps under `./artifacts/<timestamp>-iter0/`
- write a `summary.json`

### 3) Add interactions via steps

Edit `runner/steps.sample.json` and pass `--steps runner/steps.sample.json`:

```bash
node runner/run-and-screenshot.js --app ../app --steps runner/steps.sample.json --out ./artifacts
```

### 4) Orchestrate with Python

```bash
python -m venv .venv && source .venv/bin/activate
pip install -r orchestrator/requirements.txt

python orchestrator/orchestrator.py   --app ../app   --iterations 2   --paths "/,/dashboard"   --out ./artifacts
```

The orchestrator will call the runner, read artifacts, do a trivial “evaluation” (placeholder), and loop.

---

## Runner: CLI & Features

**CLI flags** (env vars also supported):

- `--app` (string): Path to your Next.js app (default: `../app`)
- `--port` (number): Port to serve (default: `3000`)
- `--startUrl` (string): Base URL (default: `http://localhost:<port>`)
- `--paths` (comma or space-separated): Routes to screenshot (default: `/`)
- `--steps` (path): Optional JSON steps file (clicks/fills/etc.)
- `--out` (string): Artifacts dir (default: `./artifacts`)
- `--install`, `--build`, `--start`: Custom commands (default: inferred from package.json scripts or sensible defaults)
- `--waitTimeout` (ms): Wait for server (default: `60000`)
- `--trace` (boolean): Enable Playwright trace.zip
- `--viewport` (WxH): e.g., `1280x800`; pass multiple times for variants (e.g., `--viewport 1280x800 --viewport 390x844`)

**Artifacts per run** go into `out/<timestamp>-iter<k>/` and include:
- `shot-<index>-<slug>[@<viewport>].png` (screenshots per path)
- `dom-<index>-<slug>.html` (DOM snapshot per path)
- `trace.zip` (if `--trace`)
- `summary.json` (config, timings, errors)
- `actions.log` (expanded from steps file, one per line)

**Steps file** (JSON array). Example in `runner/steps.sample.json`. Actions supported:
- `goto`, `click`, `fill`, `check`, `uncheck`, `select`, `press`,
- `waitFor` (url/selector/response),
- `assertVisible`,
- `screenshot` (ad hoc),
- and you can mix steps with `--paths` (paths run first, then steps, or only steps if `--paths` omitted).

> Prefer robust locators: `by: "role"|"label"|"text"|"testId"|"placeholder"|"css"` with `options` as needed.

---

## Orchestrator: how it works

The Python script is intentionally **foundational**:

- Parses args (iterations, app path, paths, out dir).
- For each iteration:
  1. (Hook) — *where an LLM would change code in your Next.js app*.
  2. Calls the Node runner as a subprocess, passing iteration index and options.
  3. Loads `summary.json` and lists artifacts.
  4. Performs a trivial scoring (placeholder) and decides whether to continue.

Replace the evaluation hooks with your own logic:
- Use a **vision LLM** on screenshots to compare against a spec.
- Parse `dom-*.html` to verify required elements.
- If issues, modify source files (via templates or LLM) and try again.

---

## How to drive the runner *from an LLM*

You’ll generally ask the LLM to **produce a steps JSON** for the runner. Provide it with:

1. A brief description of the UI goal.
2. The runner steps **schema** and **examples** (from `steps.sample.json`).
3. The current page content (DOM) or a screenshot caption to ground it.

**Prompt snippet** (you can adapt):
```
You are writing a steps JSON for a Playwright runner. Interact with the app to reach the target state:
- Prefer getByRole / getByLabel / getByText / getByTestId.
- Use actions: goto, click, fill, check, uncheck, select, press, waitFor, assertVisible, screenshot.
- Output only valid JSON array. No comments.

Target: Open the avatar menu, go to Settings, toggle Dark Mode, save, then screenshot the page.
```

Then run:
```bash
node runner/run-and-screenshot.js --app ../app --steps ./steps.json --out ./artifacts
```

> For deterministic runs, consider **network stubbing**, **storageState** (persisted auth), and **fixed feature flags**.

---

## Extending ideas

- Save **console logs** and **network logs** per page for richer debugging.
- Add **image diffing** against a baseline and summarize mismatches in `summary.json`.
- Export **Lighthouse** perf metrics (via `lighthouse` CLI) and record scores.
- Run on CI (GitHub Actions) to get screenshots per PR.


## License
MIT
