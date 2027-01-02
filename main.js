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
const DEFAULTS = { lineLimit: 200, statusBar: true, watchRenames: true, licenseKey: "", pro: false, freeFixesUsed: 0 };
const AFC_FREE_FIXES = 3;

// ---- Agent File Check Pro (optional, paid once): Sync agent files + Copy report as Markdown ----
const AFC_PRO_PRODUCT_ID = "dWjDMCG9GG-iupbyE462xw==";
const AFC_PRO_URL = "https://machinebout.gumroad.com/l/agent-file-check-pro";
const IMPORT_RE = /^[ \t]*@(\.\/)?AGENTS\.md[ \t]*$/m;

// What Sync does to one CLAUDE.md or GEMINI.md next to an AGENTS.md. text = null when the file is missing.
function syncAction(text) {
  if (text === null || text === undefined) return { action: "create", text: "@AGENTS.md\n" };
  if (IMPORT_RE.test(text)) return { action: "ok", text: text };
  if (!text.trim()) return { action: "fill", text: "@AGENTS.md\n" };
  return { action: "prepend", text: "@AGENTS.md\n\n" + text };
}

function reportMarkdown(results) {
  const total = results.reduce((n, r) => n + r.items.length, 0);
  const out = ["## Agent file check", "", results.length + (results.length === 1 ? " file checked, " : " files checked, ") + total + (total === 1 ? " finding." : " findings."), ""];
  for (const r of results) {
    if (!r.items.length) { out.push("- [x] `" + r.path + "`: no issues"); continue; }
    for (const it of r.items) out.push("- [ ] `" + r.path + "` line " + it.line + " (" + (it.level === "warn" ? "WARN" : "INFO") + "): " + it.text);
  }
  return out.join("\n") + "\n";
}

async function verifyAfcLicense(key) {
  const k = String(key || "").trim();
  if (!k) return { ok: false, msg: "Paste the license key from your receipt first." };
  try {
    const r = await obsidian.requestUrl({
      url: "https://api.gumroad.com/v2/licenses/verify",
      method: "POST",
      contentType: "application/x-www-form-urlencoded",
      body: "product_id=" + encodeURIComponent(AFC_PRO_PRODUCT_ID) + "&license_key=" + encodeURIComponent(k) + "&increment_uses_count=false",
      throw: false
    });
    let j = null;
    try { j = r.json; } catch (e) { j = null; }
    const p = j && j.purchase;
    if (j && j.success && p && !p.refunded && !p.chargebacked && !p.disputed) return { ok: true, msg: "Pro is on. Thank you!" };
    return { ok: false, msg: "This key was not accepted. Check it against your receipt email." };
  } catch (e) {
    return { ok: false, msg: "Could not reach the license check. Are you online?" };
  }
}

class ProModal extends obsidian.Modal {
  constructor(app, plugin) { super(app); this.plugin = plugin; }
  onOpen() {
    const c = this.contentEl;
    c.empty();
    c.createEl("h3", { text: "Agent File Check Pro" });
    if (this.plugin.freeFixesLeft() === 0) c.createEl("p", { text: "You have used your " + AFC_FREE_FIXES + " free fixes. A license key unlocks unlimited fixes." });
    c.createEl("p", { text: "Pro updates @imports for you when you rename or move files or folders, fixes broken imports after moves outside Obsidian (preview first), and adds Sync agent files (one AGENTS.md as the source; CLAUDE.md and GEMINI.md are created or fixed to import it, with a preview first) and Copy report as Markdown, plus a Vault Kit of ready agent files for Obsidian vaults. The checks stay free." });
    const a = c.createEl("a", { text: "Get a license key (paid once, US$9)", href: AFC_PRO_URL });
    a.setAttr("target", "_blank");
    c.createEl("p", { text: "Already have a key? Paste it here. It is checked once with Gumroad's license service; nothing else is sent." });
    const inp = c.createEl("input", { type: "text", placeholder: "License key" });
    inp.addClass("afc-key");
    const msg = c.createDiv();
    const b = c.createEl("button", { text: "Verify", cls: "mod-cta" });
    b.addEventListener("click", async () => {
      msg.setText("Checking...");
      const r = await this.plugin.setLicense(inp.value);
      msg.setText(r.msg);
      if (r.ok) window.setTimeout(() => this.close(), 900);
    });
  }
  onClose() { this.contentEl.empty(); }
}

