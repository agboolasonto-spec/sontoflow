# SontoFlow — Online Examination Platform

SontoFlow is a modern, secure, multi-workspace online examination platform built with Node.js (Express 5), SQLite (`node:sqlite`), and responsive Vanilla HTML/CSS/JS.

## Features

- **Multiple Independent Administrators & Private Workspaces**: Every administrator creates their own account with a unique `SF-XXXXXX` workspace code and invite link. Subjects, questions, exams, students, scores, and violation logs are strictly isolated per workspace at both the API layer and via SQLite integrity triggers.
- **Administrator Dashboard**: Subject management, manual question editor, CSV/JSON bulk question upload with live preview and templates, timed exam builder with question/option randomisation, student management, retake authorisation, results analytics, CSV export, and monitoring review queue.
- **Student Dashboard & Exam Hall**: Workspace-bound registration, available exams grouped by subject, pre-exam instructions and monitoring rules notice, distraction-free timed exam hall with server-authoritative countdown, auto-save, keyboard shortcuts, automatic marking, immediate results, and exam history.
- **Fair Browser Monitoring**: Logs tab switches, window focus loss, and page leave attempts with deduplication and calm warnings. Automatically flags attempts for administrator review after the 3rd event.

## Local Development

Requires **Node.js 22.5+** (for built-in `node:sqlite`).

```bash
npm install
npm run seed   # Optional: creates two isolated demo workspaces
npm start      # Runs at http://localhost:3000
npm test       # Runs 44 API, RBAC, exam engine & tenant isolation tests
```

## Deploying on Render

1. Push this repository to GitHub.
2. Go to [render.com](https://render.com) → **New +** → **Web Service** (or **Blueprint** to use `render.yaml`).
3. Connect your `sontoflow` GitHub repository.
4. Ensure:
   - **Runtime**: `Node`
   - **Build Command**: `npm install`
   - **Start Command**: `node src/server.js`
   - **Environment Variable**: `NODE_VERSION` = `22.14.0` (or any Node 22.5+ version)
   - **Health Check Path**: `/api/health`
5. Click **Create Web Service** and share the generated `https://...onrender.com` URL with your administrators and students.

> **Important (Data Persistence):** Render's **Free** tier uses an ephemeral disk, which resets the SQLite file whenever the service restarts or redeploys. For permanent exam records, upgrade to a paid Render instance, attach a **Persistent Disk** (e.g., mounted at `/var/data`), and set the environment variable `SONTOFLOW_DB_PATH=/var/data/sontoflow.sqlite`.
