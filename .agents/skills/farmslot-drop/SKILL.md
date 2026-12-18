---
name: farmslot-drop
description: Share live sandboxed HTML boards, reports, SVG diagrams, Markdown specs, images, links, and copy-ready snippets to Farmslot Drops across Command Center and Companion
compatibility: Claude, Codex, Cursor, Pi, and Markdown skill runners with shell access
metadata:
  package: '@farmslot/skills'
allowed-tools: Bash(farmslot:*)
---

# Farmslot Drop

Push live sandboxed HTML boards/reports, SVG diagrams, Markdown specs, images (`html`, `svg`, `md`, `png`, `jpg`, `webp`), links, or copy-ready snippets directly to the operator's **Farmslot Drops** hub in Command Center (`#drops`) and Companion (`/drops`).

## When to Use

Use `farmslot drop` whenever a visual board, diagram, HTML report, Markdown summary, screenshot, link, or copy-ready snippet is easier to inspect on phone or desktop than raw terminal output.

## Commands

### Share a sandboxed artifact file (HTML / SVG / Markdown / Image)

```bash
farmslot drop --file ./report.html \
  --label "Daily Ops Board" \
  --slug ops-board \
  --tag ops --tag daily
```

- Supported extensions: `.html`, `.htm`, `.svg`, `.md`, `.png`, `.jpg`, `.jpeg`, `.webp`.
- Maximum file size: **5 MiB**.
- Pass `--slug <slug>` (lowercase `[a-z0-9][a-z0-9-]{0,63}`) for live-updating canonical pages: pushing again with the same slug updates the drop in place and keeps its `/drops/<slug>` URL stable.
- Pass repeatable `--tag <tag>` (up to 8 lowercase tags) for quick filtering.
- In chat, share the CLI's `viewUrl`, for example [Daily Ops Board](farmslot://view/#drops?drop=ops-board). The app uses the reader's gateway access. The HTTP `url` remains available to authenticated clients. Never share a temporary grant.

### Share a link or text snippet

```bash
farmslot drop --link "https://github.com/owner/repo/pull/123" --label "Ready for review"
echo "copy-ready command or draft" | farmslot drop --label "Release command" --tag release
```

## Source Attribution

`farmslot drop` automatically records which lane or agent sent the drop:

1. Explicit `--source <name>` and `--source-kind <tmux|copilot|worker|cli>` override auto-detection.
2. Otherwise `FARMSLOT_SESSION_LABEL` / `FARMSLOT_RUN_ID` (`copilot` / `worker`), then active `tmux` session (`tmux`), then `cli`.

## Artifact Authoring Rules

- Make HTML and SVG artifacts **self-contained**: inline CSS and JS directly in the file.
- Gateway serves artifacts inside a strict sandbox (`Content-Security-Policy: sandbox allow-scripts; default-src 'none'; style-src 'unsafe-inline' data:; img-src data: blob:; font-src data:; script-src 'unsafe-inline'`). External CDN scripts, stylesheets, and `fetch()` calls are blocked by design.
- Keep drop titles concise (`--label`, max 120 chars) and avoid embedding credentials or secrets in dropped content.
