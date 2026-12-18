---
name: farmslot-session
description: Share results and attribute work from a native chat session
metadata:
  package: '@farmslot/skills'
---

# Sharing results in chat

Use `farmslot drop --file report.html --label "Report" --slug report --json` to share a self-contained artifact. Share the returned `viewUrl` as [Report](farmslot://view/#drops?drop=report). The app opens the drop using the reader's gateway access. Never paste credentials or temporary grants.

Use `farmslot://view/#...` for other shareable app views. Keep `FARMSLOT_SESSION_LABEL` intact for source attribution. If it is absent, use `--source` with a known session name or let the CLI detect the source.