class SyncModal extends obsidian.Modal {
  constructor(app, plugin, plan) { super(app); this.plugin = plugin; this.plan = plan; }
  onOpen() {
    const c = this.contentEl;
    c.empty();
    c.addClass("afc-modal");
    c.createEl("h2", { text: "Sync agent files" });
    const todo = this.plan.filter((x) => x.action !== "ok");
    if (!this.plan.length) {
      c.createEl("p", { text: "No AGENTS.md found in this vault. Create one AGENTS.md with your instructions, then run Sync again." });
      return;
    }
    c.createEl("p", { text: todo.length ? todo.length + (todo.length === 1 ? " change" : " changes") + " planned. Existing text is never removed." : "Everything is in sync: every CLAUDE.md and GEMINI.md next to an AGENTS.md imports it." });
    const words = { create: "CREATE (contains @AGENTS.md)", fill: "FILL empty file with @AGENTS.md", prepend: "ADD @AGENTS.md as the first line", ok: "ok, already imports AGENTS.md" };
    for (const x of this.plan) {
      const row = c.createDiv({ cls: "afc-row " + (x.action === "ok" ? "afc-info" : "afc-warn") });
      row.createSpan({ cls: "afc-path", text: x.path });
      row.createSpan({ cls: "afc-text", text: "  " + words[x.action] });
    }
    if (!todo.length) return;
    const b = c.createEl("button", { text: "Apply " + todo.length + (todo.length === 1 ? " change" : " changes"), cls: "mod-cta" });
    b.addEventListener("click", async () => {
      const n = await this.plugin.applySync(todo);
      new obsidian.Notice("Sync done: " + n + (n === 1 ? " file" : " files") + " written.");
      this.close();
    });
  }
  onClose() { this.contentEl.empty(); }
}

class FixModal extends obsidian.Modal {
  constructor(app, plugin, plans, opts) { super(app); this.plugin = plugin; this.plans = plans; this.opts = opts || {}; }
  onOpen() {
    const c = this.contentEl;
    c.empty();
    c.addClass("afc-modal");
    c.createEl("h2", { text: this.opts.title || "Fix broken imports" });
    const n = this.plans.reduce((s, x) => s + x.changes.length, 0);
    if (!n) {
      c.createEl("p", { text: "Nothing to fix: no broken @import has a file with the same name elsewhere in the vault. Run Check all agent instruction files to see what is left." });
      return;
    }
    c.createEl("p", { text: this.opts.intro || (n + (n === 1 ? " import" : " imports") + " point to a file that is gone, and a file with the same name exists elsewhere in the vault. Check each new path, then apply. Only the import paths change; imports with no clear match are left alone.") });
    for (const x of this.plans) {
      const box = c.createDiv({ cls: "afc-file" });
      box.createEl("div", { cls: "afc-path", text: x.path });
      for (const ch of x.changes) {
        const row = box.createDiv({ cls: "afc-row afc-warn" });
        row.createSpan({ cls: "afc-line", text: "line " + ch.line });
        row.createSpan({ cls: "afc-text", text: ch.from + "  ->  " + ch.to });
      }
    }
    const left = this.plugin.freeFixesLeft();
    if (left !== null) {
      c.createEl("p", { cls: "afc-trial", text: left > 0 ? "Free fixes left: " + left + " of " + AFC_FREE_FIXES + ". Each Apply uses one. Pro makes fixes unlimited." : "Your " + AFC_FREE_FIXES + " free fixes are used. Pro (paid once, US$9) makes fixes unlimited." });
    }
    const label = left === 0 ? "Get Pro to apply" : "Apply " + n + (n === 1 ? " change" : " changes");
    const b = c.createEl("button", { text: label, cls: "mod-cta" });
    b.addEventListener("click", async () => {
      if (this.plugin.freeFixesLeft() === 0) { this.close(); new ProModal(this.app, this.plugin).open(); return; }
      const done = await this.plugin.writePlans(this.plans);
      if (done) await this.plugin.useFreeFix();
      const rest = this.plugin.freeFixesLeft();
      let m = "Fixed " + done + (done === 1 ? " import." : " imports.");
      if (done < n) m += " " + (n - done) + " skipped because the file changed since the preview; run it again.";
      if (rest !== null) m += " Free fixes left: " + rest + " of " + AFC_FREE_FIXES + ".";
      new obsidian.Notice(m, 8000);
      this.close();
    });
  }
  onClose() { this.contentEl.empty(); }
}

