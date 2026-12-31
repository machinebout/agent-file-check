"use strict";
// Agent File Check: checks CLAUDE.md, CLAUDE.local.md and AGENTS.md files in a vault.
// Rules follow the Claude Code memory docs (code.claude.com/docs/en/memory):
// imports are "@path" tokens, relative to the file that holds them; quoted paths are not imported;
// backslash separators are not loaded on Windows; code spans and fenced blocks are skipped;
// the docs advise under 200 lines per CLAUDE.md; Claude Code reads CLAUDE.md, not AGENTS.md.
const obsidian = require("obsidian");

// GEMINI.md (Gemini CLI) uses the same "@path" imports, relative to the file. Cursor: .cursorrules is legacy;
// .cursor/rules/*.mdc rules load by alwaysApply, globs or description, otherwise only when @-mentioned (Manual).
const NAMES = ["CLAUDE.md", "CLAUDE.local.md", "AGENTS.md", "GEMINI.md"];
const DEFAULTS = { lineLimit: 200, statusBar: true };

function isCursorRule(p) {
  return /(^|\/)\.cursor\/rules\/.+\.mdc$/.test(p);
}

function checkCursor(text, p) {
  if (baseOf(p) === ".cursorrules") {
    return [{ level: "info", line: 1, text: "Cursor's docs mark .cursorrules as legacy. Move these rules into .cursor/rules/*.mdc files (Project Rules) or an AGENTS.md file." }];
  }
  const lines = String(text).split(/\r?\n/);
  const manual = "This is a Manual rule: Cursor only uses it when you mention it with @ in chat. To load it automatically, set alwaysApply: true, add globs, or add a description so the agent can pick it.";
  if (!lines.length || lines[0].trim() !== "---") return [{ level: "info", line: 1, text: "No frontmatter. " + manual }];
  let end = -1;
  for (let i = 1; i < lines.length; i++) if (lines[i].trim() === "---") { end = i; break; }
  if (end < 0) return [{ level: "warn", line: 1, text: "The frontmatter is never closed with a --- line, so Cursor cannot read description, globs or alwaysApply." }];
  const fm = {};
  let last = null;
  for (let i = 1; i < end; i++) {
    const m = /^([A-Za-z]+)\s*:\s*(.*)$/.exec(lines[i]);
    if (m) { last = m[1]; fm[last] = m[2].trim(); }
    else if (last && /^\s+-\s*\S/.test(lines[i])) fm[last] = (fm[last] || "") + " list";
  }
  const strip = (v) => String(v || "").replace(/^[\s"'\[]+|[\s"'\]]+$/g, "");
  const always = /^true$/i.test(strip(fm.alwaysApply));
  if (!always && !strip(fm.globs) && !strip(fm.description)) return [{ level: "info", line: 2, text: manual }];
  return [];
}

function looksLikeFile(t) {
  if (/^(\.{1,2}\/|~\/|\/|[A-Za-z]:[\\/])/.test(t)) return true;
  return /\.[A-Za-z0-9]{1,8}$/.test(t) && !/^https?:/i.test(t);
}

function dirOf(p) {
  const i = p.lastIndexOf("/");
  return i < 0 ? "" : p.slice(0, i);
}

function baseOf(p) {
  return p.slice(p.lastIndexOf("/") + 1);
}

// Resolves an import against the vault. Returns null when the target is outside the vault.
function resolveInVault(tok, filePath) {
  const p = tok.replace(/\\ /g, " ");
  if (/^(~\/|\/|[A-Za-z]:\/)/.test(p)) return null;
  const parts = (dirOf(filePath) ? dirOf(filePath).split("/") : []).concat(p.split("/"));
  const out = [];
  for (const part of parts) {
    if (part === "" || part === ".") continue;
    if (part === "..") {
      if (!out.length) return null;
      out.pop();
    } else out.push(part);
  }
  return out.join("/");
}

function scan(text, filePath, lineLimit) {
  const found = [];
  const lines = String(text).split(/\r?\n/);
  let fence = null;
  lines.forEach((raw, i) => {
    const f = /^\s{0,3}(`{3,}|~{3,})/.exec(raw);
    if (f) {
      if (!fence) fence = f[1].charAt(0);
      else if (f[1].charAt(0) === fence) fence = null;
      return;
    }
    if (fence) return;
    const line = raw.replace(/(`+)[^`]*?\1/g, (m) => " ".repeat(m.length));
    const re = /(^|\s)@((?:\\ |[^\s])+)/g;
    let m;
    while ((m = re.exec(line)) !== null) {
      const tok = m[2];
      if (/^["']/.test(tok)) {
        const start = m.index + m[1].length + 1;
        const end = line.indexOf(tok.charAt(0), start + 1);
        const shown = end > 0 ? line.slice(start, end + 1) : tok;
        if (end > 0) re.lastIndex = end + 1;
        found.push({ level: "warn", line: i + 1, text: "@" + shown + ": a path wrapped in quotes is not imported at all. Remove the quotes and escape spaces with a backslash." });
        continue;
      }
      const bare = tok.replace(/[.,;:!?)\]]+$/, "");
      if (!looksLikeFile(bare)) continue;
      if (/\\(?! )/.test(bare)) {
        found.push({ level: "warn", line: i + 1, text: "@" + bare + ": on Windows, import paths need forward slashes. With backslashes between folders the file is not loaded." });
        continue;
      }
      found.push({ level: "import", line: i + 1, tok: tok, bare: bare });
    }
  });
  if (/^CLAUDE(\.local)?\.md$/.test(baseOf(filePath)) && lines.length > lineLimit) {
    found.push({ level: "info", line: lineLimit + 1, text: lines.length + " lines. The Claude Code docs advise under 200 lines per CLAUDE.md: longer files use more context and are followed less reliably. Move parts into .claude/rules/ files." });
  }
  return found;
}

class AgentFileCheck extends obsidian.Plugin {
  async onload() {
    this.settings = Object.assign({}, DEFAULTS, await this.loadData());
    this.lastResults = [];
    this.addRibbonIcon("file-check", "Check agent instruction files", () => this.checkAll());
    this.addCommand({ id: "check-all", name: "Check all agent instruction files", callback: () => this.checkAll() });
    this.addCommand({
      id: "check-current",
      name: "Check current file",
      checkCallback: (checking) => {
        const f = this.app.workspace.getActiveFile();
        if (!f || NAMES.indexOf(f.name) < 0) return false;
        if (!checking) this.checkFiles([f.path]).then((r) => new ResultModal(this.app, this, r).open());
        return true;
      }
    });
    this.addSettingTab(new SettingTab(this.app, this));
    this.status = this.addStatusBarItem();
    this.status.addClass("afc-status");
    this.status.onClickEvent(() => new ResultModal(this.app, this, this.lastResults).open());
    this.registerEvent(this.app.workspace.on("file-open", () => this.updateStatus()));
    this.registerEvent(this.app.vault.on("modify", (f) => {
      const a = this.app.workspace.getActiveFile();
      if (a && f.path === a.path) this.scheduleStatus();
    }));
    this.app.workspace.onLayoutReady(() => this.updateStatus());
  }

  scheduleStatus() {
    if (this.timer) window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.updateStatus(), 800);
  }

  async updateStatus() {
    const f = this.app.workspace.getActiveFile();
    if (!this.settings.statusBar || !f || NAMES.indexOf(f.name) < 0) {
      this.status.setText("");
      this.status.hide();
      return;
    }
    const r = await this.checkFiles([f.path]);
    this.lastResults = r;
    const n = r.reduce((s, x) => s + x.items.length, 0);
    this.status.show();
    this.status.setText(f.name + ": " + (n ? n + (n === 1 ? " issue" : " issues") : "no issues"));
  }

  async listTargets() {
    const paths = this.app.vault.getFiles().filter((f) => NAMES.indexOf(f.name) >= 0).map((f) => f.path);
    // Dot folders are not indexed by the vault, so look for .claude/CLAUDE.md directly.
    const adapter = this.app.vault.adapter;
    const dirs = [""].concat(this.app.vault.getAllLoadedFiles().filter((f) => f instanceof obsidian.TFolder && !f.isRoot()).map((f) => f.path));
    for (const d of dirs) {
      const pre = d ? d + "/" : "";
      for (const name of [".claude/CLAUDE.md", ".cursorrules"]) {
        const p = obsidian.normalizePath(pre + name);
        if (paths.indexOf(p) < 0 && (await adapter.exists(p))) paths.push(p);
      }
      await this.listRules(obsidian.normalizePath(pre + ".cursor/rules"), paths, 0);
    }
    return paths.sort();
  }

  // Dot folders are not indexed either, so walk .cursor/rules with the adapter.
  async listRules(dir, paths, depth) {
    if (depth > 4) return;
    try {
      if (!(await this.app.vault.adapter.exists(dir))) return;
      const l = await this.app.vault.adapter.list(dir);
      for (const f of l.files) if (isCursorRule(f) && paths.indexOf(f) < 0) paths.push(f);
      for (const sub of l.folders) await this.listRules(sub, paths, depth + 1);
    } catch (e) {
      // unreadable folder: skip
    }
  }

  async checkFiles(paths) {
    const adapter = this.app.vault.adapter;
    const results = [];
    for (const p of paths) {
      let text;
      try {
        text = await adapter.read(p);
      } catch (e) {
        continue;
      }
      if (baseOf(p) === ".cursorrules" || isCursorRule(p)) {
        results.push({ path: p, items: checkCursor(text, p) });
        continue;
      }
      const gemini = baseOf(p) === "GEMINI.md";
      const items = [];
      for (const it of scan(text, p, this.settings.lineLimit)) {
        if (gemini && it.level === "warn") continue; // quote and backslash rules are Claude Code specific
        if (it.level !== "import") {
          items.push(it);
          continue;
        }
        const a = resolveInVault(it.tok, p);
        const b = resolveInVault(it.bare, p);
        if (a === null || b === null) continue; // outside the vault, cannot be checked here
        if (!(await adapter.exists(a)) && !(await adapter.exists(b))) {
          items.push({ level: "warn", line: it.line, text: "@" + it.bare + ": no such file, so nothing is imported. Relative import paths start from the folder of this file, not from the working directory." });
        }
      }
      if (baseOf(p) === "AGENTS.md") {
        const claude = obsidian.normalizePath((dirOf(p) ? dirOf(p) + "/" : "") + "CLAUDE.md");
        if (!(await adapter.exists(claude))) {
          items.push({ level: "info", line: 1, text: "Claude Code reads CLAUDE.md, not AGENTS.md. To share these instructions, add a CLAUDE.md next to it containing the line @AGENTS.md" });
        }
      }
      results.push({ path: p, items: items });
    }
    return results;
  }

  async checkAll() {
    const paths = await this.listTargets();
    if (!paths.length) {
      new obsidian.Notice("No CLAUDE.md, AGENTS.md, GEMINI.md or Cursor rules files found in this vault.");
      return;
    }
    const r = await this.checkFiles(paths);
    new ResultModal(this.app, this, r).open();
  }

  async saveSettings() {
    await this.saveData(this.settings);
    this.updateStatus();
  }
}

class ResultModal extends obsidian.Modal {
  constructor(app, plugin, results) {
    super(app);
    this.plugin = plugin;
    this.results = results || [];
  }

  onOpen() {
    const el = this.contentEl;
    el.empty();
    el.addClass("afc-modal");
    const total = this.results.reduce((s, x) => s + x.items.length, 0);
    el.createEl("h2", { text: "Agent file check" });
    el.createEl("p", { text: this.results.length + (this.results.length === 1 ? " file checked, " : " files checked, ") + total + (total === 1 ? " finding." : " findings.") });
    for (const r of this.results) {
      const box = el.createDiv({ cls: "afc-file" });
      const head = box.createEl("div", { cls: "afc-path", text: r.path + (r.items.length ? "" : "  (ok)") });
      head.toggleClass("afc-ok", !r.items.length);
      for (const it of r.items) {
        const row = box.createDiv({ cls: "afc-row afc-" + it.level });
        row.createSpan({ cls: "afc-tag", text: it.level === "warn" ? "WARN" : "INFO" });
        const link = row.createEl("a", { cls: "afc-line", text: "line " + it.line });
        link.addEventListener("click", () => this.openAt(r.path, it.line));
        row.createSpan({ cls: "afc-text", text: it.text });
      }
    }
  }

  async openAt(path, line) {
    const f = this.app.vault.getAbstractFileByPath(path);
    if (!(f instanceof obsidian.TFile)) {
      new obsidian.Notice(path + " is in a hidden folder. Open it with another editor.");
      return;
    }
    await this.app.workspace.getLeaf(false).openFile(f, { eState: { line: Math.max(0, line - 1) } });
    this.close();
  }

  onClose() {
    this.contentEl.empty();
  }
}

class SettingTab extends obsidian.PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    const el = this.containerEl;
    el.empty();
    new obsidian.Setting(el)
      .setName("Line limit for CLAUDE.md")
      .setDesc("Show a note when a CLAUDE.md file is longer than this. The Claude Code docs advise under 200 lines.")
      .addText((t) => t.setValue(String(this.plugin.settings.lineLimit)).onChange(async (v) => {
        const n = parseInt(v, 10);
        if (n > 0) {
          this.plugin.settings.lineLimit = n;
          await this.plugin.saveSettings();
        }
      }));
    new obsidian.Setting(el)
      .setName("Status bar")
      .setDesc("Show the number of findings when an agent instruction file is open.")
      .addToggle((t) => t.setValue(this.plugin.settings.statusBar).onChange(async (v) => {
        this.plugin.settings.statusBar = v;
        await this.plugin.saveSettings();
      }));
  }
}

module.exports = AgentFileCheck;
module.exports._test = { scan: scan, resolveInVault: resolveInVault, looksLikeFile: looksLikeFile, checkCursor: checkCursor };
