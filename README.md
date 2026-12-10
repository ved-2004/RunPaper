# RunPaper

**Learn ML by implementing the papers.**

Pick a paper, from the classics library (ResNet, Adam, VAE, Attention, DDPM, LoRA, CLIP, Mamba and others) or any arXiv ID or PDF. RunPaper reads the whole paper and turns it into a path of coding exercises. Each exercise has tests that encode the paper's own rules. You write the code in the browser, run the tests in a sandbox, and get hints from a tutor that does not give away the answer. When you finish, you export your work as a portfolio repo.

## Practice

| | |
|---|---|
| **Exercise path** | 3–6 exercises, warm-up → core → stretch, each tied to an equation and to quotes from the paper (page and exact text, checked against the PDF). |
| **Editor and grading** | CodeMirror editor. ⌘/Ctrl+Enter runs the tests in a sandbox. Each requirement shows pass or fail with the error. Drafts autosave. |
| **Help when stuck** | Written hints unlock one at a time. "Ask the tutor" re-runs your code on the server and explains the failure without writing the solution. You can reveal the reference solution, and that choice is recorded. |
| **Quiz** | "Why does the paper do this?" questions. Grading happens on the server, and every explanation cites the page that settles it. |
| **Daily use** | Streak, 16-week activity heatmap, and "continue where you left off". |
| **Daily review** | Quiz questions from papers you've implemented come back on a spaced-repetition schedule: missed questions return tomorrow, and each correct answer pushes the next review further out (2, 4, 7, 15, then 30 days). A few questions a day keeps your streak. |
| **Share card** | An opt-in public link per paper (`/s/<token>`) with a LinkedIn-ready preview image. It shows exercises passed and how many you did without the solution, never your code or email. You can turn it off at any time. |
| **Portfolio export** | A zip with your implementations, the tests, `run_tests.py`, and a README with a progress table. The README states honestly which exercises used AI hints or a viewed solution. |

**Why you can trust an exercise:** it is published only if the reference solution passes every test and the untouched starter fails at least one. Solutions, test code and quiz answers stay on the server until you earn them.

## The paper view

Every paper also gets a free reference view:

| Tab | Output |
|---|---|
| **Brief** | Claims, hyperparameters and open questions, each with its page and exact quote. |
| **Code** | `model.py`, `train.py`, config and a smoke test that ran in the sandbox before you saw it. `# ASSUMPTION` marks what the paper leaves out. |
| **Diagram** | Interactive architecture graph. Click a node to see its math and code. |
| **Reproduce / Extraction / Paper / Chat** | Reproducibility audit, structured data, the inline PDF, and chat over the whole paper with page citations. |

## Architecture

Three services, plus an isolated sandbox. The engine lives in the companion repo [`RunPaper-llm`](../RunPaper-llm/), and its README documents the pipeline, the verification gates, model routing and measured costs.

```
Browser (Next.js 16, port 3100)
  └─► Backend API (FastAPI, port 8000)     auth, credits, Supabase, progress, streaks, export
        └─► LLM service (FastAPI, port 8001)   reader, codegen, practice builder, tutor
              └─► Sandbox service             runs code and tests; holds no secrets
```

Key backend pieces for practice:

- `backend/api/routers/practice.py`: track build, run, hint, solution, quiz, export, and `/api/practice/me`.
- `backend/api/services/practice_db.py`: Supabase with an in-memory fallback.
- `backend/api/routers/review.py` and `services/review_db.py`: daily review and share links. Migration `015_review_and_share.sql` adds the review deck, the share links and the `record_practice_review` RPC.
- `backend/api/schemas/migrations/014_practice.sql`: `practice_progress` and `practice_activity` tables, plus atomic RPCs. `claim_practice_generation` makes sure each paper is built only once. `record_practice_run` records progress and activity in one step.

Tests: `cd backend && python -m pytest -q` (41 tests: access control, hidden solutions, claim-once, grading outages not counted, export honesty, streaks, rate limits, review scheduling, and share cards that never leak code or email).

## Quick Start

### Prerequisites
- Node.js 20+, Python 3.11+
- Supabase project + Google OAuth2 credentials
- LLM API key (Anthropic, OpenAI, or Gemini)

### Install dependencies

```bash
cd ..
python3.11 -m venv .venv
.venv/bin/python -m pip install -r RunPaper/backend/requirements.txt -r RunPaper-llm/requirements.txt
cd RunPaper
npm install
npm install --prefix frontend
```

### Configure

**`backend/.env`** — `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `GOOGLE_CLIENT_ID/SECRET`, `JWT_SECRET`, `LLM_SERVICE_URL=http://localhost:8001`, `LLM_SERVICE_KEY`

**`frontend/.env.local`** — `NEXT_PUBLIC_API_BASE_URL=http://localhost:8000`

### Database setup

Run all migration files in order in your Supabase SQL Editor (`backend/api/schemas/migrations/001` through latest). If your database is already partially migrated and errors with a missing current table such as `user_papers`, run `backend/api/schemas/migrations/012_repair_current_schema.sql` directly first, then rerun the migration command.

### Run everything

From the `RunPaper` repo root:

```bash
npm run dev
```

Starts frontend (3100), backend (8000), and the sibling `../RunPaper-llm` service (8001) with colour-coded output:

- `frontend`: magenta
- `backend`: blue
- `llm`: yellow

Open `http://localhost:3100` for local authentication. The frontend also listens
on `127.0.0.1:3100`, but using one hostname consistently avoids OAuth cookie issues.

Override any local port when another project needs it:

```bash
RUNPAPER_FRONTEND_PORT=3200 RUNPAPER_BACKEND_PORT=8100 RUNPAPER_LLM_PORT=8101 npm run dev
```

Changing the backend port also requires the matching Google OAuth callback URL
to be authorized, so keep the default `8000` unless that URI is configured.

The Python services use the workspace-level `../.venv/bin/python`, local `.venv/bin/python`, local `venv/bin/python`, or `python3` in that order, and run Uvicorn with `--log-level info`, so app logs and pipeline timing logs print directly in the same terminal.

---

## Deployment

- **Frontend**: Vercel or Cloud Run. `NEXT_PUBLIC_API_BASE_URL` is baked in at build time — set it in `.env.production`.
- **Backend + LLM service**: Cloud Run or any Docker host. Each has an independent `Dockerfile`.

Production also needs the sandbox service deployed, with `SANDBOX_URL` and `SANDBOX_KEY` set on the LLM service. See the `RunPaper-llm` README.
