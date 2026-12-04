<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from "vue";
import { marked } from "marked";
import DOMPurify from "dompurify";
import { invoke } from "@tauri-apps/api/core";
import { emit } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import type { FolderRow } from "../types/notebook";

type ToolboxMode = "home" | "edit" | "file";
type HistoryEntry = { path: string; name: string; openedAt: string };

const HISTORY_KEY = "notebook.mdToolboxHistory";
const HISTORY_MAX = 30;

const mode = ref<ToolboxMode>("home");
const mdText = ref("");
const filePath = ref<string | null>(null);
const fileName = ref("");
const busy = ref(false);
const toast = ref("");
const history = ref<HistoryEntry[]>([]);
const existsMap = ref<Record<string, boolean>>({});
let toastTimer: ReturnType<typeof setTimeout> | null = null;
let themeMedia: MediaQueryList | null = null;
let themeSetting = "system";

marked.setOptions({ gfm: true, breaks: true });

const previewHtml = computed(() =>
  DOMPurify.sanitize(marked.parse(mdText.value, { async: false }) as string),
);

const canCopy = computed(() => mdText.value.trim().length > 0);

function showToast(text: string) {
  toast.value = text;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.value = "";
    toastTimer = null;
  }, 2600);
}

function basename(path: string): string {
  return path.split(/[/\\]/).pop() || path;
}

function applyTheme() {
  const dark =
    themeSetting === "dark" ||
    (themeSetting === "system" && (themeMedia?.matches ?? false));
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}

function loadHistory() {
  try {
    const raw = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
    if (Array.isArray(raw)) {
      history.value = raw.filter(
        (e): e is HistoryEntry =>
          e && typeof e.path === "string" && typeof e.name === "string",
      );
    }
  } catch {
    history.value = [];
  }
}

function persistHistory() {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(history.value));
  } catch {
    /* ignore */
  }
}

async function refreshExists() {
  const entries = history.value;
  const results = await Promise.all(
    entries.map((e) =>
      invoke<boolean>("file_exists", { path: e.path }).catch(() => true),
    ),
  );
  const next: Record<string, boolean> = {};
  entries.forEach((e, i) => {
    next[e.path] = results[i];
  });
  existsMap.value = next;
}

function pushHistory(path: string) {
  const name = basename(path);
  history.value = [
    { path, name, openedAt: new Date().toISOString() },
    ...history.value.filter((e) => e.path !== path),
  ].slice(0, HISTORY_MAX);
  existsMap.value = { ...existsMap.value, [path]: true };
  persistHistory();
}

function clearHistory() {
  history.value = [];
  existsMap.value = {};
  persistHistory();
  showToast("已清空历史记录");
}

async function loadFile(path: string) {
  busy.value = true;
  try {
    const text = await invoke<string>("read_text_file", { path });
    mdText.value = text;
    filePath.value = path;
    fileName.value = basename(path);
    mode.value = "file";
    pushHistory(path);
  } catch (e) {
    showToast(e instanceof Error ? e.message : String(e));
    await refreshExists();
  } finally {
    busy.value = false;
  }
}

async function chooseFile() {
  if (busy.value) return;
  try {
    const picked = await openDialog({
      multiple: false,
      filters: [{ name: "Markdown", extensions: ["md", "markdown", "txt"] }],
    });
    if (picked == null) return;
    const path = Array.isArray(picked) ? picked[0] : picked;
    if (!path) return;
    await loadFile(path);
  } catch (e) {
    showToast(e instanceof Error ? e.message : String(e));
  }
}

function openHistoryEntry(entry: HistoryEntry) {
  if (existsMap.value[entry.path] === false) return;
  void loadFile(entry.path);
}

function startEdit() {
  mode.value = "edit";
}

function goHome() {
  mode.value = "home";
  void refreshExists();
}

async function copyMd() {
  if (!canCopy.value) return;
  try {
    await navigator.clipboard.writeText(mdText.value);
    showToast("已复制 Markdown 内容");
  } catch {
    showToast("复制失败，请手动选择文本复制");
  }
}

