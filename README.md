# Agent File Check

Check the CLAUDE.md, CLAUDE.local.md, AGENTS.md, GEMINI.md and Cursor rules files in your vault before your coding agent reads them.

If you run Claude Code, Gemini CLI, Cursor (or another coding agent) inside your vault, these files decide what the agent knows. A broken import fails silently: the agent simply never sees that file. This plugin finds those problems and takes you to the exact line.

## What it checks

| Finding | Why it matters |
| --- | --- |
| `@path` import that points to a file that does not exist | Nothing is imported. Relative paths start from the folder of the file that holds the import, not from the vault root. |
| Import path wrapped in quotes, like `@"Design Docs/a.md"` | A quoted path is not imported at all. Escape spaces with a backslash instead. |
| Import path with backslashes, like `@docs\style.md` | On Windows, a path with backslashes between folders is not loaded. Use forward slashes. |
| CLAUDE.md longer than 200 lines (adjustable) | The Claude Code docs advise under 200 lines per CLAUDE.md. Longer files use more context and are followed less reliably. |
| AGENTS.md with no CLAUDE.md next to it | Claude Code reads CLAUDE.md, not AGENTS.md. Add a CLAUDE.md containing `@AGENTS.md` to share the same instructions. |
| GEMINI.md `@path` import that points to a file that does not exist | Gemini CLI imports files the same way, relative to the file. A missing file is simply not loaded. |
| `.cursorrules` file | Cursor's docs mark it as legacy. Move the rules into `.cursor/rules/*.mdc` (Project Rules) or AGENTS.md. |
| `.cursor/rules/*.mdc` rule with no `alwaysApply: true`, no `globs` and no `description` | That is a Manual rule: Cursor only uses it when you mention it with @ in chat. If you meant it to load by itself, set one of the three. |
| `.mdc` frontmatter without a closing `---` line | Cursor cannot read the rule's settings. |

Imports inside code spans and fenced code blocks are skipped, as the agent skips them too. Tokens that are not file paths (such as `@team` or `@tanstack/react-query`) are ignored. Imports that point outside the vault (`~/...`, absolute paths) are not checked, because the plugin only reads inside your vault.

The rules follow the official Claude Code memory documentation (https://code.claude.com/docs/en/memory), the Gemini CLI memory import docs and the Cursor rules docs (https://docs.cursor.com/context/rules).

## How to use

- Click the check icon in the left ribbon, or run **Agent File Check: Check all agent instruction files** from the command palette. A window lists every agent file in the vault with its findings. Click a line number to jump there.
- Open any CLAUDE.md or AGENTS.md and the status bar shows how many findings it has. It updates as you type. Click it to see the details.
- **Check current file** runs the check on the open file only.
- **Renames and moves**: Obsidian's link updater only knows wikilinks and Markdown links, so an `@docs/a.md` import in CLAUDE.md keeps the old path when you rename `docs`. When a rename or move inside Obsidian leaves @imports pointing to the old place, a notice names the files right away (free). Pro updates them for you.
- Files in hidden folders (such as `.claude/CLAUDE.md`, `.cursorrules` and `.cursor/rules/`, also nested) are checked too.

## Settings

- **Line limit for CLAUDE.md**: default 200.
- **Status bar**: turn the status bar count on or off.
- **Watch renames and moves**: on by default. Turn off to skip the rename notice (and, with Pro, the automatic update).

## Pro (optional, paid)
All checks above are free and stay free. **Agent File Check Pro** (US$9, paid once, [get a key](https://machinebout.gumroad.com/l/agent-file-check-pro)) adds the features below. You can try the import fixes (Fix broken imports, and the Review fix button on the rename notice) **3 times for free**, with a full preview each time, before deciding.
- **Update @imports on rename**: rename or move a file or folder inside Obsidian and every CLAUDE.md, AGENTS.md and GEMINI.md import that pointed to it is rewritten to the new path (relative paths, `./` style and escaped spaces kept). Imports that were already broken, and files that moved together with their imports, are left alone. A notice lists each change.
- **Fix broken imports**: for renames done outside Obsidian (git mv, a terminal, or the agent itself). For every @import whose file is gone, Pro looks for a file with the same name elsewhere in the vault; when there is one clear match it proposes the new path. You see every change in a preview and nothing is written until you press Apply.
- **Sync agent files from AGENTS.md**: keep one AGENTS.md as the source. For every folder with an AGENTS.md, Pro shows a preview, then creates or fixes CLAUDE.md and GEMINI.md so they import it (`@AGENTS.md`). Existing text is never removed; the import line is added at the top.
- **Copy report as Markdown**: the findings as a checklist, ready for an issue, a pull request or a note.
- A **Vault Kit** zip: an AGENTS.md written for Obsidian vaults, CLAUDE.md and GEMINI.md pointers, four Claude Code custom commands and a Cursor rule.

Paste the key in Settings > Agent File Check > License key and press Verify.

## Privacy and network use
The checks run fully offline. The only network request is the license check with Gumroad's license API (api.gumroad.com), sent once when you press Verify, containing only the key. No telemetry, no account needed for the free checks. The checks only read files. Only three Pro features write: Sync and Fix broken imports, each after you press Apply in its preview, and Update @imports on rename, which changes only the import paths affected by a move you made (turn it off in Settings).

## Install

From Obsidian: Settings, Community plugins, Browse, search for "Agent File Check".

Manual: download `main.js`, `manifest.json` and `styles.css` from the latest release into `<vault>/.obsidian/plugins/agent-file-check/`, then enable the plugin.

## Further reading

- Free plugin from the same author: [Agent Config Check](https://community.obsidian.md/plugins/agent-config-check) checks `.mcp.json`, settings.json hooks and permission rules, subagents and skills.
- Free guide: [CLAUDE.md best practices](https://machinebout.github.io/claude-md-best-practices/)
- Paid, optional, from the same author: [Claude Code Team Guardrails](https://machinebout.gumroad.com/l/claude-code-team-guardrails), ready made settings and hooks for teams. The plugin works fully without it.

Independent project, not made or endorsed by Anthropic, Google, Anysphere (Cursor) or Obsidian.

## License

MIT

## Support

This plugin is free and stays free. If it saves you time, you can leave a tip of any amount here: https://machinebout.gumroad.com/l/support-obsidian-plugins . A tip unlocks nothing; it helps pay for fixes and new features.
