---
name: demo-media
description: Refresh the README demo GIFs when the user asks (錄示範、更新 README 的 GIF). Records the scenarios under scripts/demo, uploads the approved GIFs into the body of issue #5, swaps the URLs in both READMEs and commits.
compatibility: Needs the demo Chrome profile from scripts/demo/README.md, nix develop (ffmpeg, gifski), and gh 2.99+ logged in with a gho_/ghp_/github_pat_ token that can write to this repository.
---

# Demo media

The GIFs live as GitHub user attachments, not in git. Issue #5 holds exactly one copy of every current GIF in its body; nothing older is kept there. The issue stays closed and locked: edit its body, never comment on it. The READMEs link to the same URLs.

An upload can never be deleted, so upload only GIFs the user has approved.

## 1. Record

1. Start `pnpm dev` and `pnpm demo:chrome:headless` (both stay running), then for each scenario to refresh: `pnpm demo:record <name> && pnpm demo:render <name>`. Scenarios are the files in `scripts/demo/scenarios/`.
2. Check `scripts/demo/out/<name>/contact.png` for a beat that did not happen, then hand the GIFs to the user to watch. Judging how they look is the user's call.
3. Every scenario restores what it changed in `teardown`. If one fails partway, say what it was doing: `tagbar-edit` leaves its backup at `scripts/demo/out/tagbar-edit.backup.json` for a manual import in Settings → Data.

Done when the user approves the GIFs to publish.

## 2. Upload

1. Read the issue body: `gh issue view 5 --json body -q .body`.
2. The body is one section per scenario, in the order of the READMEs:

   ```markdown
   ### tagbar

   ![tagbar](https://github.com/user-attachments/assets/<id>)
   ```

   Write the new body to `/tmp/demo-media.md`: keep the sections of scenarios that were not refreshed as they are, and point each refreshed one at its local file, `![<name>](scripts/demo/out/<name>/demo.gif)`.
3. From the repository root, run `gh issue edit 5 --body-file /tmp/demo-media.md --attach scripts/demo/out/<name>/demo.gif` with one `--attach` per refreshed GIF. `gh` uploads each file and rewrites the matching local path to its URL.
4. Read the body again and check that every section now has a `https://github.com/user-attachments/assets/` URL.

Two 404s after the edit are expected and need no fix. A new URL takes a little while to become public. An old URL stops working for signed-out visitors once it leaves the issue body, so the Sleazy Fork description, and possibly the README on GitHub, show a broken image until they get the new URL. The gap is short and accepted: leave the old GIF out of the body and carry on.

Done when the issue body lists every scenario with a URL and no local paths.

## 3. README

1. For each refreshed scenario, replace its old URL (from the body read in step 2.1) with the new one in `README.md` and `README.zh-TW.md`. A scenario that has no place in the READMEs yet waits for the user to choose one.
2. Commit with a Traditional Chinese message per AGENTS.md, for example `docs(readme): 示範 GIF 換成目前版本的介面`. Pushing waits for the user.
3. Remind the user that the Sleazy Fork description is updated by hand.

Done when both READMEs point at the URLs in the issue body and the change is committed.
