# Sponsor Growth Center: how to run this submission

Challenge B (sponsorship cash), Mumbai. This zip is the complete working product: the analytics dashboard, the management tool and the AI Copilot, plus its database. Nothing needs to be hosted or signed up for, apart from a Gemini key for the Copilot.

## Quick start (about 5 minutes, mostly one-time)

Requirements: **Node.js 20 or newer** (`node -v`).

```bash
npm install
npm run demo
```

`npm run demo` builds the app once (1–3 minutes), then serves it. When it prints **Ready**, open **http://localhost:3000** and sign in with one of the accounts below. After that, pages load in under a second. Next time, `npm start` skips the build.

Use `npm run dev` only to edit code. It compiles each page on first visit, which can take a minute or more per page on a slower machine.

**Run only one copy at a time.** The database allows one running app; a second copy shows an "already in use" message. Stop the app with **Ctrl+C**, which closes the database cleanly.

### AI Copilot key
The Copilot uses Google Gemini. Create a free key at https://aistudio.google.com/apikey and put it in a file named `.env.local` next to `package.json`:

```
GEMINI_API_KEY=your-key-here
```

Restart `npm run dev` after adding it. Everything except the Copilot works without a key. The free tier allows about 5 requests a minute, and one answer can use 2–3. If you see "wait a minute", the app has already retried and fallen back to a lighter model.

## Logins

| Username | Password | Role | What they see |
|---|---|---|---|
| `admin` | `admin123` | Admin (growth lead) | Team Command Center, Admin console (users, team performance, activity log), every member's dashboard; can change everything |
| `riya` | `team123` | Team member (Riya Kapoor, T01) | Own "My dashboard"; read-only team overview; can change only their own deals and tasks |
| `kabir` | `team123` | Team member (Kabir Shah, T02) | Same as above |
| `meera` | `team123` | Team member (Meera Iyer, T03) | Same as above |
| `nisha` | `team123` | Team member (Nisha Rao, T05) | Same as above |

Passwords can be changed on the Account page or reset by the admin in the Admin console.

## The data

- **The database is included** as `data/db-snapshot.tgz`: a snapshot of the app's embedded Postgres (PGlite, which runs inside the app with no server to install). On first start the app restores it into a `.pglite-data/` folder, which then holds the original sponsor dataset, the login accounts and every change made in the app, across restarts.
- The original dataset is `data/Sponsor Dataset.xlsx`, and the JSON copies used to load it are in `data/seed/`.
- **Data & Rules → Reset data** (admin) restores the original dataset and keeps the accounts.
- Deleting the `.pglite-data` folder restores the snapshot again on the next start. If the folder is ever damaged (for example, the process was killed mid-write), the app moves it aside and restores automatically. Stop the server with Ctrl+C so it closes the database cleanly.

## Things to try

1. As **admin**, open the Command Center, change the "Data as of" date, and watch every number recalculate with nothing from later dates leaking in.
2. On **Pipeline & Cash**, move a deal to Confirmed and log a cash receipt. The dashboard, Campaigns and Copilot all update.
3. Ask the **Copilot**: "Are we on track?", then "Which campaigns should we stop?", then "Create tasks for the top 2 actions". Click **Confirm** and the tasks appear under Tasks. Then ask "How much cash have we collected?" and "Why did we lose deals?", which shows how it handles data limits.
4. Sign in as **meera**: My dashboard shows only her deals. Try changing someone else's deal; it's refused.

`README.md` has the full write-up: strategy (Part 1), metric definitions, architecture, testing and limitations.
