# mermade

A Mermaid diagram editor organised into **projects**. Each project holds any
number of diagrams of any type (flowcharts, sequence, ER, Gantt, architecture…)
plus markdown docs with several diagrams inline. Everything autosaves to a small
server on **helixmon**, so the same projects open on the laptop and the iPad.

**Live at:** https://helixmonitor.taila7c246.ts.net:8443. Your device must be
connected to Tailscale to open it.

---

## Contents

- [Using it](#using-it)
- [How it's put together](#how-its-put-together)
- [Making changes (on the laptop)](#making-changes-on-the-laptop)
- [Shipping changes to helixmon](#shipping-changes-to-helixmon)
- [First-time setup on helixmon](#first-time-setup-on-helixmon)
- [Troubleshooting](#troubleshooting)
- [Backups](#backups)

---

## Using it

### Projects and diagrams
- The **project switcher** at the top of the sidebar changes project, creates one,
  renames, exports or deletes it.
- **New diagram** (button, `+` in the sidebar, or `Alt+N`) starts from a template.
- The **project overview** shows every diagram as a thumbnail. Filter by type with
  the chips.
- **Import:** drag `.mmd` / `.md` files or a whole folder onto the app, or use
  *Import folder as project* from the project menu.
- **Export:** the Export menu has SVG, PNG, copy as image, copy as a Markdown
  block, the raw file, or the whole project as a `.zip`.

### Saving
- There is no Save button. Edits reach the server about a second after you stop
  typing. The chip in the top bar shows **Saved / Saving… / Offline**.
- When the server is unreachable, edits stay in the browser and are sent once it's back.
- **Ctrl+S** names a version. Named versions are kept forever.
- Click the save chip to open **Version history**, where you can preview or
  restore any version. A restore can be undone with Ctrl+Z.
- If the same diagram was saved from another device while you were editing,
  you're asked which copy to keep. The other one goes into history, so nothing
  is lost.

### Shortcuts

| Keys | Action |
| --- | --- |
| `Ctrl+K` | Search diagrams, templates, projects, commands |
| `Alt+N` | New diagram from a template |
| `Ctrl+S` | Name this version |
| `Ctrl+B` | Toggle sidebar |
| `Ctrl+Shift+E` | Export SVG |
| `Ctrl+F` | Find / replace in the editor |
| `Ctrl+scroll` / pinch | Zoom the preview (drag or scroll to pan, `0` to fit) |

### iPad
Open the link in Safari, then **Share → Add to Home Screen** to install it as a
full-screen app. A row of keys above the keyboard types the awkward Mermaid
symbols (`-->`, `->>`, `[ ]`, `{ }`, `|`, `%%`). Pinch to zoom the preview.
The **Code / Split / Preview** switch gives either pane the whole screen.

---

## How it's put together

```
server/         Node server, no dependencies: serves the app + a JSON API
  index.js      routes, storage, version history
  zip.js        project .zip export
src/            front end (Vite, CodeMirror 6, mermaid)
  main.js       app state, routing, autosave, sidebar, overview, history
  editor.js     CodeMirror setup + Mermaid/Markdown highlighting
  preview.js    rendering, pan/zoom/pinch, SVG/PNG export
  palette.js    Ctrl+K command palette
  templates.js  starter diagrams + diagram-type info
  ui.js         menus, dialogs, toasts, icons
  style.css
public/         icons, favicon, PWA manifest
legacy/         the old single-file version, kept for reference
Dockerfile, docker-compose.yml
```

### Where your diagrams live
Plain files on helixmon, in `~/mermade/data/`:

```
data/
  homelab-rebuild/                 one folder per project
    .mermade.json                  name, colour, description
    Onboarding flow.mmd
    Service notes.md
    .history/
      Onboarding flow.mmd/         autosaves (one per 5 min, last 60 kept) + named versions
  .trash/                          anything deleted in the app ends up here
```

You can copy folders of `.mmd` / `.md` files straight into `data/`. Each folder
appears as a project on the next refresh.

### Ports

| Where | Port | What |
| --- | --- | --- |
| Inside the container | 8080 | mermade's server (always 8080) |
| helixmon | 127.0.0.1:8090 | mapped from the container (8080 is taken by the job-app service) |
| Tailnet | https://…ts.net:8443 | `tailscale serve` → 8090. Port 443 already serves another app on 8765 |
| Laptop dev | 8787 / 5173 | `npm run server` / `npm run dev` |

---

## Making changes (on the laptop)

The code lives in `~/Projects/mermade_editor`. `node_modules` isn't kept around,
so install it first:

```bash
cd ~/Projects/mermade_editor
npm install
```

Then run both halves, each in its own terminal tab:

```bash
npm run server     # API on http://localhost:8787, data in ./data
```

```bash
npm run dev        # app on http://localhost:5173, reloads as you edit
```

Open http://localhost:5173. Local test projects go in `./data`, which is
git-ignored and never sent to helixmon.

Before shipping, check that it builds:

```bash
npm run build
```

When you're done you can free the space again with `rm -rf node_modules dist`.

---

## Shipping changes to helixmon

**1. Copy the code over** (from the laptop):

```bash
rsync -av --exclude node_modules --exclude dist --exclude data --exclude legacy \
  ~/Projects/mermade_editor/ helixmon:~/mermade/
```

The excludes matter, `data` most of all: without it, rsync would copy your
laptop's test data onto the server.

**2. Rebuild and restart** (on helixmon):

```bash
ssh helixmon
cd ~/mermade && docker compose up -d --build
```

Your diagrams in `~/mermade/data` are untouched by a rebuild.

**3. Reload the page.** Do a hard refresh (Ctrl+Shift+R) if you still see the old
version. On the iPad, close the app and reopen it.

---

## First-time setup on helixmon

This has already been done. It's here in case you rebuild the server.

```bash
# 1. copy the code (from the laptop): see "Shipping changes" step 1

# 2. on helixmon: make the data folder writable by the container (it runs as uid 1000)
cd ~/mermade && mkdir -p data && sudo chown 1000:1000 data

# 3. build and start
docker compose up -d --build
curl -s localhost:8090/api/health        # → {"ok":true,"dataDir":"/data"}

# 4. publish to the tailnet over HTTPS (443 is already used by another app)
sudo tailscale serve --bg --https=8443 8090
tailscale serve status                   # shows the link
```

The container is bound to `127.0.0.1` only. It can't be reached from your LAN
or the internet, only through Tailscale.

---

## Troubleshooting

Test one layer at a time. These were the real fixes during the first deploy.

| Symptom | Check | Fix |
| --- | --- | --- |
| Blank page / **502 Bad Gateway** | `curl -sS -o /dev/null -w '%{http_code}\n' https://helixmonitor.taila7c246.ts.net:8443/` from the laptop | 502 means Tailscale is fine but nothing answers on 8090. Check the next rows. |
| Container not running | `cd ~/mermade && docker compose ps -a` | `Exited`/`Restarting` → `docker compose logs --tail 40` |
| Running but still 502 | `PORTS` column in `docker compose ps` | Must read `127.0.0.1:8090->8080/tcp`. In `docker-compose.yml` the right-hand number is always **8080**. Then `docker compose up -d`. |
| Works on helixmon, not elsewhere | `curl -s localhost:8090/api/health` on helixmon | If that works, check `tailscale serve status` and that Tailscale is switched on on the device |
| "Can't save" / permission errors | `docker compose logs --tail 40` | `sudo chown -R 1000:1000 ~/mermade/data` |
| Port already in use | `sudo ss -ltnp \| grep ':8090'` | Pick a free port, change the left number in `docker-compose.yml`, and update `tailscale serve` |
| Old version after an update | n/a | Hard refresh (Ctrl+Shift+R) |

Live server logs: `cd ~/mermade && docker compose logs -f` (Ctrl+C to stop watching).

---

## Backups

Everything is in `~/mermade/data` on helixmon, as plain files. Copying that folder
is a complete backup. For example, from the laptop:

```bash
rsync -av helixmon:~/mermade/data/ ~/Backups/mermade-data/
```

A single project can also be downloaded from the app as a `.zip` (project menu →
*Export project*).