function isCursorRule(p) {  return /(^|\/)\.cursor\/rules\/.+\.mdc$/.test(p);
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

// ---- Rename support: Obsidian's link updater only knows wikilinks and Markdown links, so @imports keep old paths ----
// pairs = [{ oldPath, newPath }] from vault rename events (a folder rename may also send one event per child).
function mapPath(p, pairs, from, to) {
  let best = null;
  for (const x of pairs) {
    const o = x[from];
    if ((p === o || p.indexOf(o + "/") === 0) && (!best || o.length > best[from].length)) best = x;
  }
  return best ? best[to] + p.slice(best[from].length) : p;
}

function relPath(fromDir, to) {
  const a = fromDir ? fromDir.split("/") : [];
  const b = to.split("/");
  let i = 0;
  while (i < a.length && i < b.length - 1 && a[i] === b[i]) i++;
  return "../".repeat(a.length - i) + b.slice(i).join("/");
}

// Returns the import lines of one agent file that a rename would change. curPath = where the file is now.
// exists(newTarget) decides whether a change is safe (imports that were already broken are left alone).
function planImportRewrites(text, curPath, pairs, exists) {
  const oldPath = mapPath(curPath, pairs, "newPath", "oldPath");
  return rewriteImports(text, curPath, oldPath, (oldTarget) => {
    const t = mapPath(oldTarget, pairs, "oldPath", "newPath");
    return exists(t) ? t : null;
  });
}

// Broken imports after a move outside Obsidian (git mv, terminal): find the file by name elsewhere in the vault.
// files = all vault file paths. Picks the only file with that name, or the one sharing the longest end of the path.
function bestMatch(target, files) {
  const base = baseOf(target);
  const cands = files.filter((f) => baseOf(f) === base);
  if (cands.length <= 1) return cands.length ? cands[0] : null;
  const want = target.split("/").reverse();
  const score = (f) => { const p = f.split("/").reverse(); let i = 0; while (i < p.length && i < want.length && p[i] === want[i]) i++; return i; };
  const s = cands.map(score);
  const top = Math.max.apply(null, s);
  return s.filter((x) => x === top).length === 1 ? cands[s.indexOf(top)] : null;
}

function planFixes(text, filePath, files, exists) {
  return rewriteImports(text, filePath, filePath, (t) => (exists(t) ? null : bestMatch(t, files)));
}

// Core: rewrite @imports of one file. targetFor(oldTarget) returns the new vault path, or null to leave it.
function rewriteImports(text, curPath, oldPath, targetFor) {
  const lines = String(text).split(/(\r?\n)/);
  const changes = [];
  let fence = null;
  for (let li = 0; li < lines.length; li += 2) {
    const raw = lines[li];
    const f = /^\s{0,3}(`{3,}|~{3,})/.exec(raw);
    if (f) {
      if (!fence) fence = f[1].charAt(0);
      else if (f[1].charAt(0) === fence) fence = null;
      continue;
    }
    if (fence) continue;
    const masked = raw.replace(/(`+)[^`]*?\1/g, (m) => " ".repeat(m.length));
    const re = /(^|\s)@((?:\\ |[^\s])+)/g;
    const edits = [];
    let m;
    while ((m = re.exec(masked)) !== null) {
      const tok = m[2];
      if (/^["']/.test(tok)) continue;
      const bare = tok.replace(/[.,;:!?)\]]+$/, "");
      if (!looksLikeFile(bare) || /\\(?! )/.test(bare)) continue;
      const oldTarget = resolveInVault(bare, oldPath);
      if (oldTarget === null) continue;
      const newTarget = targetFor(oldTarget);
      if (!newTarget) continue;
      let rel = relPath(dirOf(curPath), newTarget);
      if (/^\.\//.test(bare) && !/^\.\.\//.test(rel)) rel = "./" + rel;
      rel = rel.replace(/ /g, "\\ ");
      if (rel === bare || resolveInVault(bare, curPath) === newTarget) continue;
      edits.push({ at: m.index + m[1].length + 1, len: bare.length, from: bare, to: rel });
    }
    if (!edits.length) continue;
    let out = raw;
    for (let k = edits.length - 1; k >= 0; k--) out = out.slice(0, edits[k].at) + edits[k].to + out.slice(edits[k].at + edits[k].len);
    lines[li] = out;
    for (const e of edits) changes.push({ line: li / 2 + 1, from: "@" + e.from, to: "@" + e.to });
  }
  return { text: lines.join(""), changes: changes };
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
    this.addCommand({ id: "sync-agent-files", name: "Sync agent files from AGENTS.md (Pro)", callback: () => this.sync() });
    this.addCommand({ id: "copy-report", name: "Copy report as Markdown (Pro)", callback: () => this.copyReport() });
    this.addCommand({ id: "fix-imports", name: "Fix broken imports (3 free fixes, then Pro)", callback: () => this.fixImports() });
    this.addSettingTab(new SettingTab(this.app, this));
    this.status = this.addStatusBarItem();
    this.status.addClass("afc-status");
    this.status.onClickEvent(() => new ResultModal(this.app, this, this.lastResults).open());
    this.registerEvent(this.app.workspace.on("file-open", () => this.updateStatus()));
    this.registerEvent(this.app.vault.on("modify", (f) => {
      const a = this.app.workspace.getActiveFile();
      if (a && f.path === a.path) this.scheduleStatus();
    }));
    this.app.workspace.onLayoutReady(() => {
      this.updateStatus();
      this.renames = [];
      this.registerEvent(this.app.vault.on("rename", (file, oldPath) => {
        if (!this.settings.watchRenames || !oldPath || oldPath === file.path) return;
        this.renames.push({ oldPath: oldPath, newPath: file.path });
        if (this.renameTimer) window.clearTimeout(this.renameTimer);
        this.renameTimer = window.setTimeout(() => this.handleRenames(), 600);
      }));
    });
  }

  // After files or folders move: find @imports that still point to the old place. Pro fixes them, free lists them.
  async handleRenames() {
    const pairs = this.renames.splice(0);
    if (!pairs.length) return;
    const adapter = this.app.vault.adapter;
    const plans = [];
    for (const p of await this.listTargets()) {
      if (baseOf(p) === ".cursorrules" || isCursorRule(p)) continue;
      let text;
      try { text = await adapter.read(p); } catch (e) { continue; }
      const wanted = [];
      planImportRewrites(text, p, pairs, (t) => { wanted.push(t); return true; });
      if (!wanted.length) continue;
      const ok = new Set();
      for (const t of wanted) if (await adapter.exists(t)) ok.add(t);
      const plan = planImportRewrites(text, p, pairs, (t) => ok.has(t));
      if (plan.changes.length) plans.push({ path: p, orig: text, text: plan.text, changes: plan.changes });
    }
    if (!plans.length) return;
    const n = plans.reduce((s, x) => s + x.changes.length, 0);
    const files = plans.map((x) => x.path).join(", ");
    if (!this.settings.pro) {
      const frag = document.createDocumentFragment();
      frag.appendChild(document.createTextNode("That move left " + n + (n === 1 ? " @import" : " @imports") + " pointing to the old path in " + files + ". Obsidian does not update @imports. "));
      const btn = document.createElement("button");
      btn.textContent = "Review fix";
      btn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        new FixModal(this.app, this, plans, { title: "Update @imports after move", intro: "The move you just made left these @imports pointing to the old path. Check each new path, then apply. Only the import paths change." }).open();
      });
      frag.appendChild(btn);
      new obsidian.Notice(frag, 15000);
      return;
    }
    for (const x of plans) {
      const f = this.app.vault.getAbstractFileByPath(x.path);
      if (f instanceof obsidian.TFile) await this.app.vault.modify(f, x.text);
      else await adapter.write(x.path, x.text);
    }
    new obsidian.Notice("Updated " + n + (n === 1 ? " @import" : " @imports") + " in " + files + ":\n" + plans.map((x) => x.changes.map((c) => c.from + " -> " + c.to).join("\n")).join("\n"), 12000);
    this.updateStatus();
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

  async setLicense(key) {
    const r = await verifyAfcLicense(key);
    this.settings.licenseKey = String(key || "").trim();
    this.settings.pro = r.ok;
    await this.saveData(this.settings);
    return r;
  }

  async planSync() {
    const adapter = this.app.vault.adapter;
    const plan = [];
    const sources = this.app.vault.getFiles().filter((f) => f.name === "AGENTS.md").map((f) => f.path).sort();
    for (const src of sources) {
      const pre = dirOf(src) ? dirOf(src) + "/" : "";
      for (const name of ["CLAUDE.md", "GEMINI.md"]) {
        const p = obsidian.normalizePath(pre + name);
        const text = (await adapter.exists(p)) ? await adapter.read(p) : null;
        const a = syncAction(text);
        plan.push({ path: p, action: a.action, text: a.text });
      }
    }
    return plan;
  }

  async applySync(todo) {
    let n = 0;
    for (const x of todo) {
      const f = this.app.vault.getAbstractFileByPath(x.path);
      if (f instanceof obsidian.TFile) await this.app.vault.modify(f, x.text);
      else await this.app.vault.create(x.path, x.text);
      n++;
    }
    return n;
  }

  async sync() {
    if (!this.settings.pro) { new ProModal(this.app, this).open(); return; }
    new SyncModal(this.app, this, await this.planSync()).open();
  }

  async planFixAll() {
    const adapter = this.app.vault.adapter;
    const files = this.app.vault.getFiles().map((f) => f.path);
    const known = new Set(files);
    const plans = [];
    for (const p of await this.listTargets()) {
      if (baseOf(p) === ".cursorrules" || isCursorRule(p)) continue;
      let text;
      try { text = await adapter.read(p); } catch (e) { continue; }
      const missing = [];
      rewriteImports(text, p, p, (t) => { if (!known.has(t)) missing.push(t); return null; });
      if (!missing.length) continue;
      const gone = new Set();
      for (const t of missing) if (!(await adapter.exists(t))) gone.add(t);
      const plan = planFixes(text, p, files, (t) => !gone.has(t));
      if (plan.changes.length) plans.push({ path: p, orig: text, text: plan.text, changes: plan.changes });
    }
    return plans;
  }

  // Writes each plan only if the file still holds the text the preview was made from. Returns the number of imports changed.
  async writePlans(plans) {
    const adapter = this.app.vault.adapter;
    let done = 0;
    for (const x of plans) {
      if (typeof x.orig === "string") {
        let now;
        try { now = await adapter.read(x.path); } catch (e) { continue; }
        if (now !== x.orig) continue;
      }
      const f = this.app.vault.getAbstractFileByPath(x.path);
      if (f instanceof obsidian.TFile) await this.app.vault.modify(f, x.text);
      else await adapter.write(x.path, x.text);
      done += x.changes.length;
    }
    this.updateStatus();
    return done;
  }

  // null = Pro (unlimited); otherwise the number of free fixes left.
  freeFixesLeft() {
    if (this.settings.pro) return null;
    return Math.max(0, AFC_FREE_FIXES - (Number(this.settings.freeFixesUsed) || 0));
  }

  async useFreeFix() {
    if (this.settings.pro) return;
    this.settings.freeFixesUsed = (Number(this.settings.freeFixesUsed) || 0) + 1;
    await this.saveData(this.settings);
  }

  // The preview is free for everyone; Apply uses a free fix or asks for Pro.
  async fixImports() {
    new FixModal(this.app, this, await this.planFixAll()).open();
  }

  async copyReport(results) {    if (!this.settings.pro) { new ProModal(this.app, this).open(); return; }
    const r = results || (await this.checkFiles(await this.listTargets()));
    await navigator.clipboard.writeText(reportMarkdown(r));
    new obsidian.Notice("Report copied as Markdown.");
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
    const bar = el.createDiv({ cls: "afc-pro-bar" });
    const tag = this.plugin.settings.pro ? "" : " (Pro)";
    bar.createEl("button", { text: "Copy report as Markdown" + tag }).addEventListener("click", () => this.plugin.copyReport(this.results));
    bar.createEl("button", { text: "Fix broken imports" + (this.plugin.settings.pro ? "" : this.plugin.freeFixesLeft() > 0 ? " (free preview)" : " (Pro)") }).addEventListener("click", () => { this.close(); this.plugin.fixImports(); });
    bar.createEl("button", { text: "Sync agent files" + tag }).addEventListener("click", () => { this.close(); this.plugin.sync(); });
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
    new obsidian.Setting(el)
      .setName("Watch renames and moves")
      .setDesc("Obsidian does not update @imports when you rename or move a file or folder. When a move leaves @imports pointing to the old path, show a notice with a Review fix button (3 free fixes, then Pro) or update them for you at once (Pro).")
      .addToggle((t) => t.setValue(this.plugin.settings.watchRenames).onChange(async (v) => {
        this.plugin.settings.watchRenames = v;
        await this.plugin.saveSettings();
      }));
    el.createEl("h3", { text: "Agent File Check Pro (optional, paid once)" });
    el.createEl("p", { text: "All checks are free, and you can try the import fixes 3 times for free. Pro updates @imports when you rename or move files, fixes broken imports, adds Sync agent files and Copy report as Markdown, plus a Vault Kit of ready agent files. The key is checked once with Gumroad's license service when you press Verify; nothing else is sent." });
    const st = new obsidian.Setting(el).setName("License key").setDesc(this.plugin.settings.pro ? "Pro is on." : "Not verified yet.");
    let val = this.plugin.settings.licenseKey || "";
    st.addText((t) => t.setPlaceholder("License key").setValue(val).onChange((v) => { val = v; }));
    st.addButton((b) => b.setButtonText("Verify").setCta().onClick(async () => {
      const r = await this.plugin.setLicense(val);
      new obsidian.Notice(r.msg);
      this.display();
    }));
    if (!this.plugin.settings.pro) {
      const p = el.createEl("p");
      p.createEl("a", { text: "Get a license key (US$9)", href: AFC_PRO_URL });
    }
  }
}

module.exports = AgentFileCheck;
module.exports._test = { FixModal: FixModal, planFixes: planFixes, bestMatch: bestMatch, planImportRewrites: planImportRewrites, mapPath: mapPath, relPath: relPath, scan: scan, resolveInVault: resolveInVault, looksLikeFile: looksLikeFile, checkCursor: checkCursor, syncAction: syncAction, reportMarkdown: reportMarkdown };