async function saveMdFile() {
  if (busy.value || !canCopy.value) return;
  try {
    let target = filePath.value;
    if (!target) {
      const picked = await saveDialog({
        defaultPath: fileName.value || "未命名.md",
        filters: [{ name: "Markdown", extensions: ["md"] }],
      });
      if (picked == null) return;
      target = picked;
    }
    busy.value = true;
    await invoke("write_text_file", { path: target, content: mdText.value });
    filePath.value = target;
    fileName.value = basename(target);
    pushHistory(target);
    showToast(`已保存 ${fileName.value}`);
  } catch (e) {
    showToast(e instanceof Error ? e.message : String(e));
  } finally {
    busy.value = false;
  }
}

function noteTitleFromContent(): string {
  if (fileName.value) {
    const base = fileName.value.replace(/\.(md|markdown|txt)$/i, "").trim();
    if (base) return base.slice(0, 60);
  }
  const heading = mdText.value.match(/^\s*#\s+(.+)$/m);
  if (heading) return heading[1].trim().slice(0, 60);
  return "Markdown 笔记";
}

async function saveToNote() {
  if (busy.value || !canCopy.value) return;
  busy.value = true;
  try {
    const folders = await invoke<FolderRow[]>("list_folders");
    if (!folders.length) {
      showToast("还没有文件夹，请先在主窗口创建一个文件夹");
      return;
    }
    const wanted = new URLSearchParams(window.location.search).get("folderId") || "";
    const folderId = folders.some((f) => f.id === wanted) ? wanted : folders[0]!.id;
    const title = noteTitleFromContent();
    const html = previewHtml.value.trim() || "<p></p>";
    const note = await invoke<{ id: string }>("create_note", { folderId, title });
    await invoke("save_note_content", { noteId: note.id, contentHtml: html });
    await invoke("record_note_revision", { noteId: note.id, title, contentHtml: html });
    await emit("md-toolbox-saved", { noteId: note.id, folderId });
    await getCurrentWindow().close();
  } catch (e) {
    showToast(e instanceof Error ? e.message : String(e));
  } finally {
    busy.value = false;
  }
}

function formatHistoryTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  const hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  if (sameDay) return hm;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${hm}`;
}

onMounted(() => {
  loadHistory();
  void refreshExists();
  themeMedia = window.matchMedia("(prefers-color-scheme: dark)");
  themeMedia.addEventListener("change", applyTheme);
  void invoke<{ settings: { theme: string; skin: string } }>("get_settings")
    .then((file) => {
      themeSetting = file.settings.theme;
      document.documentElement.dataset.skin = file.settings.skin;
      applyTheme();
    })
    .catch(() => applyTheme());
});

onUnmounted(() => {
  themeMedia?.removeEventListener("change", applyTheme);
  if (toastTimer) clearTimeout(toastTimer);
});
</script>

<template>
  <div class="tbw-root">
    <header class="tbw-hero" data-tauri-drag-region>
      <span class="tbw-badge" data-tauri-drag-region>MD</span>
      <h1 data-tauri-drag-region>小工具箱</h1>
      <span class="tbw-sep" aria-hidden="true" data-tauri-drag-region>·</span>
      <p v-if="fileName" class="tbw-current" data-tauri-drag-region>{{ fileName }}</p>
      <p v-else class="tbw-current" data-tauri-drag-region>Markdown 查看 · 实时编辑预览</p>
    </header>

    <div class="tbw-bar">
      <button type="button" class="tbw-tab" :class="{ on: mode === 'edit' }" @click="startEdit">实时编辑</button>
      <button type="button" class="tbw-tab" :disabled="busy" @click="chooseFile">选择 MD 文件</button>
      <button type="button" class="tbw-tab" :class="{ on: mode === 'home' }" @click="goHome">历史记录</button>
      <span class="tbw-spacer" />
      <button type="button" class="tbw-ghost" :disabled="!canCopy" title="复制 Markdown 源文本" @click="copyMd">一键复制</button>
      <button type="button" class="tbw-ghost" :disabled="!canCopy || busy" title="保存为 .md 文件" @click="saveMdFile">
        {{ filePath ? "保存文件" : "保存为 .md" }}
      </button>
      <button type="button" class="tbw-primary" :disabled="!canCopy || busy" title="把当前内容保存为一条笔记，保存后自动关闭本窗口" @click="saveToNote">
        保存到笔记
      </button>
    </div>

    <main class="tbw-body">
      <div v-if="mode === 'home'" class="tbw-home">
        <div class="tbw-entries">
          <button type="button" class="tbw-entry" @click="startEdit">
            <span class="tbw-entry-ic" aria-hidden="true">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
            </span>
            <span class="tbw-entry-text">
              <strong>实时编辑</strong>
              <em>输入 Markdown，右侧即时渲染预览</em>
            </span>
          </button>
          <button type="button" class="tbw-entry" :disabled="busy" @click="chooseFile">
            <span class="tbw-entry-ic" aria-hidden="true">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg>
            </span>
            <span class="tbw-entry-text">
              <strong>选择 MD 文件</strong>
              <em>打开本地 .md / .markdown / .txt 查看渲染效果</em>
            </span>
          </button>
        </div>

        <section class="tbw-history">
          <div class="tbw-history-head">
            <h2>历史打开</h2>
            <span class="tbw-history-count">{{ history.length }} 条</span>
            <span class="tbw-spacer" />
            <button v-if="history.length" type="button" class="tbw-link" @click="clearHistory">清空</button>
          </div>
          <p v-if="!history.length" class="tbw-history-empty">还没有打开过 MD 文件</p>
          <ul v-else class="tbw-history-list" role="list">
            <li v-for="entry in history" :key="entry.path">
              <button
                type="button"
                class="tbw-hist-row"
                :class="{ missing: existsMap[entry.path] === false }"
                :disabled="existsMap[entry.path] === false"
                :title="entry.path"
                @click="openHistoryEntry(entry)"
              >
                <span class="tbw-hist-name">{{ entry.name }}</span>
                <span class="tbw-hist-path">{{ entry.path }}</span>
                <span v-if="existsMap[entry.path] === false" class="tbw-hist-gone">已删除</span>
                <span class="tbw-hist-time">{{ formatHistoryTime(entry.openedAt) }}</span>
              </button>
            </li>
          </ul>
        </section>
      </div>

      <div v-else class="tbw-split" :class="{ 'tbw-split--single': mode === 'file' }">
        <textarea
          v-if="mode === 'edit'"
          v-model="mdText"
          class="tbw-input"
          placeholder="在此输入 Markdown…"
          spellcheck="false"
        />
        <div class="tbw-preview tbw-md" v-html="previewHtml" />
      </div>
    </main>

    <div v-if="toast" class="tbw-toast">{{ toast }}</div>
  </div>
</template>

<style scoped>
.tbw-root {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: var(--paper, #fafbfc);
  font-family: var(--font);
}

.tbw-hero {
  display: flex;
  align-items: center;
  gap: 7px;
  height: 36px;
  padding: 0 14px 0 74px;
  background:
    radial-gradient(420px 160px at 100% 0%, rgba(255, 255, 255, 0.35), transparent 60%),
    linear-gradient(135deg, #1d4ed8, #4338ca);
  color: #fff;
  flex-shrink: 0;
  user-select: none;
}

.tbw-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 10px;
  letter-spacing: 0.08em;
  flex-shrink: 0;
}

.tbw-badge::before {
  content: "";
  width: 5px;
  height: 5px;
  border-radius: 99px;
  background: #4ade80;
  box-shadow: 0 0 0 3px rgba(74, 222, 128, 0.25);
}

.tbw-hero h1 {
  margin: 0;
  font-size: 12.5px;
  font-weight: 700;
  letter-spacing: -0.01em;
  flex-shrink: 0;
}

.tbw-sep {
  color: rgba(255, 255, 255, 0.5);
  flex-shrink: 0;
}

.tbw-current {
  margin: 0;
  font-size: 11.5px;
  color: rgba(255, 255, 255, 0.78);
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tbw-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 16px;
  border-bottom: 1px solid var(--line, #e5e7eb);
  background: var(--toolbar, #fff);
  flex-shrink: 0;
  flex-wrap: wrap;
}

.tbw-spacer {
  flex: 1;
}

.tbw-tab,
.tbw-ghost,
.tbw-primary {
  border: none;
  border-radius: 8px;
  height: 32px;
  padding: 0 12px;
  cursor: pointer;
  font: inherit;
  font-size: 13px;
}

.tbw-tab {
  background: var(--chip, #f0f2f5);
  color: var(--chip-text, #1f2937);
}

.tbw-tab.on {
  background: var(--accent-soft, #dbeafe);
  color: var(--accent-strong, #1d4ed8);
  font-weight: 600;
}

.tbw-ghost {
  background: var(--chip, #f3f4f6);
  color: var(--chip-text, #111827);
}

.tbw-primary {
  background: #1d4ed8;
  color: #fff;
  font-weight: 600;
}

.tbw-tab:disabled,
.tbw-ghost:disabled,
.tbw-primary:disabled {
  opacity: 0.5;
  cursor: default;
}

.tbw-body {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  padding: 14px 16px 16px;
}

.tbw-home {
  flex: 1;
  min-height: 0;
  overflow: auto;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.tbw-entries {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

.tbw-entry {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 16px;
  border: 1px solid var(--line, #e5e7eb);
  border-radius: 14px;
  background: var(--surface, #fff);
  cursor: pointer;
  text-align: left;
  font: inherit;
  transition: border-color 0.12s ease, background 0.12s ease;
}

.tbw-entry:hover:not(:disabled) {
  border-color: var(--accent, #2563eb);
}

.tbw-entry:disabled {
  opacity: 0.6;
  cursor: default;
}

.tbw-entry-ic {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  border-radius: 12px;
  background: #1d4ed8;
  color: #fff;
  flex-shrink: 0;
}

.tbw-entry-text {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.tbw-entry-text strong {
  font-size: 15px;
  color: var(--text, #111827);
}

.tbw-entry-text em {
  font-style: normal;
  font-size: 12px;
  line-height: 1.5;
  color: var(--muted, #6b7280);
}

.tbw-history {
  border: 1px solid var(--line, #e5e7eb);
  border-radius: 14px;
  background: var(--surface, #fff);
  padding: 12px 14px;
}

.tbw-history-head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}

.tbw-history-head h2 {
  margin: 0;
  font-size: 13px;
  color: var(--text, #111827);
}

.tbw-history-count {
  font-size: 12px;
  color: var(--muted, #6b7280);
}

.tbw-link {
  border: none;
  background: none;
  color: var(--accent, #2563eb);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}

.tbw-history-empty {
  margin: 4px 0 2px;
  font-size: 12.5px;
  color: var(--muted, #9ca3af);
}

.tbw-history-list {
  list-style: none;
  margin: 0;
  padding: 0;
}

.tbw-hist-row {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  border: none;
  background: transparent;
  padding: 7px 8px;
  border-radius: 8px;
  cursor: pointer;
  font: inherit;
  font-size: 13px;
  text-align: left;
  color: var(--text, #111827);
}

.tbw-hist-row:hover:not(:disabled) {
  background: var(--wash, rgba(15, 23, 42, 0.05));
}

.tbw-hist-name {
  font-weight: 600;
  flex-shrink: 0;
  max-width: 40%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tbw-hist-path {
  flex: 1;
  min-width: 0;
  font-size: 12px;
  color: var(--muted, #6b7280);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tbw-hist-time {
  flex-shrink: 0;
  font-size: 11.5px;
  color: var(--muted, #9ca3af);
}

.tbw-hist-gone {
  flex-shrink: 0;
  font-size: 11px;
  color: var(--muted, #9ca3af);
  border: 1px solid var(--line, #e5e7eb);
  border-radius: 6px;
  padding: 1px 6px;
}

.tbw-hist-row.missing {
  cursor: default;
}

.tbw-hist-row.missing .tbw-hist-name,
.tbw-hist-row.missing .tbw-hist-path {
  color: var(--muted, #9ca3af);
  text-decoration: line-through;
}

.tbw-split {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
  flex: 1;
  min-height: 0;
}

.tbw-split--single {
  grid-template-columns: 1fr;
}

.tbw-input {
  resize: none;
  border: 1px solid var(--line, #e5e7eb);
  border-radius: 12px;
  padding: 14px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 13px;
  line-height: 1.6;
  color: var(--text, #111827);
  background: var(--field, #fff);
  outline: none;
  min-height: 0;
}

.tbw-input:focus {
  border-color: var(--accent, #2563eb);
}

.tbw-preview {
  border: 1px solid var(--line, #e5e7eb);
  border-radius: 12px;
  padding: 16px 18px;
  overflow: auto;
  min-height: 0;
  background: var(--surface, #fff);
}

.tbw-toast {
  position: fixed;
  left: 50%;
  bottom: 18px;
  transform: translateX(-50%);
  background: #0f172a;
  color: #fff;
  padding: 8px 16px;
  border-radius: 10px;
  font-size: 13px;
  max-width: 80%;
  z-index: 10;
}

.tbw-md {
  font-size: 14px;
  line-height: 1.7;
  color: var(--text, #111827);
}

.tbw-md :deep(h1) { font-size: 1.7em; margin: 0.6em 0 0.4em; letter-spacing: -0.02em; }
.tbw-md :deep(h2) { font-size: 1.4em; margin: 0.7em 0 0.35em; }
.tbw-md :deep(h3) { font-size: 1.2em; margin: 0.7em 0 0.3em; }
.tbw-md :deep(h4) { font-size: 1.05em; margin: 0.6em 0 0.3em; }
.tbw-md :deep(p) { margin: 0 0 0.6em; }
.tbw-md :deep(ul), .tbw-md :deep(ol) { margin: 0 0 0.6em 1.4em; padding: 0; }
.tbw-md :deep(blockquote) {
  margin: 0 0 0.6em;
  padding: 2px 12px;
  border-left: 3px solid var(--quote-bar, #c5cad3);
  color: var(--quote, #4b5563);
  background: var(--wash, rgba(15, 23, 42, 0.04));
  border-radius: 0 8px 8px 0;
}
.tbw-md :deep(code) {
  background: var(--code-bg, #f3f4f6);
  padding: 0.1em 0.35em;
  border-radius: 4px;
  font-size: 0.9em;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
}
.tbw-md :deep(pre) {
  background: #0f172a;
  color: #e2e8f0;
  padding: 12px 14px;
  border-radius: 10px;
  overflow: auto;
  margin: 0 0 0.7em;
}
.tbw-md :deep(pre code) { background: none; padding: 0; color: inherit; }
.tbw-md :deep(table) { border-collapse: collapse; margin: 0 0 0.8em; width: 100%; }
.tbw-md :deep(th), .tbw-md :deep(td) { border: 1px solid var(--line, #e5e7eb); padding: 6px 10px; }
.tbw-md :deep(th) { background: var(--chip, #f3f4f6); text-align: left; }
.tbw-md :deep(img) { max-width: 100%; border-radius: 8px; }
.tbw-md :deep(a) { color: var(--accent, #2563eb); }
.tbw-md :deep(hr) { border: none; border-top: 1px solid var(--line, #e5e7eb); margin: 1em 0; }
.tbw-md :deep(input[type="checkbox"]) { accent-color: #1d4ed8; }
</style>
