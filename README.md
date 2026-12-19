# mermade

A Mermaid diagram editor organised into **projects**. Each project holds any
number of diagrams of any type, plus markdown docs with diagrams inline.
Everything autosaves to a small server, so the same projects open on the laptop
and the iPad.

## How it's put together

```
server/       Node server (no dependencies): serves the app + a JSON API
src/          front end (Vite, CodeMirror 6, mermaid)
data/         your projects, as plain folders  (created on first run, git-ignored)
legacy/       the previous single-file version, kept for reference
```

Storage is plain files:

```
data/
  homelab-rebuild/
    .mermade.json          name, colour, description
    Onboarding flow.mmd
    Service notes.md
    .history/
      Onboarding flow.mmd/ autosaves (one per 5 min, last 60 kept) + named versions
  .trash/                  anything deleted from the app lands here, never erased
```

You can copy folders of `.mmd` / `.md` files straight into `data/`. Each folder
shows up as a project. You can also back the directory up, or put it under git.

## Saving

- No Save button. Edits reach the server about a second after you stop typing.
  The chip in the top bar shows **Saved / Saving… / Offline**.
- Offline edits are kept in the browser and sent when the server is back.
- **Ctrl+S** names a version. Named versions are kept forever. Click the save
  chip to open **Version history**, where you can preview or restore any version.
- If the same diagram was saved from another device while you were editing,
  you're asked which to keep. The other copy goes into history, so nothing
  is lost.

## Shortcuts

| Keys | Action |
| --- | --- |
| Ctrl+K | Search diagrams, templates, projects, commands |
| Alt+N | New diagram from a template |
| Ctrl+S | Name this version |
| Ctrl+B | Toggle sidebar |
| Ctrl+Shift+E | Export SVG |
| Ctrl+scroll / pinch | Zoom preview · drag or scroll to pan · `0` fits |

## Develop locally

```bash
npm install
npm run server     # API on :8787 (data in ./data)
npm run dev        # app on :5173, proxies /api to :8787
```

## Deploy on helixmon (Docker + Tailscale)

On helixmon, with Docker and Tailscale already running:

```bash
git clone <this repo> ~/mermade && cd ~/mermade   # or rsync the folder over
mkdir -p data && sudo chown 1000:1000 data       # container runs as uid 1000
docker compose up -d --build
```

The container listens on `127.0.0.1:8090` only (8080 is taken by job_app), so it isn't exposed on the
LAN. Publish it to your tailnet with HTTPS:

```bash
sudo tailscale serve --bg 8090
tailscale serve status     # shows https://helixmon.<your-tailnet>.ts.net
```

Open that address on the laptop or iPad. On the iPad, **Share → Add to Home
Screen** installs it as a full-screen app.

> HTTPS matters. "Copy as image" and the home-screen app need a secure
> origin, and `tailscale serve` provides one with a real certificate.

### Moving your existing diagrams

Drag a folder of `.mmd` / `.md` files onto the app, or use **Import folder as
project** from the project menu. Alternatively, copy the folders into
`~/mermade/data/` on helixmon. They show up on the next refresh.

### Updating

```bash
cd ~/mermade && git pull && docker compose up -d --build
```

### Backups

Back up `~/mermade/data`. It's just files.
