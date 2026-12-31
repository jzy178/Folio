import { getCurrentWindow } from '@tauri-apps/api/window';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { open as dialogOpen, save as dialogSave } from '@tauri-apps/plugin-dialog';
import { openUrl } from '@tauri-apps/plugin-opener';
import { api, type TreeNode, type LinkEntry, type SnapshotInfo } from './api';
import { Editor, type Mode } from './editor';
import { newDocTemplate } from './template';
import { BUILTIN_TEMPLATES, type BuiltinTemplate } from './templates';
import { icons } from './icons';
import './styles.css';

/* ---------------- helpers ---------------- */

function $<T extends HTMLElement>(sel: string): T {
  const n = document.querySelector(sel);
  if (!n) throw new Error('missing element: ' + sel);
  return n as T;
}

function basename(p: string): string {
  const i = p.lastIndexOf('/');
  return i >= 0 ? p.slice(i + 1) : p;
}

function dirname(p: string): string {
  const i = p.lastIndexOf('/');
  return i > 0 ? p.slice(0, i) : '/';
}

function joinPath(a: string, b: string): string {
  return a.replace(/\/+$/, '') + '/' + b.replace(/^\/+/, '');
}

function normalizePath(p: string): string {
  const abs = p.startsWith('/');
  const parts: string[] = [];
  for (const seg of p.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      if (parts.length > 0 && parts[parts.length - 1] !== '..') parts.pop();
      else if (!abs) parts.push('..');
    } else {
      parts.push(seg);
    }
  }
  if (abs) return '/' + parts.join('/');
  return parts.length ? parts.join('/') : '.';
}

function relativePath(fromDir: string, toPath: string): string {
  const a = normalizePath(fromDir).split('/').filter(Boolean);
  const b = normalizePath(toPath).split('/').filter(Boolean);
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  const up = a.length - i;
  const segs = [...Array<string>(up).fill('..'), ...b.slice(i)];
  return segs.join('/');
}

function isInside(child: string, parent: string): boolean {
  const p = parent.replace(/\/+$/, '');
  return child === p || child.startsWith(p + '/');
}

function stripExt(name: string): string {
  return name.replace(/\.[^.]+$/, '');
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function safeParse<T>(raw: string | null, fallback: T): T {
  try {
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

/* ---------------- elements ---------------- */

const el = {
  app: $('#app'),
  btnSave: $('#btn-save'),
  btnSettings: $('#btn-settings'),
  btnSidebar: $('#btn-sidebar'),
  libraryName: $('#library-name'),
  tree: $('#file-tree'),
  welcome: $('#welcome'),
  workspace: $('#workspace'),
  tabbar: $('#tabbar'),
  recentBox: $('#w-recent'),
  recentList: $('#w-recent-list'),
  frame: $<HTMLIFrameElement>('#editor-frame'),
  source: $<HTMLTextAreaElement>('#source-editor'),
  formatTools: $('#format-tools'),
  modeSwitch: $('#mode-switch'),
  btnBacklinks: $('#btn-backlinks'),
  backlinks: $('#backlinks'),
  blBody: $('#bl-body'),
  btnBlRefresh: $('#btn-bl-refresh'),
  btnBlClose: $('#btn-bl-close'),
  btnSearchSb: $('#btn-search-sb'),
  btnOutline: $('#btn-outline'),
  sidebarFiles: $('#sidebar-files'),
  sidebarOutline: $('#sidebar-outline'),
  olBody: $('#ol-body'),
  btnOlRefresh: $('#btn-ol-refresh'),
  btnOlClose: $('#btn-ol-close'),
  paletteRoot: $('#palette-root'),
  palOverlay: $('#pal-overlay'),
  palInput: $<HTMLInputElement>('#pal-input'),
  palResults: $('#pal-results'),
  palIco: $('#pal-ico'),
  statusPath: $('#status-path'),
  statusCount: $('#status-count'),
  statusState: $('#status-state'),
  modalRoot: $('#modal-root'),
  toastRoot: $('#toast-root'),
  dropOverlay: $('#drop-overlay'),
  tooltip: $('#tooltip'),
  ctxMenu: $('#ctx-menu'),
  slashMenu: $('#slash-menu'),
  selToolbar: $('#sel-toolbar'),
};

/* ---------------- state ---------------- */

interface TagState {
  path: string;
  name: string;
  dirty: boolean;
  mode: Mode;
  /** 未保存/源码缓存；null 表示干净，可直接从磁盘重读 */
  html: string | null;
  scroll: number;
}

interface AppState {
  libraryRoot: string | null;
  tree: TreeNode[];
  collapsed: Set<string>;
  currentPath: string | null;
  currentName: string;
  dirty: boolean;
  mode: Mode;
  recent: string[];
  tabs: TagState[];
  linkIndex: LinkEntry[];
  backlinksOpen: boolean;
  outlineOpen: boolean;
  countTimer: number | null;
}

const state: AppState = {
  libraryRoot: localStorage.getItem('folio.library'),
  tree: [],
  collapsed: new Set(),
  currentPath: null,
  currentName: '',
  dirty: false,
  mode: 'edit',
  recent: safeParse<string[]>(localStorage.getItem('folio.recent'), []),
  tabs: [],
  linkIndex: [],
  backlinksOpen: localStorage.getItem('folio.backlinks') === '1',
  outlineOpen: false,
  countTimer: null,
};

/* ---------------- settings ---------------- */

type MediaMode = 'assets' | 'embed';
type ThemeMode = 'light' | 'dark' | 'system';

interface FolioSettings {
  theme: ThemeMode;
  imageMode: MediaMode;
  videoMode: MediaMode;
  autoSave: boolean;
}

function loadSettings(): FolioSettings {
  const raw = safeParse<Partial<FolioSettings>>(localStorage.getItem('folio.settings'), {});
  const pick = (v: unknown): MediaMode => (v === 'embed' ? 'embed' : 'assets');
  const pickTheme = (v: unknown): ThemeMode => (v === 'light' || v === 'dark' || v === 'system' ? v : 'system');
  return {
    theme: pickTheme(raw.theme),
    imageMode: pick(raw.imageMode),
    videoMode: pick(raw.videoMode),
    autoSave: raw.autoSave !== false,
  };
}

const settings: FolioSettings = loadSettings();

function saveSettings() {
  localStorage.setItem('folio.settings', JSON.stringify(settings));
}

function syncCliLibrary(root: string) {
  void api.saveCliLibrary(root).catch(() => undefined);
}

function applyTheme() {
  const eff: 'light' | 'dark' =
    settings.theme === 'system'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light'
      : settings.theme;
  document.documentElement.dataset.theme = eff;
  try {
    void getCurrentWindow()
      .setTheme(settings.theme === 'system' ? null : eff)
      .catch(() => {});
  } catch {
    /* ignore */
  }
}

/* ---------------- modal ---------------- */

interface ModalButton {
  label: string;
  value: string;
  primary?: boolean;
  danger?: boolean;
}
interface ModalField {
  key: string;
  label: string;
  placeholder?: string;
  value?: string;
}
interface ModalOpts {
  title: string;
  message?: string;
  fields?: ModalField[];
  buttons: ModalButton[];
  wide?: boolean;
  render?: (box: HTMLElement) => void;
}
interface ModalResult {
  value: string;
  fields: Record<string, string>;
}

function openModal(opts: ModalOpts): Promise<ModalResult | null> {
  return new Promise((resolve) => {
    const root = el.modalRoot;
    root.innerHTML = '';
    const overlay = document.createElement('div');
    overlay.className = 'overlay';
    const box = document.createElement('div');
    box.className = 'modal' + (opts.wide ? ' wide' : '');

    const h = document.createElement('h3');
    h.textContent = opts.title;
    box.appendChild(h);
    if (opts.message) {
      const p = document.createElement('p');
      p.className = 'modal-msg';
      p.textContent = opts.message;
      box.appendChild(p);
    }

    const inputs: Record<string, HTMLInputElement> = {};
    if (opts.fields) {
      for (const f of opts.fields) {
        const wrap = document.createElement('div');
        wrap.className = 'field';
        const lab = document.createElement('label');
        lab.textContent = f.label;
        wrap.appendChild(lab);
        const inp = document.createElement('input');
        inp.type = 'text';
        inp.placeholder = f.placeholder || '';
        inp.value = f.value || '';
        wrap.appendChild(inp);
        box.appendChild(wrap);
        inputs[f.key] = inp;
      }
    }

    if (opts.render) opts.render(box);

    let done = false;
    const collect = () => {
      const fields: Record<string, string> = {};
      for (const k of Object.keys(inputs)) fields[k] = inputs[k].value;
      return fields;
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        finish(null);
      } else if (e.key === 'Enter' && !e.isComposing) {
        const primary = opts.buttons.find((b) => b.primary);
        if (primary) {
          e.preventDefault();
          e.stopPropagation();
          finish({ value: primary.value, fields: collect() });
        }
      }
    };
    const finish = (res: ModalResult | null) => {
      if (done) return;
      done = true;
      document.removeEventListener('keydown', onKey, true);
      root.innerHTML = '';
      resolve(res);
    };

    const actions = document.createElement('div');
    actions.className = 'modal-actions';
    for (const b of opts.buttons) {
      const btn = document.createElement('button');
      btn.className = 'mbtn' + (b.primary ? ' primary' : '') + (b.danger ? ' danger' : '');
      btn.textContent = b.label;
      btn.addEventListener('click', () => finish({ value: b.value, fields: collect() }));
      actions.appendChild(btn);
    }
    box.appendChild(actions);
    overlay.appendChild(box);
    overlay.addEventListener('mousedown', (e) => {
      if (e.target === overlay) finish(null);
    });
    document.addEventListener('keydown', onKey, true);
    root.appendChild(overlay);

    const first = Object.values(inputs)[0];
    if (first) {
      first.focus();
      first.select();
    } else {
      (box.querySelector('.mbtn.primary') as HTMLElement | null)?.focus();
    }
  });
}

async function alertBox(title: string, msg: string): Promise<void> {
  await openModal({ title, message: msg, buttons: [{ label: '知道了', value: 'ok', primary: true }] });
}

/* ---------------- settings dialog ---------------- */

const MEDIA_OPTIONS: { value: MediaMode; name: string; desc: string }[] = [
  { value: 'assets', name: '外挂 assets 文件夹', desc: '复制到文档旁的 assets 里，HTML 只写相对路径，轻便好整理' },
  { value: 'embed', name: '内嵌到 HTML', desc: '转成 base64 写进文档，一个 HTML 就能带走，文件会变大' },
];

const THEME_OPTIONS: { value: ThemeMode; name: string; desc: string; icon: string }[] = [
  { value: 'light', name: '白天', desc: '暖纸底色，清爽明亮', icon: icons.sun },
  { value: 'dark', name: '夜间', desc: '深色界面，夜里不刺眼', icon: icons.moon },
  { value: 'system', name: '跟随系统', desc: '随系统外观自动换', icon: icons.monitor },
];

function openSettings() {
  void openModal({
    title: '设置',
    wide: true,
    buttons: [{ label: '完成', value: 'ok', primary: true }],
    render: (box) => {
      const wrap = document.createElement('div');
      wrap.className = 'settings';

      // 外观：白天 / 夜间 / 跟随系统
      const themeRow = document.createElement('div');
      themeRow.className = 'set-row';
      const themeHead = document.createElement('div');
      themeHead.className = 'set-row-title';
      const themeIco = document.createElement('span');
      themeIco.className = 'set-row-ico';
      themeIco.innerHTML = icons.sun;
      const themeName = document.createElement('span');
      themeName.textContent = '外观';
      const themeSub = document.createElement('span');
      themeSub.className = 'set-row-sub';
      themeSub.textContent = '界面皮肤';
      themeHead.append(themeIco, themeName, themeSub);

      const themeGrid = document.createElement('div');
      themeGrid.className = 'theme-grid';
      for (const opt of THEME_OPTIONS) {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'theme-card' + (settings.theme === opt.value ? ' on' : '');
        card.dataset.value = opt.value;
        const ico = document.createElement('span');
        ico.className = 'theme-ico';
        ico.innerHTML = opt.icon;
        const nm = document.createElement('span');
        nm.className = 'theme-name';
        nm.textContent = opt.name;
        const ds = document.createElement('span');
        ds.className = 'theme-desc';
        ds.textContent = opt.desc;
        card.append(ico, nm, ds);
        card.addEventListener('click', () => {
          settings.theme = opt.value;
          saveSettings();
          applyTheme();
          themeGrid.querySelectorAll<HTMLElement>('.theme-card').forEach((c) => c.classList.toggle('on', c === card));
        });
        themeGrid.appendChild(card);
      }
      themeRow.append(themeHead, themeGrid);
      wrap.appendChild(themeRow);

      // 自动保存
      {
        const r = document.createElement('div');
        r.className = 'set-row';
        const head = document.createElement('div');
        head.className = 'set-row-title';
        const ico = document.createElement('span');
        ico.className = 'set-row-ico';
        ico.innerHTML = icons.history;
        const name = document.createElement('span');
        name.textContent = '自动保存';
        const sub = document.createElement('span');
        sub.className = 'set-row-sub';
        sub.textContent = '停笔约 2 秒自动存盘，并留存历史版本';
        head.append(ico, name, sub);
        const grid = document.createElement('div');
        grid.className = 'opt-grid';
        const opts = [
          { on: true, name: '开启', desc: '改完不用记着按 ⌘S，每次保存前自动留存历史版本' },
          { on: false, name: '关闭', desc: '只手动按 ⌘S 保存' },
        ];
        for (const opt of opts) {
          const card = document.createElement('button');
          card.type = 'button';
          card.className = 'opt-card' + (settings.autoSave === opt.on ? ' on' : '');
          const radio = document.createElement('span');
          radio.className = 'opt-radio';
          const body = document.createElement('span');
          body.className = 'opt-body';
          const oname = document.createElement('span');
          oname.className = 'opt-name';
          oname.textContent = opt.name;
          const odesc = document.createElement('span');
          odesc.className = 'opt-desc';
          odesc.textContent = opt.desc;
          body.append(oname, odesc);
          card.append(radio, body);
          card.addEventListener('click', () => {
            settings.autoSave = opt.on;
            saveSettings();
            grid.querySelectorAll<HTMLElement>('.opt-card').forEach((c) => c.classList.toggle('on', c === card));
            if (opt.on && state.dirty) scheduleAutoSave();
          });
          grid.appendChild(card);
        }
        r.append(head, grid);
        wrap.appendChild(r);
      }

      const rows: { key: 'imageMode' | 'videoMode'; icon: string; title: string }[] = [
        { key: 'imageMode', icon: icons.image, title: '图片' },
        { key: 'videoMode', icon: icons.video, title: '视频' },
      ];

      for (const row of rows) {
        const r = document.createElement('div');
        r.className = 'set-row';

        const head = document.createElement('div');
        head.className = 'set-row-title';
        const ico = document.createElement('span');
        ico.className = 'set-row-ico';
        ico.innerHTML = row.icon;
        const name = document.createElement('span');
        name.textContent = row.title;
        const sub = document.createElement('span');
        sub.className = 'set-row-sub';
        sub.textContent = '插入时怎么存放';
        head.append(ico, name, sub);

        const grid = document.createElement('div');
        grid.className = 'opt-grid';
        for (const opt of MEDIA_OPTIONS) {
          const card = document.createElement('button');
          card.type = 'button';
          card.className = 'opt-card' + (settings[row.key] === opt.value ? ' on' : '');
          card.dataset.value = opt.value;

          const radio = document.createElement('span');
          radio.className = 'opt-radio';
          const body = document.createElement('span');
          body.className = 'opt-body';
          const oname = document.createElement('span');
          oname.className = 'opt-name';
          oname.textContent = opt.name;
          const odesc = document.createElement('span');
          odesc.className = 'opt-desc';
          odesc.textContent = opt.desc;
          body.append(oname, odesc);
          card.append(radio, body);

          card.addEventListener('click', () => {
            settings[row.key] = opt.value;
            saveSettings();
            grid.querySelectorAll<HTMLElement>('.opt-card').forEach((c) => c.classList.toggle('on', c === card));
          });
          grid.appendChild(card);
        }

        r.append(head, grid);
        wrap.appendChild(r);
      }

      const note = document.createElement('p');
      note.className = 'set-note';
      note.textContent = '只影响之后插入的图片和视频，已经插入的保持不变';
      wrap.appendChild(note);
      box.appendChild(wrap);
    },
  });
}

function toast(text: string) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = text;
  el.toastRoot.appendChild(t);
  requestAnimationFrame(() => t.classList.add('show'));
  setTimeout(() => {
    t.classList.remove('show');
    setTimeout(() => t.remove(), 250);
  }, 1600);
}

/* ---------------- hover tooltip ---------------- */

let tipFor: HTMLElement | null = null;
let tipTimer: number | null = null;

function hideTip() {
  if (tipTimer) {
    window.clearTimeout(tipTimer);
    tipTimer = null;
  }
  tipFor = null;
  el.tooltip.classList.remove('show');
}

function showTip(target: HTMLElement) {
  let text = target.dataset.tip || '';
  if (!text && target.title) {
    text = target.title;
    target.dataset.tip = text;
    target.removeAttribute('title');
    if (!target.getAttribute('aria-label')) target.setAttribute('aria-label', text);
  }
  if (!text) return;
  el.tooltip.textContent = text;
  el.tooltip.classList.add('show');
  const r = target.getBoundingClientRect();
  const tw = el.tooltip.offsetWidth;
  const th = el.tooltip.offsetHeight;
  let left = r.left + r.width / 2 - tw / 2;
  left = Math.max(6, Math.min(window.innerWidth - tw - 6, left));
  let top = r.bottom + 8;
  if (top + th > window.innerHeight - 6) top = r.top - th - 8;
  el.tooltip.style.left = `${Math.round(left)}px`;
  el.tooltip.style.top = `${Math.round(top)}px`;
}

function bindTooltip() {
  document.addEventListener('mouseover', (e) => {
    const t = (e.target as Element | null)?.closest?.('button[title], button[data-tip], [data-tip]') as HTMLElement | null;
    if (!t || t === tipFor) return;
    hideTip();
    tipFor = t;
    tipTimer = window.setTimeout(() => {
      tipTimer = null;
      if (tipFor === t) showTip(t);
    }, 260);
  });
  document.addEventListener('mouseout', (e) => {
    const t = (e.target as Element | null)?.closest?.('button[title], button[data-tip], [data-tip]') as HTMLElement | null;
    if (!t) return;
    const to = e.relatedTarget as Element | null;
    if (to && t.contains(to)) return;
    hideTip();
  });
  document.addEventListener('mousedown', hideTip, true);
  document.addEventListener('scroll', hideTip, true);
  window.addEventListener('blur', hideTip);
}

/* ---------------- editor ---------------- */

const editor = new Editor(el.frame, {
  onInput: () => {
    if (state.mode === 'edit') {
      markDirty(true);
      scheduleCount();
      scheduleWikiConvert();
      scheduleOutlineRefresh();
    }
  },
  onSelectionChange: () => {
    if (state.mode === 'edit') {
      refreshToolbarState();
      scheduleSelToolbar();
    }
  },
  onSaveShortcut: () => {
    void saveCurrent();
  },
  onOpenLink: (href, anchor) => {
    void handleEditorLink(href, anchor);
  },
  onContextMenu: (x, y, target) => {
    openEditorContextMenu(x, y, target);
  },
  onKeyDown: (e) => {
    handleEditorKeyDown(e);
  },
  onPasteText: (text) => handleEditorPasteText(text),
});

/* ---------------- title / dirty ---------------- */

let autoSaveTimer: number | null = null;
let selfTestActive = false;

function scheduleAutoSave() {
  if (selfTestActive || !settings.autoSave || !state.currentPath) return;
  if (autoSaveTimer) window.clearTimeout(autoSaveTimer);
  autoSaveTimer = window.setTimeout(() => {
    autoSaveTimer = null;
    void autoSaveCurrent();
  }, 1800);
}

async function autoSaveCurrent() {
  if (selfTestActive || !settings.autoSave || !state.dirty || !state.currentPath) return;
  await saveCurrent({ silent: true });
}

/** 写盘前先把磁盘上的旧内容留一份快照，再写入新内容 */
async function writeDocWithSnapshot(path: string, html: string): Promise<void> {
  const before = await api.readText(path).catch(() => '');
  if (before && before !== html) {
    await api.saveSnapshot(path, before).catch((e) => console.warn('saveSnapshot failed', e));
  }
  await api.writeText(path, html);
}

function markDirty(v: boolean) {
  state.dirty = v;
  const t = activeTab();
  if (t) {
    t.dirty = v;
    if (!v) t.html = null;
    const dot = tabEls.get(t.path)?.querySelector<HTMLElement>('.tab-dot');
    if (dot) dot.hidden = !v;
  }
  el.statusState.textContent = v ? '未保存' : '已保存';
  el.statusState.classList.toggle('unsaved', v);
  el.btnSave.classList.toggle('pulse', v);
  document.title = state.currentPath ? `${v ? '● ' : ''}${state.currentName} — Folio` : 'Folio';
  if (v) scheduleAutoSave();
}

function updateTitlebar() {
  document.title = state.currentPath ? `${state.dirty ? '● ' : ''}${state.currentName} — Folio` : 'Folio';
}

function showWelcome() {
  el.welcome.hidden = false;
  el.workspace.hidden = true;
  el.btnSave.hidden = true;
  renderRecent();
}

function showWorkspace() {
  el.welcome.hidden = true;
  el.workspace.hidden = false;
  el.btnSave.hidden = false;
}

/* ---------------- sidebar / tree ---------------- */

function renderSidebar() {
  el.libraryName.textContent = state.libraryRoot ? basename(state.libraryRoot) : '选择文件夹…';
  renderTree();
}

function renderTree() {
  el.tree.innerHTML = '';
  if (!state.libraryRoot) {
    el.tree.innerHTML =
      '<div class="tree-empty">还没有打开文件库<br><span>选一个文件夹，里面的 HTML 都会列在这里</span></div>';
    return;
  }
  if (state.tree.length === 0) {
    el.tree.innerHTML = '<div class="tree-empty">这个文件夹里还没有 HTML 文件</div>';
    return;
  }
  const ul = document.createElement('ul');
  ul.className = 'tree-root';
  for (const n of state.tree) ul.appendChild(renderNode(n, 0));
  el.tree.appendChild(ul);
}

function renderNode(node: TreeNode, depth: number): HTMLElement {
  const li = document.createElement('li');
  li.className = 'tree-item';
  if (node.is_dir) {
    const collapsed = state.collapsed.has(node.path);
    const row = document.createElement('div');
    row.className = 'tree-row tree-dir';
    row.style.paddingLeft = `${6 + depth * 14}px`;
    row.dataset.path = node.path;
    row.dataset.name = node.name;
    row.dataset.dir = '1';
    row.innerHTML = `<span class="chev${collapsed ? '' : ' open'}">${icons.chevronRight}</span><span class="ficon">${icons.folder}</span><span class="tname">${escapeHtml(node.name)}</span>`;
    row.title = node.path;
    row.addEventListener('click', () => {
      if (state.collapsed.has(node.path)) state.collapsed.delete(node.path);
      else state.collapsed.add(node.path);
      renderTree();
    });
    li.appendChild(row);
    if (!collapsed) {
      const ul = document.createElement('ul');
      for (const c of node.children) ul.appendChild(renderNode(c, depth + 1));
      li.appendChild(ul);
    }
  } else {
    const row = document.createElement('div');
    row.className = 'tree-row tree-file' + (node.path === state.currentPath ? ' active' : '');
    row.style.paddingLeft = `${22 + depth * 14}px`;
    row.dataset.path = node.path;
    row.dataset.name = node.name;
    row.dataset.dir = '0';
    row.innerHTML = `<span class="ficon">${icons.file}</span><span class="tname">${escapeHtml(node.name)}</span>`;
    row.title = node.path;
    row.addEventListener('click', () => {
      void requestOpenFile(node.path);
    });
    li.appendChild(row);
  }
  return li;
}

async function refreshTree() {
  if (state.libraryRoot) {
    try {
      state.tree = await api.listTree(state.libraryRoot);
    } catch (e) {
      console.error('listTree failed', e);
      state.tree = [];
    }
  } else {
    state.tree = [];
  }
  renderSidebar();
  if (state.backlinksOpen) void refreshLinks();
}

function pushRecent(path: string) {
  state.recent = [path, ...state.recent.filter((p) => p !== path)].slice(0, 8);
  localStorage.setItem('folio.recent', JSON.stringify(state.recent));
}

function renderRecent() {
  if (state.recent.length === 0) {
    el.recentBox.hidden = true;
    return;
  }
  el.recentBox.hidden = false;
  el.recentList.innerHTML = '';
  for (const p of state.recent) {
    const b = document.createElement('button');
    b.className = 'recent-item';
    b.title = p;
    b.innerHTML = `<span class="recent-name">${escapeHtml(basename(p))}</span><span class="recent-dir">${escapeHtml(dirname(p))}</span>`;
    b.addEventListener('click', async () => {
      if (!(await api.exists(p))) {
        toast('这个文件已经不在了');
        return;
      }
      await requestOpenFile(p);
    });
    el.recentList.appendChild(b);
  }
}

/* ---------------- sidebar create / context menu ---------------- */

function sanitizeFsName(raw: string): string {
  return raw
    .trim()
    .replace(/[\\/:*?"<>|]/g, '-')
    .replace(/^\.+/, '')
    .trim();
}

function fillTemplateHtml(tpl: BuiltinTemplate, docTitle: string): string {
  const title = escapeHtml(docTitle);
  if (tpl.html) {
    return /<title>[\s\S]*?<\/title>/i.test(tpl.html)
      ? tpl.html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${title}</title>`)
      : tpl.html.replace(/<head([^>]*)>/i, `<head$1>\n  <title>${title}</title>`);
  }
  return newDocTemplate(docTitle);
}

function renderTemplatePicker(box: HTMLElement, getChosen: () => string, setChosen: (id: string) => void) {
  const wrap = document.createElement('div');
  wrap.className = 'field';
  const lab = document.createElement('label');
  lab.textContent = '从模板开始';
  const grid = document.createElement('div');
  grid.className = 'tpl-grid';
  const cards: HTMLElement[] = [];
  for (const tpl of BUILTIN_TEMPLATES) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'tpl-card' + (tpl.id === getChosen() ? ' on' : '');
    const nm = document.createElement('div');
    nm.className = 'tpl-name';
    nm.textContent = tpl.name;
    const ds = document.createElement('div');
    ds.className = 'tpl-desc';
    ds.textContent = tpl.desc;
    card.append(nm, ds);
    card.addEventListener('click', () => {
      setChosen(tpl.id);
      cards.forEach((c) => c.classList.toggle('on', c === card));
    });
    cards.push(card);
    grid.appendChild(card);
  }
  wrap.append(lab, grid);
  box.appendChild(wrap);
}

async function newFileInDir(dir: string) {
  let chosen = 'blank';
  const res = await openModal({
    title: '新建文件',
    fields: [{ key: 'name', label: `文件名（建在 ${basename(dir) || dir} 里）`, placeholder: '例如：新文档', value: '未命名' }],
    render: (box) => renderTemplatePicker(box, () => chosen, (id) => (chosen = id)),
    buttons: [
      { label: '取消', value: 'cancel' },
      { label: '创建', value: 'ok', primary: true },
    ],
  });
  if (!res || res.value !== 'ok') return;
  let name = sanitizeFsName(res.fields.name || '');
  if (!name) return;
  if (!/\.html?$/i.test(name)) name += '.html';
  const target = joinPath(dir, name);
  if (await api.exists(target)) {
    await alertBox('已存在同名文件', `“${name}”已经在目录里了`);
    return;
  }
  try {
    const tpl = BUILTIN_TEMPLATES.find((t) => t.id === chosen) ?? BUILTIN_TEMPLATES[0]!;
    await api.writeText(target, fillTemplateHtml(tpl, stripExt(name)));
  } catch (e) {
    await alertBox('创建失败', String(e));
    return;
  }
  await refreshTree();
  await openFileByPath(target);
  toast(chosen === 'blank' ? '已新建文件' : '已按模板新建');
}

async function newFolderInDir(dir: string) {
  const res = await openModal({
    title: '新建文件夹',
    fields: [{ key: 'name', label: `文件夹名（建在 ${basename(dir) || dir} 里）`, placeholder: '例如：笔记', value: '新文件夹' }],
    buttons: [
      { label: '取消', value: 'cancel' },
      { label: '创建', value: 'ok', primary: true },
    ],
  });
  if (!res || res.value !== 'ok') return;
  const name = sanitizeFsName(res.fields.name || '');
  if (!name) return;
  const target = joinPath(dir, name);
  if (await api.exists(target)) {
    await alertBox('已存在同名文件夹', `“${name}”已经在目录里了`);
    return;
  }
  try {
    await api.createFolder(target);
  } catch (e) {
    await alertBox('创建失败', String(e));
    return;
  }
  state.collapsed.delete(dir);
  await refreshTree();
  toast('已新建文件夹');
}

function hideCtxMenu() {
  el.ctxMenu.hidden = true;
  el.ctxMenu.innerHTML = '';
}

interface CtxInfo {
  path: string;
  name: string;
  isDir: boolean;
}

async function removeTabsFor(targetPath: string, isDir: boolean) {
  const affected = state.tabs.filter((t) => t.path === targetPath || (isDir && isInside(t.path, targetPath)));
  if (affected.length === 0) return;
  const activeAffected = affected.some((t) => t.path === state.currentPath);
  const firstIdx = state.tabs.findIndex((t) => affected.includes(t));
  state.tabs = state.tabs.filter((t) => !affected.includes(t));
  if (!activeAffected) {
    renderTabs();
    return;
  }
  state.currentPath = null;
  state.currentName = '';
  state.dirty = false;
  state.mode = 'edit';
  if (state.tabs.length > 0) {
    const next = state.tabs[Math.min(firstIdx, state.tabs.length - 1)];
    renderTabs();
    await activateTab(next.path);
  } else {
    el.source.value = '';
    markDirty(false);
    updateTitlebar();
    renderTabs();
    renderTree();
    el.statusPath.textContent = '';
    el.statusPath.title = '';
    el.statusCount.textContent = '';
    showWelcome();
    if (state.outlineOpen) setOutlineOpen(false);
    renderBacklinks();
    renderOutline();
  }
}

async function deleteEntry(info: CtxInfo) {
  const isDir = info.isDir;
  const isRoot = !!state.libraryRoot && normalizePath(info.path) === normalizePath(state.libraryRoot);
  const res = await openModal({
    title: isDir ? '删除文件夹' : '删除文件',
    message: isRoot
      ? `“${info.name}”是当前文件库，删除会把里面所有内容从本地磁盘彻底删除，不能恢复。`
      : isDir
        ? `文件夹“${info.name}”和里面的所有内容都会从本地磁盘彻底删除，不能恢复。`
        : `“${info.name}”会从本地磁盘彻底删除，不能恢复。`,
    buttons: [
      { label: '取消', value: 'cancel' },
      { label: '删除', value: 'delete', danger: true },
    ],
  });
  if (!res || res.value !== 'delete') return;
  try {
    await api.deletePath(info.path);
  } catch (e) {
    await alertBox('删除失败', String(e));
    return;
  }
  await removeTabsFor(info.path, isDir);
  if (isRoot) {
    state.libraryRoot = null;
    localStorage.removeItem('folio.library');
    syncCliLibrary('');
    state.tree = [];
    renderSidebar();
    if (state.outlineOpen) setOutlineOpen(false);
    renderBacklinks();
  } else {
    await refreshTree();
    if (state.outlineOpen) renderOutline();
  }
  toast(isDir ? '已删除文件夹' : '已删除文件');
}

async function reloadTabFromCurrent(tab: TagState) {
  let html: string;
  if (tab.html !== null) {
    html = tab.html;
  } else {
    try {
      html = await api.readText(tab.path);
    } catch {
      return;
    }
  }
  if (tab.mode === 'source') {
    el.source.value = html;
    return;
  }
  await editor.load(html, dirname(tab.path), tab.mode);
  applyModeUi();
  updateWordCount();
  refreshToolbarState();
  if (tab.mode === 'edit') editor.focus();
}

function rewriteLinksInHtml(html: string, sourceFile: string, oldPath: string, newPath: string, isDir: boolean): string {
  let out = html;
  const sourceDir = dirname(sourceFile);
  const oldStem = stripExt(basename(oldPath));
  const newStem = stripExt(basename(newPath));
  const oldFile = basename(oldPath);
  const newFile = basename(newPath);
  const matchWikiName = (name: string): string | null => {
    const low = name.trim().toLowerCase();
    if (!low) return null;
    if (low === oldStem.toLowerCase()) return newStem;
    if (low === oldFile.toLowerCase()) return newFile;
    return null;
  };

  out = out.replace(/<a\b[^>]*>/gi, (tag) =>
    tag.replace(/(\bhref\s*=\s*)(["'])([^"']*)\2/i, (m: string, pre: string, q: string, val: string) => {
      const v = val;
      if (!v || v.startsWith('#') || /^[a-z][a-z0-9+.-]*:/i.test(v)) return m;
      const hashIdx = v.indexOf('#');
      const beforeHash = hashIdx >= 0 ? v.slice(0, hashIdx) : v;
      const hashPart = hashIdx >= 0 ? v.slice(hashIdx) : '';
      const qIdx = beforeHash.indexOf('?');
      const pathPart = qIdx >= 0 ? beforeHash.slice(0, qIdx) : beforeHash;
      const queryPart = qIdx >= 0 ? beforeHash.slice(qIdx) : '';
      if (!pathPart) return m;
      let decoded = pathPart;
      try {
        decoded = decodeURIComponent(pathPart);
      } catch {
        /* ignore */
      }
      if (!/\.(html?|htm)$/i.test(decoded)) return m;
      const abs = normalizePath(joinPath(sourceDir, decoded));
      let newAbs: string | null = null;
      if (abs === oldPath) newAbs = newPath;
      else if (isDir && isInside(abs, oldPath)) newAbs = newPath + abs.slice(oldPath.length);
      if (!newAbs) return m;
      const rel = relativePath(sourceDir, newAbs);
      return `${pre}${q}${rel}${queryPart}${hashPart}${q}`;
    })
  );

  if (!isDir) {
    out = out.replace(
      /(<a\b[^>]*?data-folio-wikilink\s*=\s*)(["'])([^"']*)\2([^>]*>)([\s\S]*?)<\/a>/gi,
      (m: string, pre: string, q: string, val: string, tail: string, inner: string) => {
        const hashIdx = val.indexOf('#');
        const name = hashIdx >= 0 ? val.slice(0, hashIdx) : val;
        const rest = hashIdx >= 0 ? val.slice(hashIdx) : '';
        const rep = matchWikiName(name);
        if (!rep) return m;
        let newInner = inner;
        const innerTrim = inner.trim();
        if (innerTrim && !/[<>]/.test(innerTrim)) {
          const iHash = innerTrim.indexOf('#');
          const iName = iHash >= 0 ? innerTrim.slice(0, iHash) : innerTrim;
          if (matchWikiName(iName)) {
            newInner = iHash >= 0 ? `${rep}${innerTrim.slice(iHash)}` : rep;
          }
        }
        return `${pre}${q}${rep}${rest}${q}${tail}${newInner}</a>`;
      }
    );
    // 已解析的双链：若显示文字就是旧文件名，也一起改成新名字
    out = out.replace(
      /(<a\b[^>]*class\s*=\s*["'][^"']*folio-wikilink[^"']*["'][^>]*>)([^<>]+)<\/a>/gi,
      (m: string, open: string, inner: string) => {
        const t = inner.trim();
        if (!t) return m;
        const hashIdx = t.indexOf('#');
        const name = hashIdx >= 0 ? t.slice(0, hashIdx) : t;
        const rep = matchWikiName(name);
        if (!rep) return m;
        const rest = hashIdx >= 0 ? t.slice(hashIdx) : '';
        return `${open}${rep}${rest}</a>`;
      }
    );
    out = out.replace(/\[\[([^\[\]<>]{1,80})\]\]/g, (m: string, inner: string) => {
      const hashIdx = inner.indexOf('#');
      const name = hashIdx >= 0 ? inner.slice(0, hashIdx) : inner;
      const rest = hashIdx >= 0 ? inner.slice(hashIdx) : '';
      const rep = matchWikiName(name);
      return rep ? `[[${rep}${rest}]]` : m;
    });
  }
  return out;
}

async function afterPathRenamed(oldPath: string, newPath: string, isDir: boolean) {
  const isRoot = !!state.libraryRoot && normalizePath(oldPath) === normalizePath(state.libraryRoot);
  const changedFiles = new Set<string>();

  if (!isRoot && state.libraryRoot) {
    try {
      const fresh = await api.listTree(state.libraryRoot);
      const files: string[] = [];
      const walk = (nodes: TreeNode[]) => {
        for (const n of nodes) {
          if (n.is_dir) walk(n.children);
          else files.push(n.path);
        }
      };
      walk(fresh);
      for (const file of files) {
        let html: string;
        try {
          html = await api.readText(file);
        } catch {
          continue;
        }
        const updated = rewriteLinksInHtml(html, file, oldPath, newPath, isDir);
        if (updated !== html) {
          try {
            await api.writeText(file, updated);
            changedFiles.add(file);
          } catch {
            /* ignore */
          }
        }
      }
    } catch (e) {
      console.error('rewrite links failed', e);
    }
  }

  const mapPath = (p: string) =>
    p === oldPath ? newPath : isDir && isInside(p, oldPath) ? newPath + p.slice(oldPath.length) : p;

  state.recent = state.recent.map(mapPath);
  localStorage.setItem('folio.recent', JSON.stringify(state.recent));
  renderRecent();

  if (isRoot) {
    state.libraryRoot = newPath;
    localStorage.setItem('folio.library', newPath);
    syncCliLibrary(newPath);
  }
  state.collapsed = new Set(Array.from(state.collapsed).map(mapPath));

  stashActiveTab();

  const oldCurrent = state.currentPath;
  const reloadSet = new Set<TagState>();
  for (const t of state.tabs) {
    const np = mapPath(t.path);
    if (np !== t.path) {
      t.path = np;
      t.name = basename(np);
      if (!t.dirty) t.html = null;
      reloadSet.add(t);
    } else if (changedFiles.has(t.path) && !t.dirty) {
      t.html = null;
      reloadSet.add(t);
    }
  }
  const mappedCurrent = oldCurrent ? mapPath(oldCurrent) : null;
  const curTab = mappedCurrent ? state.tabs.find((t) => t.path === mappedCurrent) ?? null : null;
  if (curTab && mappedCurrent !== state.currentPath) {
    state.currentPath = curTab.path;
    state.currentName = curTab.name;
  }

  await refreshTree();
  renderTabs();
  updateTitlebar();
  if (state.currentPath) {
    el.statusPath.textContent = state.currentPath;
    el.statusPath.title = state.currentPath;
  }
  if (curTab && reloadSet.has(curTab)) {
    await reloadTabFromCurrent(curTab);
  }
  if (state.backlinksOpen) void refreshLinks();
  if (state.outlineOpen) renderOutline();
}

async function renameEntry(info: CtxInfo) {
  const isDir = info.isDir;
  const isRoot = !!state.libraryRoot && normalizePath(info.path) === normalizePath(state.libraryRoot);
  const res = await openModal({
    title: isDir ? '重命名文件夹' : '重命名文件',
    message: isRoot ? '这是当前文件库文件夹，改名后文件库路径也会一起更新' : '改名会同步修改本地文件名，并自动更新库里指向它的双链',
    fields: [{ key: 'name', label: '新名称', value: info.name }],
    buttons: [
      { label: '取消', value: 'cancel' },
      { label: '重命名', value: 'ok', primary: true },
    ],
  });
  if (!res || res.value !== 'ok') return;
  let newName = sanitizeFsName(res.fields.name || '');
  if (!newName) return;
  if (!isDir && !/\.(html?|htm)$/i.test(newName)) {
    const m = info.name.match(/\.(html?|htm)$/i);
    newName += m ? m[0] : '.html';
  }
  if (newName === info.name) return;
  const oldPath = info.path;
  const newPath = joinPath(dirname(oldPath), newName);
  stashActiveTab();
  try {
    await api.renamePath(oldPath, newPath);
  } catch (e) {
    await alertBox('重命名失败', String(e));
    return;
  }
  await afterPathRenamed(oldPath, newPath, isDir);
  toast('已重命名');
}

interface MenuEntry {
  label: string;
  icon?: string;
  danger?: boolean;
  action: () => void;
}
type MenuItem = MenuEntry | 'sep';

function showPopupMenu(items: MenuItem[], x: number, y: number) {
  const menu = el.ctxMenu;
  menu.innerHTML = '';
  for (const it of items) {
    if (it === 'sep') {
      const sep = document.createElement('div');
      sep.className = 'ctx-sep';
      menu.appendChild(sep);
      continue;
    }
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'ctx-item' + (it.danger ? ' danger' : '');
    if (it.icon) {
      const ic = document.createElement('span');
      ic.innerHTML = it.icon;
      b.appendChild(ic);
    }
    const lab = document.createElement('span');
    lab.textContent = it.label;
    b.appendChild(lab);
    b.addEventListener('click', () => {
      hideCtxMenu();
      it.action();
    });
    menu.appendChild(b);
  }
  menu.style.left = '0px';
  menu.style.top = '0px';
  menu.hidden = false;
  const mw = menu.offsetWidth;
  const mh = menu.offsetHeight;
  menu.style.left = `${Math.max(6, Math.min(window.innerWidth - mw - 6, x))}px`;
  menu.style.top = `${Math.max(6, Math.min(window.innerHeight - mh - 6, y))}px`;
}

function openCtxMenu(x: number, y: number, info: CtxInfo | null) {
  const items: MenuItem[] = [];
  if (!info) {
    if (state.libraryRoot) {
      const root = state.libraryRoot;
      items.push(
        { label: '新建文件', icon: icons.plus, action: () => void newFileInDir(root) },
        { label: '新建文件夹', icon: icons.folderPlus, action: () => void newFolderInDir(root) },
        'sep',
        { label: '刷新文件列表', icon: icons.refresh, action: () => void refreshTree() }
      );
    } else {
      items.push({ label: '选择文件库文件夹…', icon: icons.folder, action: () => void chooseLibrary() });
    }
  } else if (info.isDir) {
    items.push(
      { label: '新建文件', icon: icons.plus, action: () => void newFileInDir(info.path) },
      { label: '新建文件夹', icon: icons.folderPlus, action: () => void newFolderInDir(info.path) },
      'sep',
      { label: '重命名…', icon: icons.rename, action: () => void renameEntry(info) },
      { label: '打开本地目录', icon: icons.folderOpen, action: () => void api.openLocal(info.path, false).catch((e) => toast(String(e))) },
      'sep',
      { label: '删除文件夹', icon: icons.trash, danger: true, action: () => void deleteEntry(info) }
    );
  } else {
    items.push(
      { label: '重命名…', icon: icons.rename, action: () => void renameEntry(info) },
      { label: '打开本地目录', icon: icons.folderOpen, action: () => void api.openLocal(info.path, true).catch((e) => toast(String(e))) },
      { label: '历史版本…', icon: icons.history, action: () => void openHistory(info.path) },
      'sep',
      { label: '删除文件', icon: icons.trash, danger: true, action: () => void deleteEntry(info) }
    );
  }
  showPopupMenu(items, x, y);
}

/* ---------------- tabs ---------------- */

const tabEls = new Map<string, HTMLElement>();

function activeTab(): TagState | null {
  return state.currentPath ? state.tabs.find((t) => t.path === state.currentPath) ?? null : null;
}

function setTabDot(path: string, dirty: boolean) {
  const dot = tabEls.get(path)?.querySelector<HTMLElement>('.tab-dot');
  if (dot) dot.hidden = !dirty;
}

function renderTabs() {
  el.tabbar.innerHTML = '';
  tabEls.clear();
  for (const t of state.tabs) {
    const tabEl = document.createElement('div');
    tabEl.className = 'tab' + (t.path === state.currentPath ? ' active' : '');
    tabEl.title = t.path;

    const dot = document.createElement('span');
    dot.className = 'tab-dot';
    dot.hidden = !t.dirty;

    const name = document.createElement('span');
    name.className = 'tab-name';
    name.textContent = t.name;

    const close = document.createElement('button');
    close.className = 'tab-close';
    close.title = '关闭标签页 ⌘W';
    close.innerHTML = icons.close;
    close.addEventListener('click', (e) => {
      e.stopPropagation();
      void closeTab(t.path);
    });

    tabEl.addEventListener('click', () => void activateTab(t.path));
    tabEl.addEventListener('auxclick', (e) => {
      if (e.button === 1) {
        e.preventDefault();
        void closeTab(t.path);
      }
    });

    tabEl.append(dot, name, close);
    el.tabbar.appendChild(tabEl);
    tabEls.set(t.path, tabEl);
  }
  const cur = state.currentPath ? tabEls.get(state.currentPath) : null;
  cur?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function stashActiveTab() {
  const t = activeTab();
  if (!t) return;
  try {
    if (state.mode === 'source') {
      if (t.dirty) t.html = el.source.value;
      t.scroll = el.source.scrollTop;
    } else {
      if (t.dirty) t.html = editor.serialize();
      t.scroll = el.frame.contentWindow?.scrollY ?? 0;
    }
  } catch {
    /* ignore */
  }
  t.mode = state.mode;
  t.dirty = state.dirty;
}

function restoreScroll(t: TagState) {
  const y = t.scroll;
  if (!y) return;
  window.setTimeout(() => {
    if (t.path !== state.currentPath) return;
    if (state.mode === 'source') {
      el.source.scrollTop = y;
    } else {
      try {
        el.frame.contentWindow?.scrollTo(0, y);
      } catch {
        /* ignore */
      }
    }
  }, 60);
}

async function saveTab(t: TagState): Promise<boolean> {
  if (t.path === state.currentPath) return await saveCurrent();
  if (!t.dirty) return true;
  if (t.html === null) {
    t.dirty = false;
    setTabDot(t.path, false);
    return true;
  }
  try {
    const before = await api.readText(t.path).catch(() => '');
    if (before && before !== t.html) await api.saveSnapshot(t.path, before).catch(() => undefined);
    await api.writeText(t.path, t.html);
    t.dirty = false;
    t.html = null;
    setTabDot(t.path, false);
    toast('已保存');
    return true;
  } catch (e) {
    await alertBox('保存失败', String(e));
    return false;
  }
}

async function askUnsaved(names: string[]): Promise<'cancel' | 'discard' | 'save'> {
  const label = names.length === 1 ? `“${names[0]}”` : `这 ${names.length} 个文件`;
  const res = await openModal({
    title: '有未保存的修改',
    message: `${label}还没保存，要怎么处理？`,
    buttons: [
      { label: '取消', value: 'cancel' },
      { label: '不保存', value: 'discard', danger: true },
      { label: names.length === 1 ? '保存' : '全部保存', value: 'save', primary: true },
    ],
  });
  if (!res || res.value === 'cancel') return 'cancel';
  return res.value === 'save' ? 'save' : 'discard';
}

async function switchTabByOffset(delta: number): Promise<void> {
  if (!state.tabs.length || !state.currentPath) return;
  if (el.modalRoot && el.modalRoot.childElementCount > 0) return;
  const idx = state.tabs.findIndex((t) => t.path === state.currentPath);
  if (idx < 0) return;
  const next = (idx + delta + state.tabs.length) % state.tabs.length;
  const target = state.tabs[next];
  if (target && target.path !== state.currentPath) await activateTab(target.path);
}

async function activateTab(path: string) {
  if (path === state.currentPath) return;
  const t = state.tabs.find((x) => x.path === path);
  if (!t) return;
  let html: string;
  if (t.html !== null) {
    html = t.html;
  } else {
    try {
      html = await api.readText(t.path);
    } catch (e) {
      await alertBox('打开失败', String(e));
      return;
    }
  }
  stashActiveTab();
  state.currentPath = t.path;
  state.currentName = t.name;
  state.mode = t.mode;
  if (t.mode === 'source') {
    el.source.value = html;
  } else {
    await editor.load(html, dirname(t.path), t.mode);
  }
  showWorkspace();
  applyModeUi();
  renderTabs();
  renderTree();
  markDirty(t.dirty);
  updateTitlebar();
  el.statusPath.textContent = t.path;
  el.statusPath.title = t.path;
  updateWordCount();
  refreshToolbarState();
  restoreScroll(t);
  if (t.mode === 'edit') editor.focus();
  if (state.backlinksOpen) void refreshLinks();
  outlineActive = 0;
  if (state.outlineOpen) renderOutline();
}

async function closeTab(path: string) {
  const idx = state.tabs.findIndex((t) => t.path === path);
  if (idx < 0) return;
  const t = state.tabs[idx];
  if (t.dirty) {
    const choice = await askUnsaved([t.name]);
    if (choice === 'cancel') return;
    if (choice === 'save' && !(await saveTab(t))) return;
  }
  const isActive = t.path === state.currentPath;
  state.tabs.splice(idx, 1);
  if (!isActive) {
    renderTabs();
    return;
  }
  state.currentPath = null;
  state.currentName = '';
  state.dirty = false;
  state.mode = 'edit';
  if (state.tabs.length > 0) {
    const next = state.tabs[Math.min(idx, state.tabs.length - 1)];
    await activateTab(next.path);
  } else {
    el.source.value = '';
    markDirty(false);
    updateTitlebar();
    renderTabs();
    renderTree();
    el.statusPath.textContent = '';
    el.statusPath.title = '';
    el.statusCount.textContent = '';
    showWelcome();
    if (state.outlineOpen) setOutlineOpen(false);
    renderBacklinks();
    renderOutline();
  }
}

async function confirmCloseWindow(): Promise<boolean> {
  const dirtyTabs = state.tabs.filter((t) => t.dirty);
  if (dirtyTabs.length === 0) return true;
  const choice = await askUnsaved(dirtyTabs.map((t) => t.name));
  if (choice === 'cancel') return false;
  if (choice === 'discard') return true;
  for (const t of dirtyTabs) {
    if (!(await saveTab(t))) return false;
  }
  return true;
}

/* ---------------- file operations ---------------- */

async function chooseLibrary() {
  const dir = await dialogOpen({ directory: true, multiple: false, title: '选择文件夹作为文件库' });
  if (!dir || typeof dir !== 'string') return;
  state.libraryRoot = dir;
  state.collapsed.clear();
  localStorage.setItem('folio.library', dir);
  syncCliLibrary(dir);
  await refreshTree();
  toast('文件库已切换');
}

function applyModeUi() {
  el.modeSwitch.querySelectorAll<HTMLButtonElement>('.seg').forEach((b) => {
    b.classList.toggle('active', b.dataset.mode === state.mode);
  });
  const editing = state.mode === 'edit';
  el.formatTools.classList.toggle('is-disabled', !editing);
  el.frame.hidden = state.mode === 'source';
  el.source.hidden = state.mode !== 'source';
}

async function openFileByPath(path: string) {
  closeSlashMenu();
  el.selToolbar.hidden = true;
  if (state.tabs.some((t) => t.path === path)) {
    await activateTab(path);
    return;
  }
  let text: string;
  try {
    text = await api.readText(path);
  } catch (e) {
    await alertBox('打开失败', String(e));
    return;
  }
  stashActiveTab();
  const tab: TagState = { path, name: basename(path), dirty: false, mode: 'edit', html: null, scroll: 0 };
  state.tabs.push(tab);
  state.currentPath = path;
  state.currentName = tab.name;
  state.mode = 'edit';
  await editor.load(text, dirname(path), 'edit');
  pushRecent(path);
  markDirty(false);
  showWorkspace();
  applyModeUi();
  renderTabs();
  renderTree();
  updateTitlebar();
  el.statusPath.textContent = path;
  el.statusPath.title = path;
  updateWordCount();
  refreshToolbarState();
  if (state.backlinksOpen) void refreshLinks();
  outlineActive = 0;
  if (state.outlineOpen) renderOutline();
}

async function requestOpenFile(path: string) {
  await openFileByPath(path);
}

async function handleDroppedPaths(paths: string[]) {
  const htmls = paths.filter((p) => /\.html?$/i.test(p));
  if (htmls.length === 0) {
    toast('只支持打开 HTML 文件');
    return;
  }
  for (const p of htmls) {
    await openFileByPath(p);
  }
  toast(htmls.length > 1 ? `已打开 ${htmls.length} 个文件` : '已打开');
}

async function openFileDialog() {
  const picked = await dialogOpen({
    multiple: false,
    title: '打开 HTML 文件',
    filters: [{ name: 'HTML 文档', extensions: ['html', 'htm'] }],
  });
  if (typeof picked === 'string') await requestOpenFile(picked);
}

async function newDocument() {
  let chosen = 'blank';
  const res = await openModal({
    title: '新建文档',
    message: '选一个模板，下一步选择保存位置',
    fields: [{ key: 'name', label: '文件名', placeholder: '例如：新文档', value: '未命名' }],
    render: (box) => renderTemplatePicker(box, () => chosen, (id) => (chosen = id)),
    buttons: [
      { label: '取消', value: 'cancel' },
      { label: '选位置并创建', value: 'ok', primary: true },
    ],
  });
  if (!res || res.value !== 'ok') return;
  const cleanName = sanitizeFsName(res.fields.name || '未命名') || '未命名';
  const baseDir = state.libraryRoot || (await api.homeDir());
  let path = await dialogSave({
    title: '新建 HTML 文档',
    defaultPath: joinPath(baseDir, /\.html?$/i.test(cleanName) ? cleanName : `${cleanName}.html`),
    filters: [{ name: 'HTML 文档', extensions: ['html'] }],
  });
  if (!path) return;
  if (!/\.(html?|htm)$/i.test(path)) path += '.html';
  const title = stripExt(basename(path));
  try {
    const tpl = BUILTIN_TEMPLATES.find((t) => t.id === chosen) ?? BUILTIN_TEMPLATES[0]!;
    await api.writeText(path, fillTemplateHtml(tpl, title));
  } catch (e) {
    await alertBox('创建失败', String(e));
    return;
  }
  if (state.libraryRoot && isInside(path, state.libraryRoot)) await refreshTree();
  await openFileByPath(path);
  toast(chosen === 'blank' ? '已新建文档' : '已按模板新建');
}

async function saveCurrent(opts?: { silent?: boolean }): Promise<boolean> {
  const silent = !!opts?.silent;
  if (!state.currentPath) return false;
  const html = state.mode === 'source' ? el.source.value : editor.serialize();
  if (state.mode !== 'source' && !html) return false;
  try {
    await writeDocWithSnapshot(state.currentPath, html);
    if (silent) {
      const now = state.mode === 'source' ? el.source.value : editor.serialize();
      if (now !== html) {
        // 保存期间用户又改了内容，不清 dirty，继续等下一轮自动保存
        scheduleAutoSave();
        return true;
      }
    }
    markDirty(false);
    updateWordCount();
    if (!silent) toast('已保存');
    if (state.backlinksOpen) void refreshLinks();
    return true;
  } catch (e) {
    if (!silent) await alertBox('保存失败', String(e));
    else console.warn('autoSave failed', e);
    return false;
  }
}

async function setMode(mode: Mode) {
  if (!state.currentPath || mode === state.mode) return;
  closeSlashMenu();
  el.selToolbar.hidden = true;
  const prev = state.mode;
  const curPath = state.currentPath;
  if (mode === 'source') {
    el.source.value = editor.serialize();
    state.mode = 'source';
    applyModeUi();
  } else if (prev === 'source') {
    const html = el.source.value;
    state.mode = mode;
    applyModeUi();
    await editor.load(html, dirname(curPath), mode);
    if (mode === 'edit') editor.focus();
  } else {
    state.mode = mode;
    editor.setEditable(mode === 'edit');
    applyModeUi();
  }
  const t = activeTab();
  if (t) t.mode = mode;
  updateWordCount();
  refreshToolbarState();
  if (state.outlineOpen) renderOutline();
}

/* ---------------- writing experience: markdown shortcuts & slash menu ---------------- */

let mdBusy = false;

function todayLabel(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function todoHtml(text = '待办事项'): string {
  return `<div class="folio-todo-item"><input type="checkbox" contenteditable="false"><span>${escapeHtml(text)}</span></div>`;
}

function tableHtml(rows: number, cols: number): string {
  const border = 'border:1px solid #d8cfc0;padding:8px 10px';
  let html = '<table class="folio-table" style="border-collapse:collapse;width:100%;margin:12px 0"><thead><tr>';
  for (let c = 0; c < cols; c++) html += `<th style="${border};background:#f7f1e6;text-align:left">列 ${c + 1}</th>`;
  html += '</tr></thead><tbody>';
  for (let r = 0; r < rows - 1; r++) {
    html += '<tr>';
    for (let c = 0; c < cols; c++) html += `<td style="${border}"><br></td>`;
    html += '</tr>';
  }
  html += '</tbody></table><p><br></p>';
  return html;
}

function calloutHtml(kind: 'note' | 'tip' | 'warn', body = '在这里写内容…'): string {
  const map = {
    note: { label: '提示', color: '#c05a2c', bg: '#fbf1e8' },
    tip: { label: '注意', color: '#b07a1f', bg: '#fdf6e5' },
    warn: { label: '警告', color: '#b23a2c', bg: '#fbece9' },
  };
  const m = map[kind];
  return `<div class="folio-callout" style="margin:14px 0;padding:12px 16px;border-left:4px solid ${m.color};background:${m.bg};border-radius:0 10px 10px 0"><strong style="color:${m.color}">${m.label}</strong><p style="margin:6px 0 0">${escapeHtml(body)}</p></div><p><br></p>`;
}

function placeCaretIn(el: Element) {
  const d = editor.getDoc();
  if (!d) return;
  const range = d.createRange();
  range.selectNodeContents(el);
  range.collapse(false);
  const sel = d.getSelection();
  if (sel) {
    sel.removeAllRanges();
    sel.addRange(range);
  }
  editor.captureSelection();
}

function insertBlockHtml(html: string) {
  if (state.mode !== 'edit') return;
  const d = editor.getDoc();
  const sel = d?.getSelection();
  if (d && sel && sel.rangeCount) {
    const r = sel.getRangeAt(0);
    const startEl = r.startContainer.nodeType === 1 ? (r.startContainer as Element) : r.startContainer.parentElement;
    const block = startEl?.closest?.('p,div,li,h1,h2,h3,h4,h5,h6,blockquote,pre,td,th') ?? null;
    if (block && block.tagName === 'P' && !(block.textContent || '').trim() && r.collapsed) {
      const range = d.createRange();
      range.selectNode(block);
      sel.removeAllRanges();
      sel.addRange(range);
    }
  }
  editor.insertHtml(html);
  // 如果尾部插入了占位空段落，把光标放进这个段落里，接着打字不会跑到 body 根上
  if (/<p><br><\/p>\s*$/.test(html)) {
    const d2 = editor.getDoc();
    const sel2 = d2?.getSelection();
    if (d2 && sel2 && sel2.rangeCount) {
      const r = sel2.getRangeAt(0);
      let before: Node | null = null;
      if (r.startContainer.nodeType === 1 && r.startOffset > 0) {
        before = r.startContainer.childNodes[r.startOffset - 1] ?? null;
      } else {
        before = r.startContainer.previousSibling;
      }
      if (before && before.nodeType === 1) {
        const elx = before as Element;
        if (elx.tagName === 'P' && !(elx.textContent || '').trim() && elx.querySelector('br')) {
          const nr = d2.createRange();
          nr.selectNodeContents(elx);
          nr.collapse(true);
          sel2.removeAllRanges();
          sel2.addRange(nr);
          editor.captureSelection();
        }
      }
    }
  }
  markDirty(true);
  scheduleCount();
  scheduleOutlineRefresh();
}

function deleteBeforeCaret(node: Text, offset: number, len: number) {
  const d = editor.getDoc();
  if (!d || len <= 0) return;
  const sel = d.getSelection();
  if (!sel) return;
  const r = d.createRange();
  r.setStart(node, Math.max(0, offset - len));
  r.setEnd(node, offset);
  sel.removeAllRanges();
  sel.addRange(r);
  d.execCommand('delete', false);
}

function textBeforeCaretInBlock(node: Text, offset: number, block: Element): string {
  const d = editor.getDoc();
  if (!d) return '';
  const r = d.createRange();
  r.selectNodeContents(block);
  try {
    r.setEnd(node, offset);
  } catch {
    return '';
  }
  return r.toString();
}

/** Markdown 式快捷输入：在行首敲 `# `、`- `、`1. `、`> `、``` 等自动转格式 */
function tryMarkdownShortcuts(): boolean {
  if (mdBusy || convertingWiki || state.mode !== 'edit' || !state.currentPath) return false;
  const d = editor.getDoc();
  if (!d) return false;
  const sel = d.getSelection();
  if (!sel || sel.rangeCount === 0) return false;
  const range = sel.getRangeAt(0);
  if (!range.collapsed || range.startContainer.nodeType !== 3) return false;
  const node = range.startContainer as Text;
  const offset = range.startOffset;
  const parent = node.parentElement;
  if (!parent) return false;
  const block = parent.closest('p,div,li,h1,h2,h3,h4,h5,h6,blockquote,pre,td,th');
  if (!block || block.closest('.folio-todo-item') || block.closest('table')) return false;
  const beforeBlock = textBeforeCaretInBlock(node, offset, block);
  mdBusy = true;
  try {
    const heading = /^(#{1,3})(?:\u00a0|\s)$/.exec(beforeBlock);
    if (heading) {
      const level = heading[1].length;
      deleteBeforeCaret(node, offset, heading[0].length);
      editor.setBlockDirect('h' + level);
      return true;
    }
    if (block.tagName === 'LI' && /^\[\s?\]\s$/.test(beforeBlock)) {
      deleteBeforeCaret(node, offset, beforeBlock.length);
      const parentEl = block.parentElement;
      if (parentEl) {
        const div = d.createElement('div');
        div.className = 'folio-todo-item';
        div.innerHTML = `<input type="checkbox" contenteditable="false"><span>${(block as HTMLElement).innerHTML || '待办事项'}</span>`;
        block.replaceWith(div);
        const span = div.querySelector('span');
        if (span) placeCaretIn(span);
        markDirty(true);
        scheduleCount();
        scheduleOutlineRefresh();
        return true;
      }
      return false;
    }
    if (/^[-*+]\s$/.test(beforeBlock)) {
      deleteBeforeCaret(node, offset, 2);
      if (!editor.states().ul) editor.exec('insertUnorderedList');
      return true;
    }
    if (/^\d+\.\s$/.test(beforeBlock)) {
      deleteBeforeCaret(node, offset, beforeBlock.length);
      if (!editor.states().ol) editor.exec('insertOrderedList');
      return true;
    }
    if (/^>\s$/.test(beforeBlock)) {
      deleteBeforeCaret(node, offset, 2);
      editor.setBlockDirect('blockquote');
      return true;
    }
    if (/^```$/.test(beforeBlock)) {
      deleteBeforeCaret(node, offset, 3);
      editor.setBlockDirect('pre');
      return true;
    }
    if (/^---+$/.test(beforeBlock)) {
      deleteBeforeCaret(node, offset, beforeBlock.length);
      insertBlockHtml('<hr><p><br></p>');
      return true;
    }
    return false;
  } finally {
    mdBusy = false;
  }
}

interface SlashItem {
  id: string;
  name: string;
  hint: string;
  icon: string;
  keywords: string;
  run: () => void;
}

function slashItemsAll(): SlashItem[] {
  return [
    { id: 'p', name: '正文', hint: 'text', icon: icons.file, keywords: 'zhengwen p text 正文', run: () => editor.setBlockDirect('p') },
    { id: 'h1', name: '标题 1', hint: 'H1', icon: icons.heading, keywords: 'h1 biaoti 一级标题 大标题', run: () => editor.setBlockDirect('h1') },
    { id: 'h2', name: '标题 2', hint: 'H2', icon: icons.heading, keywords: 'h2 biaoti 二级标题', run: () => editor.setBlockDirect('h2') },
    { id: 'h3', name: '标题 3', hint: 'H3', icon: icons.heading, keywords: 'h3 biaoti 三级标题', run: () => editor.setBlockDirect('h3') },
    { id: 'ul', name: '无序列表', hint: '- ', icon: icons.list, keywords: 'ul list wuxu 列表 项目符号', run: () => { if (!editor.states().ul) editor.exec('insertUnorderedList'); } },
    { id: 'ol', name: '有序列表', hint: '1. ', icon: icons.listOrdered, keywords: 'ol list youxu 编号 列表', run: () => { if (!editor.states().ol) editor.exec('insertOrderedList'); } },
    { id: 'todo', name: '待办清单', hint: '- [ ] ', icon: icons.checkSquare, keywords: 'todo task daiban 待办 任务 勾选 复选框', run: () => insertBlockHtml(todoHtml()) },
    { id: 'table', name: '表格', hint: '3×3', icon: icons.table, keywords: 'table biaoge 表格', run: () => insertBlockHtml(tableHtml(3, 3)) },
    { id: 'quote', name: '引用', hint: '> ', icon: icons.quote, keywords: 'quote yinyong 引用', run: () => editor.setBlockDirect('blockquote') },
    { id: 'code', name: '代码块', hint: '```', icon: icons.code, keywords: 'code daima 代码', run: () => editor.setBlockDirect('pre') },
    { id: 'hr', name: '分割线', hint: '---', icon: icons.minus, keywords: 'hr line fengexian 分割线', run: () => insertBlockHtml('<hr><p><br></p>') },
    { id: 'callout', name: '提示块', hint: '!', icon: icons.messageSquare, keywords: 'callout tishi 提示 注意 警告 高亮 块', run: () => insertBlockHtml(calloutHtml('note')) },
    { id: 'wiki', name: '双链到其他文档', hint: '[[ ]]', icon: icons.link2, keywords: 'wiki shuanglian 双链 链接 笔记', run: () => void wikiLinkDialog() },
    { id: 'image', name: '图片', hint: 'img', icon: icons.image, keywords: 'image tupian 图片', run: () => void insertMedia('image') },
    { id: 'video', name: '视频', hint: 'mp4', icon: icons.video, keywords: 'video shipin 视频', run: () => void insertMedia('video') },
  ];
}

let slashOpen = false;
let slashQuery = '';
let slashItems: SlashItem[] = [];
let slashIndex = 0;
let slashNode: Text | null = null;
let slashOffset = 0;

function closeSlashMenu() {
  if (!slashOpen && el.slashMenu.hidden) return;
  slashOpen = false;
  slashNode = null;
  el.slashMenu.hidden = true;
  el.slashMenu.innerHTML = '';
}

function slashCaretRect(): { left: number; top: number; bottom: number } | null {
  const d = editor.getDoc();
  if (!d) return null;
  const sel = d.getSelection();
  if (!sel || sel.rangeCount === 0) return null;
  const r = sel.getRangeAt(0).cloneRange();
  let rect = r.getBoundingClientRect();
  if ((!rect || (rect.width === 0 && rect.height === 0)) && r.getClientRects().length) {
    rect = r.getClientRects()[0];
  }
  if (!rect) return null;
  const fr = el.frame.getBoundingClientRect();
  return { left: fr.left + rect.left, top: fr.top + rect.top, bottom: fr.top + rect.bottom };
}

function positionSlashMenu() {
  if (!slashOpen) return;
  const rect = slashCaretRect();
  const menu = el.slashMenu;
  const mw = menu.offsetWidth || 236;
  const mh = menu.offsetHeight || 280;
  let left = rect ? rect.left : el.frame.getBoundingClientRect().left + 40;
  let top = rect ? rect.bottom + 6 : el.frame.getBoundingClientRect().top + 60;
  if (top + mh > window.innerHeight - 8) top = Math.max(8, (rect ? rect.top : top) - mh - 8);
  left = Math.max(8, Math.min(window.innerWidth - mw - 8, left));
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;
}

function renderSlashMenu() {
  const menu = el.slashMenu;
  if (!slashOpen) {
    menu.hidden = true;
    return;
  }
  menu.innerHTML = '';
  if (slashItems.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'slash-empty';
    empty.textContent = '没有匹配的命令';
    menu.appendChild(empty);
  } else {
    slashItems.forEach((it, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'slash-item' + (i === slashIndex ? ' sel' : '');
      b.dataset.slash = it.id;
      const ic = document.createElement('span');
      ic.innerHTML = it.icon;
      const nm = document.createElement('span');
      nm.textContent = it.name;
      const hint = document.createElement('small');
      hint.textContent = it.hint;
      b.append(ic, nm, hint);
      b.addEventListener('click', (ev) => {
        ev.stopPropagation();
        executeSlash(it);
      });
      menu.appendChild(b);
    });
  }
  menu.hidden = false;
  positionSlashMenu();
}

function filterSlashItems() {
  const q = slashQuery.trim().toLowerCase();
  const all = slashItemsAll();
  slashItems = q ? all.filter((it) => it.name.toLowerCase().includes(q) || it.keywords.toLowerCase().includes(q)) : all;
  slashIndex = Math.min(slashIndex, Math.max(0, slashItems.length - 1));
}

function updateSlashMenuFromCaret() {
  if (mdBusy || convertingWiki || state.mode !== 'edit' || !state.currentPath) {
    closeSlashMenu();
    return;
  }
  const d = editor.getDoc();
  const sel = d?.getSelection();
  if (!d || !sel || sel.rangeCount === 0) {
    closeSlashMenu();
    return;
  }
  const r = sel.getRangeAt(0);
  if (!r.collapsed || r.startContainer.nodeType !== 3) {
    closeSlashMenu();
    return;
  }
  const node = r.startContainer as Text;
  const offset = r.startOffset;
  const before = (node.nodeValue || '').slice(0, offset);
  const m = /(^|[\s\u00a0])\/([^\s/]{0,24})$/.exec(before);
  if (!m) {
    closeSlashMenu();
    return;
  }
  const parent = node.parentElement;
  if (parent?.closest('.folio-todo-item,table,pre')) {
    closeSlashMenu();
    return;
  }
  slashOpen = true;
  slashNode = node;
  slashOffset = offset;
  slashQuery = m[2];
  filterSlashItems();
  renderSlashMenu();
}

function removeSlashText(): boolean {
  const d = editor.getDoc();
  if (!d || !slashNode || !slashNode.isConnected) return false;
  const text = slashNode.nodeValue || '';
  const before = text.slice(0, slashOffset);
  const idx = before.lastIndexOf('/');
  if (idx < 0) return false;
  const sel = d.getSelection();
  if (!sel) return false;
  const r = d.createRange();
  r.setStart(slashNode, idx);
  r.setEnd(slashNode, Math.min(slashOffset, text.length));
  sel.removeAllRanges();
  sel.addRange(r);
  d.execCommand('delete', false);
  return true;
}

function executeSlash(item: SlashItem) {
  removeSlashText();
  closeSlashMenu();
  item.run();
  markDirty(true);
  scheduleCount();
  scheduleOutlineRefresh();
}

function tryExecuteSlashById(id: string): boolean {
  const it = slashItems.find((x) => x.id === id);
  if (!it) return false;
  executeSlash(it);
  return true;
}

/* ---------------- writing experience: tables / context menu / selection toolbar / paste / history ---------------- */

function closestCell(target: Element | null): HTMLTableCellElement | null {
  const cell = target?.closest?.('td,th');
  return (cell as HTMLTableCellElement | null) ?? null;
}

function closestCellFromSelection(d: Document | null): HTMLTableCellElement | null {
  if (!d) return null;
  const sel = d.getSelection();
  if (!sel || sel.rangeCount === 0) return null;
  const node = sel.getRangeAt(0).startContainer;
  const elx = node.nodeType === 1 ? (node as Element) : node.parentElement;
  return (elx?.closest('td,th') as HTMLTableCellElement | null) ?? null;
}

function makeTableRow(d: Document, cols: number, header: boolean): HTMLTableRowElement {
  const tr = d.createElement('tr');
  for (let i = 0; i < cols; i++) {
    const cell = d.createElement(header ? 'th' : 'td');
    cell.setAttribute(
      'style',
      header
        ? 'border:1px solid #d8cfc0;padding:8px 10px;background:#f7f1e6;text-align:left'
        : 'border:1px solid #d8cfc0;padding:8px 10px'
    );
    cell.innerHTML = header ? '列' : '<br>';
    tr.appendChild(cell);
  }
  return tr;
}

function tableInsertRow(cell: HTMLTableCellElement, below: boolean) {
  const tr = cell.parentElement as HTMLTableRowElement | null;
  const table = cell.closest('table');
  if (!tr || !table) return;
  const d = cell.ownerDocument;
  const cols = tr.cells.length;
  if (tr.parentElement?.tagName === 'THEAD' && below) {
    let tbody = table.tBodies[0];
    if (!tbody) {
      tbody = d.createElement('tbody');
      table.appendChild(tbody);
    }
    tbody.insertBefore(makeTableRow(d, cols, false), tbody.firstChild);
  } else if (tr.parentElement?.tagName === 'THEAD') {
    tr.parentElement.insertBefore(makeTableRow(d, cols, true), tr);
  } else if (below) {
    tr.after(makeTableRow(d, cols, false));
  } else {
    tr.before(makeTableRow(d, cols, false));
  }
  markDirty(true);
}

function tableInsertCol(cell: HTMLTableCellElement, right: boolean) {
  const table = cell.closest('table');
  if (!table) return;
  const d = cell.ownerDocument;
  const colIdx = (cell as HTMLTableCellElement).cellIndex;
  const targetIdx = right ? colIdx + 1 : colIdx;
  for (const row of Array.from(table.rows)) {
    const isHead = row.parentElement?.tagName === 'THEAD' || row.cells[0]?.tagName === 'TH';
    const newCell = d.createElement(isHead ? 'th' : 'td');
    newCell.setAttribute(
      'style',
      isHead
        ? 'border:1px solid #d8cfc0;padding:8px 10px;background:#f7f1e6;text-align:left'
        : 'border:1px solid #d8cfc0;padding:8px 10px'
    );
    newCell.innerHTML = isHead ? '列' : '<br>';
    const refCell = row.cells[targetIdx] || null;
    if (refCell) row.insertBefore(newCell, refCell);
    else row.appendChild(newCell);
  }
  markDirty(true);
}

function tableDeleteRow(cell: HTMLTableCellElement) {
  const tr = cell.parentElement as HTMLTableRowElement | null;
  const table = cell.closest('table');
  if (!tr || !table) return;
  if (table.rows.length <= 1) {
    table.remove();
  } else {
    tr.remove();
  }
  markDirty(true);
}

function tableDeleteCol(cell: HTMLTableCellElement) {
  const table = cell.closest('table');
  if (!table) return;
  const idx = (cell as HTMLTableCellElement).cellIndex;
  for (const row of Array.from(table.rows)) {
    if (row.cells[idx]) row.deleteCell(idx);
  }
  const firstRow = table.rows[0];
  if (!firstRow || firstRow.cells.length === 0) table.remove();
  markDirty(true);
}

function tableDelete(cell: HTMLTableCellElement) {
  const table = cell.closest('table');
  table?.remove();
  markDirty(true);
}

function handleTableTab(cell: HTMLTableCellElement, shift: boolean, e: KeyboardEvent) {
  e.preventDefault();
  const d = cell.ownerDocument;
  const table = cell.closest('table');
  if (!table) return;
  const cells = Array.from(table.querySelectorAll('th,td')) as HTMLTableCellElement[];
  let idx = cells.indexOf(cell);
  if (shift) {
    idx = idx > 0 ? idx - 1 : cells.length - 1;
  } else {
    idx += 1;
    if (idx >= cells.length) {
      const lastRow = table.rows[table.rows.length - 1];
      if (lastRow) {
        const newRow = lastRow.cloneNode(true) as HTMLTableRowElement;
        for (const c of Array.from(newRow.cells)) {
          c.innerHTML = c.tagName === 'TH' ? '表头' : '<br>';
        }
        (lastRow.parentElement as HTMLElement).appendChild(newRow);
        cells.push(...(Array.from(newRow.cells) as HTMLTableCellElement[]));
      }
    }
  }
  const next = cells[idx];
  if (!next) return;
  const range = d.createRange();
  range.selectNodeContents(next);
  range.collapse(!(next.textContent || '').trim());
  const sel = d.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
  editor.captureSelection();
  markDirty(true);
}

function isTabSwitchShortcut(e: KeyboardEvent): boolean {
  if (e.ctrlKey && !e.metaKey && !e.altKey && e.code === 'Tab') return true;
  if (e.metaKey && e.shiftKey && !e.ctrlKey && !e.altKey && (e.code === 'BracketRight' || e.code === 'BracketLeft')) return true;
  return false;
}

function tabSwitchDirection(e: KeyboardEvent): number {
  if (e.shiftKey) return -1;
  return 1;
}

function handleEditorKeyDown(e: KeyboardEvent) {
  if (isTabSwitchShortcut(e)) {
    e.preventDefault();
    e.stopPropagation();
    void switchTabByOffset(tabSwitchDirection(e));
    return;
  }
  if (state.mode !== 'edit') return;
  if (slashOpen) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (slashItems.length) {
        slashIndex = (slashIndex + 1) % slashItems.length;
        renderSlashMenu();
      }
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (slashItems.length) {
        slashIndex = (slashIndex - 1 + slashItems.length) % slashItems.length;
        renderSlashMenu();
      }
      return;
    }
    if (e.key === 'Enter' || e.key === 'Tab') {
      if (slashItems.length) {
        e.preventDefault();
        executeSlash(slashItems[slashIndex]!);
        return;
      }
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      closeSlashMenu();
      return;
    }
  }
  if (e.key === 'Tab' && !e.metaKey && !e.ctrlKey && !e.altKey) {
    const cell = closestCellFromSelection(editor.getDoc());
    if (cell) handleTableTab(cell, e.shiftKey, e);
    return;
  }
  if (e.key === 'Escape') {
    el.selToolbar.hidden = true;
  }
}

async function insertTableDialog() {
  if (state.mode !== 'edit') return;
  editor.captureSelection();
  const res = await openModal({
    title: '插入表格',
    fields: [
      { key: 'rows', label: '行数（含表头）', value: '3' },
      { key: 'cols', label: '列数', value: '3' },
    ],
    buttons: [
      { label: '取消', value: 'cancel' },
      { label: '插入', value: 'ok', primary: true },
    ],
  });
  if (!res || res.value !== 'ok') return;
  const rows = Math.max(1, Math.min(30, parseInt(res.fields.rows || '3', 10) || 3));
  const cols = Math.max(1, Math.min(12, parseInt(res.fields.cols || '3', 10) || 3));
  insertBlockHtml(tableHtml(rows, cols));
}

function convertBlockToCallout() {
  const d = editor.getDoc();
  if (!d) return;
  const sel = d.getSelection();
  const node = sel?.focusNode ?? null;
  const elx = node ? (node.nodeType === 1 ? (node as Element) : node.parentElement) : null;
  const block = elx?.closest?.('p,div,li,h1,h2,h3,h4,h5,h6,blockquote');
  if (!block || block.closest('.folio-callout') || block.closest('.folio-todo-item') || block.closest('table')) {
    insertBlockHtml(calloutHtml('note'));
    return;
  }
  const wrapper = d.createElement('div');
  wrapper.className = 'folio-callout';
  wrapper.setAttribute('style', 'margin:14px 0;padding:12px 16px;border-left:4px solid #c05a2c;background:#fbf1e8;border-radius:0 10px 10px 0');
  const label = d.createElement('strong');
  label.setAttribute('style', 'color:#c05a2c');
  label.textContent = '提示';
  const p = d.createElement('p');
  p.setAttribute('style', 'margin:6px 0 0');
  p.innerHTML = block.innerHTML || '在这里写内容…';
  wrapper.append(label, p);
  block.replaceWith(wrapper);
  placeCaretIn(p);
  markDirty(true);
  scheduleOutlineRefresh();
}

function openEditorContextMenu(x: number, y: number, target: Element | null) {
  if (state.mode !== 'edit' || !state.currentPath) return;
  closeSlashMenu();
  el.selToolbar.hidden = true;
  editor.captureSelection();
  const cell = closestCell(target);
  if (cell) {
    const items: MenuItem[] = [
      { label: '在上方插入行', icon: icons.plus, action: () => tableInsertRow(cell, false) },
      { label: '在下方插入行', icon: icons.plus, action: () => tableInsertRow(cell, true) },
      'sep',
      { label: '在左侧插入列', icon: icons.plus, action: () => tableInsertCol(cell, false) },
      { label: '在右侧插入列', icon: icons.plus, action: () => tableInsertCol(cell, true) },
      'sep',
      { label: '删除当前行', icon: icons.minus, danger: true, action: () => tableDeleteRow(cell) },
      { label: '删除当前列', icon: icons.minus, danger: true, action: () => tableDeleteCol(cell) },
      { label: '删除表格', icon: icons.trash, danger: true, action: () => tableDelete(cell) },
    ];
    showPopupMenu(items, x, y);
    return;
  }
  const items: MenuItem[] = [
    { label: '加粗', icon: icons.bold, action: () => editor.exec('bold') },
    { label: '斜体', icon: icons.italic, action: () => editor.exec('italic') },
    { label: '链接…', icon: icons.link, action: () => void linkDialog() },
    { label: '双链…', icon: icons.link2, action: () => void wikiLinkDialog() },
    'sep',
    { label: '转为正文', icon: icons.file, action: () => editor.setBlockDirect('p') },
    { label: '转为标题 1', icon: icons.heading, action: () => editor.setBlockDirect('h1') },
    { label: '转为标题 2', icon: icons.heading, action: () => editor.setBlockDirect('h2') },
    { label: '转为标题 3', icon: icons.heading, action: () => editor.setBlockDirect('h3') },
    { label: '转为引用', icon: icons.quote, action: () => editor.setBlockDirect('blockquote') },
    { label: '转为代码块', icon: icons.code, action: () => editor.setBlockDirect('pre') },
    { label: '转为提示块', icon: icons.messageSquare, action: () => convertBlockToCallout() },
  ];
  showPopupMenu(items, x, y);
}

function openInsertMenuAt(anchor: HTMLElement) {
  if (state.mode !== 'edit') {
    toast('切到编辑模式才能插入');
    return;
  }
  editor.captureSelection();
  const r = anchor.getBoundingClientRect();
  const items: MenuItem[] = [
    { label: '表格…', icon: icons.table, action: () => void insertTableDialog() },
    { label: '待办清单', icon: icons.checkSquare, action: () => insertBlockHtml(todoHtml()) },
    { label: '分割线', icon: icons.minus, action: () => insertBlockHtml('<hr><p><br></p>') },
    { label: '引用', icon: icons.quote, action: () => editor.setBlockDirect('blockquote') },
    { label: '代码块', icon: icons.code, action: () => editor.setBlockDirect('pre') },
    { label: '提示块 · 提示', icon: icons.messageSquare, action: () => insertBlockHtml(calloutHtml('note')) },
    { label: '提示块 · 注意', icon: icons.messageSquare, action: () => insertBlockHtml(calloutHtml('tip')) },
    { label: '提示块 · 警告', icon: icons.messageSquare, action: () => insertBlockHtml(calloutHtml('warn')) },
    { label: '日期 · 今天', icon: icons.calendar, action: () => { editor.insertHtml(todayLabel()); markDirty(true); scheduleCount(); } },
  ];
  showPopupMenu(items, r.left, r.bottom + 4);
}

/* ---- 划词浮动工具条 ---- */

let selTimer: number | null = null;

function scheduleSelToolbar() {
  if (selTimer) window.clearTimeout(selTimer);
  selTimer = window.setTimeout(() => {
    selTimer = null;
    updateSelToolbar();
  }, 120);
}

function buildSelToolbar() {
  const tb = el.selToolbar;
  tb.innerHTML = '';
  const addBtn = (label: string, icon: string | null, title: string, run: () => void) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'sel-btn';
    b.title = title;
    if (icon) {
      const s = document.createElement('span');
      s.innerHTML = icon;
      b.appendChild(s);
    } else {
      b.textContent = label;
    }
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('click', (e) => {
      e.preventDefault();
      editor.captureSelection();
      run();
      setTimeout(() => updateSelToolbar(), 30);
    });
    tb.appendChild(b);
  };
  addBtn('', icons.bold, '加粗', () => editor.exec('bold'));
  addBtn('', icons.italic, '斜体', () => editor.exec('italic'));
  addBtn('', icons.link, '链接', () => void linkDialog());
  addBtn('', icons.link2, '双链', () => void wikiLinkDialog());
  const sep = document.createElement('span');
  sep.className = 'sel-sep';
  tb.appendChild(sep);
  addBtn('H1', null, '转为标题 1', () => editor.setBlockDirect('h1'));
  addBtn('H2', null, '转为标题 2', () => editor.setBlockDirect('h2'));
  addBtn('H3', null, '转为标题 3', () => editor.setBlockDirect('h3'));
  addBtn('正文', null, '转为正文', () => editor.setBlockDirect('p'));
  tb.hidden = true;
}

function updateSelToolbar() {
  const tb = el.selToolbar;
  if (state.mode !== 'edit' || !state.currentPath || document.activeElement !== el.frame) {
    tb.hidden = true;
    return;
  }
  const d = editor.getDoc();
  const sel = d?.getSelection();
  if (!d || !sel || sel.rangeCount === 0 || sel.isCollapsed) {
    tb.hidden = true;
    return;
  }
  const text = sel.toString().trim();
  if (!text) {
    tb.hidden = true;
    return;
  }
  const range = sel.getRangeAt(0);
  const rect = range.getBoundingClientRect();
  if (!rect || (rect.width === 0 && rect.height === 0)) {
    tb.hidden = true;
    return;
  }
  const fr = el.frame.getBoundingClientRect();
  tb.hidden = false;
  const tw = tb.offsetWidth || 300;
  const th = tb.offsetHeight || 32;
  let left = fr.left + rect.left + rect.width / 2 - tw / 2;
  let top = fr.top + rect.top - th - 8;
  if (top < 72) top = fr.top + rect.bottom + 8;
  left = Math.max(8, Math.min(window.innerWidth - tw - 8, left));
  tb.style.left = `${left}px`;
  tb.style.top = `${top}px`;
}

/* ---- 粘贴 Markdown 自动转 HTML ---- */

function mdInline(s: string): string {
  let out = escapeHtml(s);
  out = out.replace(/`([^`]+)`/g, '<code>$1</code>');
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/__([^_]+)__/g, '<strong>$1</strong>');
  out = out.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  out = out.replace(/~~([^~]+)~~/g, '<s>$1</s>');
  out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<a href="$2">$1</a>');
  return out;
}

function splitTableRow(line: string): string[] {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|')) s = s.slice(0, -1);
  return s.split('|').map((x) => x.trim());
}

function markdownToHtml(md: string): string {
  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  let i = 0;
  const isBlank = (s: string) => !s.trim();
  const listRe = /^(\s{0,6})([-*+]|\d+\.)\s+(.*)$/;
  const tableSepRe = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/;

  const parseList = (start: number): { html: string; next: number } => {
    const first = listRe.exec(lines[start]!);
    const baseIndent = first ? first[1]!.length : 0;
    const ordered = !!first && /\d+\./.test(first[2]!);
    const tag = ordered ? 'ol' : 'ul';
    const items: string[] = [];
    let j = start;
    while (j < lines.length) {
      const line = lines[j]!;
      if (isBlank(line)) {
        const nxt = lines[j + 1];
        if (nxt && listRe.test(nxt)) {
          j++;
          continue;
        }
        break;
      }
      const m = listRe.exec(line);
      if (!m || m[1]!.length !== baseIndent || /\d+\./.test(m[2]!) !== ordered) break;
      items.push(m[3]!);
      j++;
    }
    const body = items.map((it) => `<li>${mdInline(it)}</li>`).join('');
    return { html: `<${tag}>${body}</${tag}>`, next: j };
  };

  while (i < lines.length) {
    const line = lines[i]!;
    if (isBlank(line)) {
      i++;
      continue;
    }
    if (/^\s{0,3}```/.test(line)) {
      const buf: string[] = [];
      i++;
      while (i < lines.length && !/^\s{0,3}```/.test(lines[i]!)) {
        buf.push(lines[i]!);
        i++;
      }
      if (i < lines.length) i++;
      out.push(`<pre><code>${escapeHtml(buf.join('\n'))}</code></pre>`);
      continue;
    }
    if (/^\s{0,3}(?:---+|\*\*\*+|___+)\s*$/.test(line)) {
      out.push('<hr>');
      i++;
      continue;
    }
    const h = /^\s{0,3}(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      const level = h[1]!.length;
      out.push(`<h${level}>${mdInline(h[2]!.replace(/\s+#+\s*$/, ''))}</h${level}>`);
      i++;
      continue;
    }
    if (line.includes('|') && i + 1 < lines.length && tableSepRe.test(lines[i + 1]!)) {
      const headers = splitTableRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i]!.includes('|') && lines[i]!.trim()) {
        rows.push(splitTableRow(lines[i]!));
        i++;
      }
      const border = 'border:1px solid #d8cfc0;padding:8px 10px';
      let html = `<table class="folio-table" style="border-collapse:collapse;width:100%;margin:12px 0"><thead><tr>`;
      for (const hd of headers) html += `<th style="${border};background:#f7f1e6;text-align:left">${mdInline(hd)}</th>`;
      html += '</tr></thead><tbody>';
      for (const row of rows) {
        html += '<tr>';
        for (let c = 0; c < headers.length; c++) html += `<td style="${border}">${mdInline(row[c] ?? '')}</td>`;
        html += '</tr>';
      }
      html += '</tbody></table><p><br></p>';
      out.push(html);
      continue;
    }
    if (/^\s{0,3}>\s?/.test(line)) {
      const buf: string[] = [];
      while (i < lines.length && /^\s{0,3}>\s?/.test(lines[i]!)) {
        buf.push(mdInline(lines[i]!.replace(/^\s{0,3}>\s?/, '')));
        i++;
      }
      out.push(`<blockquote><p>${buf.join('<br>')}</p></blockquote>`);
      continue;
    }
    if (listRe.test(line)) {
      const trimmed = line.replace(/^\s+/, '');
      const todo = /^[-*+]\s+\[([ xX])\]\s+(.*)$/.exec(trimmed);
      if (todo) {
        const checked = todo[1]!.toLowerCase() === 'x';
        out.push(
          `<div class="folio-todo-item${checked ? ' checked' : ''}"><input type="checkbox" contenteditable="false"${checked ? ' checked' : ''}><span>${mdInline(todo[2]!)}</span></div>`
        );
        i++;
        continue;
      }
      const res = parseList(i);
      out.push(res.html);
      i = res.next;
      continue;
    }
    const buf: string[] = [line];
    i++;
    while (
      i < lines.length &&
      !isBlank(lines[i]!) &&
      !/^\s{0,3}(#{1,6}\s|```|>|[-*+]\s|\d+\.\s)/.test(lines[i]!) &&
      !/^\s{0,3}(?:---+|\*\*\*+|___+)\s*$/.test(lines[i]!)
    ) {
      if (lines[i]!.includes('|') && i + 1 < lines.length && tableSepRe.test(lines[i + 1]!)) break;
      buf.push(lines[i]!);
      i++;
    }
    out.push(`<p>${buf.map(mdInline).join('<br>')}</p>`);
  }
  return out.join('');
}

function handleEditorPasteText(text: string): boolean {
  if (state.mode !== 'edit' || !text) return false;
  let score = 0;
  if (/^\s{0,3}#{1,6}\s+\S/m.test(text)) score++;
  if (/^\s{0,3}(?:[-*+]|\d+\.)\s+\S/m.test(text)) score++;
  if (/^\s{0,3}>\s?\S/m.test(text)) score++;
  if (/^\s{0,3}```/m.test(text)) score++;
  if (/^\s{0,3}(?:---+|\*\*\*+)\s*$/m.test(text)) score++;
  if (/^\s*\|.*\|\s*$/m.test(text) && /\|\s*:?-{3,}/.test(text)) score++;
  if (/\[[^\]]+\]\([^)]+\)/.test(text)) score++;
  if (/\*\*[^*\n]+\*\*/.test(text)) score++;
  if (/^\s*[-*]\s+\[[ xX]\]\s+/m.test(text)) score++;
  if (score === 0) return false;
  const html = markdownToHtml(text);
  if (!html) return false;
  editor.insertHtml(html);
  markDirty(true);
  scheduleCount();
  scheduleOutlineRefresh();
  return true;
}

/* ---- 历史版本 ---- */

function formatSnapTime(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

async function openHistory(docPath: string) {
  if (state.currentPath === docPath && state.dirty) {
    const ask = await openModal({
      title: '先保存当前修改？',
      message: '这篇还有未保存的修改。查看历史版本前要不要先保存当前内容？',
      buttons: [
        { label: '取消', value: 'cancel' },
        { label: '直接查看', value: 'skip' },
        { label: '保存并查看', value: 'save', primary: true },
      ],
    });
    if (!ask || ask.value === 'cancel') return;
    if (ask.value === 'save') {
      const ok = await saveCurrent();
      if (!ok) return;
    }
  }
  let snaps: SnapshotInfo[] = [];
  try {
    snaps = await api.listSnapshots(docPath);
  } catch (e) {
    await alertBox('读取历史失败', String(e));
    return;
  }
  if (snaps.length === 0) {
    await alertBox('还没有历史版本', '每次保存前，Folio 会把磁盘上的旧内容留一份快照。改一改、保存一次后再来看看。');
    return;
  }
  const name = basename(docPath);
  let selected: SnapshotInfo = snaps[0]!;
  const res = await openModal({
    title: '历史版本',
    message: `「${name}」共 ${snaps.length} 个历史版本。恢复前会把当前磁盘内容也存一份快照`,
    wide: true,
    render: (box) => {
      const list = document.createElement('div');
      list.className = 'hist-list';
      for (const s of snaps) {
        const item = document.createElement('button');
        item.type = 'button';
        item.className = 'hist-item' + (s.id === selected.id ? ' on' : '');
        const time = document.createElement('span');
        time.className = 'hist-time';
        time.textContent = formatSnapTime(s.saved_at);
        const size = document.createElement('span');
        size.className = 'hist-size';
        size.textContent = formatBytes(s.size);
        item.append(time, size);
        item.addEventListener('click', () => {
          selected = s;
          list.querySelectorAll<HTMLElement>('.hist-item').forEach((x) => x.classList.toggle('on', x === item));
        });
        list.appendChild(item);
      }
      box.appendChild(list);
    },
    buttons: [
      { label: '关闭', value: 'cancel' },
      { label: '恢复这个版本', value: 'restore', primary: true },
    ],
  });
  if (!res || res.value !== 'restore') return;
  const openTab = state.tabs.find((t) => t.path === docPath);
  const dirtyOpen = state.currentPath === docPath ? state.dirty : !!openTab?.dirty;
  if (dirtyOpen) {
    const warn = await openModal({
      title: '还有未保存的修改',
      message: '恢复历史版本会丢弃这篇文档当前未保存的修改，确定继续吗？',
      buttons: [
        { label: '取消', value: 'cancel' },
        { label: '继续恢复', value: 'restore', danger: true, primary: true },
      ],
    });
    if (!warn || warn.value !== 'restore') return;
  }
  let html = '';
  try {
    html = await api.readSnapshot(docPath, selected.id);
    const current = await api.readText(docPath).catch(() => '');
    if (current && current !== html) await api.saveSnapshot(docPath, current).catch(() => undefined);
    await api.writeText(docPath, html);
  } catch (e) {
    await alertBox('恢复失败', String(e));
    return;
  }
  // 同步刷新已经打开的标签页
  if (openTab) {
    openTab.html = null;
    openTab.dirty = false;
  }
  if (state.currentPath === docPath) {
    if (state.mode === 'source') {
      el.source.value = html;
    } else {
      await editor.load(html, dirname(docPath), state.mode);
      if (state.mode === 'edit') editor.focus();
    }
    markDirty(false);
    updateWordCount();
    refreshToolbarState();
    if (state.outlineOpen) renderOutline();
  }
  toast('已恢复历史版本');
}

/* ---------------- wikilinks & backlinks ---------------- */

function splitWiki(inner: string): [string, string] {
  const i = inner.indexOf('#');
  if (i < 0) return [inner.trim(), ''];
  return [inner.slice(0, i).trim(), inner.slice(i + 1).trim()];
}

function findDocByName(name: string): string | null {
  const want = name.trim().toLowerCase();
  if (!want) return null;
  const wantFile = /\.html?$/.test(want) ? want : want + '.html';
  let found: string | null = null;
  const walk = (nodes: TreeNode[]) => {
    for (const n of nodes) {
      if (found) return;
      if (n.is_dir) {
        walk(n.children);
      } else {
        const fn = n.name.toLowerCase();
        const stem = stripExt(n.name).toLowerCase();
        if (fn === wantFile || fn === want || stem === want) found = n.path;
      }
    }
  };
  walk(state.tree);
  return found;
}

function buildWikiAnchorHtml(inner: string): string {
  const [rawName, heading] = splitWiki(inner);
  const target = rawName ? findDocByName(rawName) : null;
  const label = heading ? `${rawName}#${heading}` : rawName;
  if (target && state.currentPath) {
    let rel = relativePath(dirname(state.currentPath), target);
    if (heading) rel += '#' + encodeURIComponent(heading);
    return `<a class="folio-wikilink" href="${escapeHtml(rel)}">${escapeHtml(label)}</a>`;
  }
  return `<a class="folio-wikilink missing" href="#" data-folio-wikilink="${escapeHtml(inner)}">${escapeHtml(label)}</a>`;
}

let wikiTimer: number | null = null;
let convertingWiki = false;

function scheduleWikiConvert() {
  if (wikiTimer) window.clearTimeout(wikiTimer);
  wikiTimer = window.setTimeout(() => {
    wikiTimer = null;
    tryMarkdownShortcuts();
    tryConvertWikilink();
    updateSlashMenuFromCaret();
  }, 50);
}

function tryConvertWikilink() {
  if (convertingWiki || state.mode !== 'edit' || !state.currentPath) return;
  const d = editor.getDoc();
  if (!d) return;
  const sel = d.getSelection();
  if (!sel || sel.rangeCount === 0) return;
  const r = sel.getRangeAt(0);
  if (!r.collapsed || r.startContainer.nodeType !== 3) return;
  const node = r.startContainer as Text;
  const before = (node.nodeValue || '').slice(0, r.startOffset);
  const m = before.match(/\[\[([^\[\]\n]{1,80})\]\]$/);
  if (!m) return;
  const inner = m[1].trim();
  if (!inner) return;
  const startOff = r.startOffset - m[0].length;
  const range = d.createRange();
  range.setStart(node, startOff);
  range.setEnd(node, r.startOffset);
  sel.removeAllRanges();
  sel.addRange(range);
  convertingWiki = true;
  try {
    editor.insertHtml(buildWikiAnchorHtml(inner));
  } finally {
    convertingWiki = false;
  }
  markDirty(true);
  scheduleCount();
}

async function wikiLinkDialog() {
  if (state.mode !== 'edit' || !state.currentPath) return;
  editor.captureSelection();
  const res = await openModal({
    title: '插入双链',
    message: '链接到哪篇文档？可以写 文件名，也可以写 文件名#标题',
    fields: [{ key: 'target', label: '目标', placeholder: '例如：另一篇 或 另一篇#子文件夹里的文档', value: '' }],
    buttons: [
      { label: '取消', value: 'cancel' },
      { label: '插入', value: 'ok', primary: true },
    ],
  });
  if (!res || res.value !== 'ok') return;
  const inner = (res.fields.target || '').trim();
  if (!inner) return;
  const html = buildWikiAnchorHtml(inner);
  editor.insertHtml(html);
  markDirty(true);
  scheduleCount();
  if (html.includes('missing')) toast('还没这篇，点它会新建');
}

function scrollToHeading(text: string) {
  const d = editor.getDoc();
  if (!d) return;
  const clean = text.trim();
  if (!clean) return;
  let target: Element | null = null;
  try {
    target = d.getElementById(clean);
  } catch {
    target = null;
  }
  if (!target) {
    const nodes = Array.from(d.querySelectorAll('h1,h2,h3,h4,h5,h6,p,li,div,section,span,strong,b'));
    const low = clean.toLowerCase();
    for (const n of nodes) {
      if ((n.textContent || '').trim().toLowerCase() === low) {
        target = n;
        break;
      }
    }
    if (!target) {
      for (const n of nodes) {
        const t = (n.textContent || '').trim().toLowerCase();
        if (t.includes(low) && t.length <= low.length * 3 + 20) {
          target = n;
          break;
        }
      }
    }
  }
  if (target) {
    target.scrollIntoView({ block: 'center', behavior: 'smooth' });
  } else {
    toast(`没找到「${clean}」`);
  }
}

async function createDocForWikiName(name: string): Promise<string> {
  let clean = name.replace(/[\\/:*?"<>|]/g, '-').trim() || '未命名';
  if (!/\.html?$/i.test(clean)) clean += '.html';
  const dir = state.currentPath ? dirname(state.currentPath) : state.libraryRoot || (await api.homeDir());
  let path = joinPath(dir, clean);
  let i = 2;
  while (await api.exists(path)) {
    path = joinPath(dir, clean.replace(/\.html?$/i, `-${i}.html`));
    i++;
  }
  await api.writeText(path, newDocTemplate(stripExt(basename(path))));
  if (state.libraryRoot && isInside(path, state.libraryRoot)) await refreshTree();
  return path;
}

async function openInternalTarget(path: string, heading?: string) {
  if (!state.tabs.some((t) => t.path === path)) {
    await openFileByPath(path);
  } else {
    await activateTab(path);
  }
  if (heading) {
    window.setTimeout(() => scrollToHeading(heading), 280);
  }
}

async function handleEditorLink(href: string, anchor: HTMLAnchorElement | null) {
  const wikiName = anchor?.getAttribute('data-folio-wikilink');
  if (wikiName !== null && wikiName !== undefined) {
    const [rawName, wikiHeading] = splitWiki(wikiName);
    const existing = findDocByName(rawName);
    if (existing) {
      await openInternalTarget(existing, wikiHeading);
      return;
    }
    if (!state.currentPath) return;
    try {
      const created = await createDocForWikiName(rawName);
      toast(`已新建 ${basename(created)}`);
      await openInternalTarget(created, wikiHeading);
    } catch (e) {
      await alertBox('新建失败', String(e));
    }
    return;
  }
  if (/^https?:/i.test(href)) {
    void openUrl(href).catch(() => {});
    return;
  }
  if (/^(mailto:|tel:)/i.test(href)) return;
  if (!href || href.startsWith('#')) {
    const h = decodeURIComponent(href.replace(/^#/, ''));
    if (h) scrollToHeading(h);
    return;
  }
  if (/\.(html?|htm)(#|$)/i.test(href)) {
    const parts = href.split('#');
    const pathPart = decodeURIComponent(parts[0] || '');
    const hash = parts[1] ? decodeURIComponent(parts[1]) : '';
    const baseDir = state.currentPath ? dirname(state.currentPath) : state.libraryRoot || '/';
    const abs = normalizePath(joinPath(baseDir, pathPart));
    if (await api.exists(abs)) {
      await openInternalTarget(abs, hash);
    } else {
      toast('找不到这篇文档');
    }
  }
}

/* ---------------- backlinks panel ---------------- */

async function refreshLinks() {
  if (!state.libraryRoot) {
    state.linkIndex = [];
  } else {
    try {
      state.linkIndex = await api.scanLinks(state.libraryRoot);
    } catch (e) {
      console.error('scanLinks failed', e);
      state.linkIndex = [];
    }
  }
  renderBacklinks();
}

function blSection(title: string, count: number): HTMLElement {
  const h = document.createElement('div');
  h.className = 'bl-sec-title';
  const t = document.createElement('span');
  t.textContent = title;
  const c = document.createElement('span');
  c.className = 'bl-count';
  c.textContent = String(count);
  h.append(t, c);
  return h;
}

function renderBacklinks() {
  const body = el.blBody;
  body.innerHTML = '';
  if (!state.currentPath) {
    const p = document.createElement('div');
    p.className = 'bl-empty';
    p.textContent = '打开一篇文档后，这里会显示它链接了谁、被谁引用';
    body.appendChild(p);
    return;
  }
  const forward = state.linkIndex.filter((l) => l.from === state.currentPath);
  const back = state.linkIndex.filter((l) => l.to === state.currentPath);

  body.appendChild(blSection('链接到', forward.length));
  if (forward.length === 0) {
    const p = document.createElement('div');
    p.className = 'bl-empty';
    p.innerHTML = '这篇还没链接别的文档。输入 <code>[[文件名]]</code> 或点工具栏的双链按钮试试';
    body.appendChild(p);
  } else {
    const seen = new Set<string>();
    for (const l of forward) {
      if (seen.has(l.to)) continue;
      seen.add(l.to);
      const b = document.createElement('button');
      b.className = 'bl-item';
      const nameEl = document.createElement('div');
      nameEl.className = 'bl-item-name';
      nameEl.innerHTML = icons.file;
      const span = document.createElement('span');
      span.textContent = basename(l.to);
      nameEl.appendChild(span);
      const sub = document.createElement('div');
      sub.className = 'bl-item-sub';
      sub.textContent = l.label && l.label !== basename(l.to) ? l.label : stripExt(basename(l.to));
      b.append(nameEl, sub);
      b.addEventListener('click', () => void openInternalTarget(l.to));
      body.appendChild(b);
    }
  }

  body.appendChild(blSection('被引用', back.length));
  if (back.length === 0) {
    const p = document.createElement('div');
    p.className = 'bl-empty';
    p.textContent = '还没有别的文档引用这篇';
    body.appendChild(p);
  } else {
    for (const l of back) {
      const b = document.createElement('button');
      b.className = 'bl-item';
      const nameEl = document.createElement('div');
      nameEl.className = 'bl-item-name';
      nameEl.innerHTML = icons.file;
      const span = document.createElement('span');
      span.textContent = basename(l.from);
      nameEl.appendChild(span);
      const snip = document.createElement('div');
      snip.className = 'bl-item-snippet';
      snip.textContent = l.snippet || l.label;
      b.append(nameEl, snip);
      b.addEventListener('click', () => void openInternalTarget(l.from));
      body.appendChild(b);
    }
  }
}

function setBacklinksOpen(open: boolean) {
  state.backlinksOpen = open;
  localStorage.setItem('folio.backlinks', open ? '1' : '0');
  el.backlinks.hidden = !open;
  el.btnBacklinks.classList.toggle('on', open);
  if (open) void refreshLinks();
  else renderBacklinks();
}

/* ---------------- outline panel ---------------- */

interface OutlineItem {
  text: string;
  level: number;
}

let outlineItems: OutlineItem[] = [];
let outlineActive = 0;
let outlineTimer: number | null = null;
let outlineWin: Window | null = null;
let outlineScrollHandler: (() => void) | null = null;

function detachOutlineSpy() {
  if (outlineWin && outlineScrollHandler) {
    try {
      outlineWin.removeEventListener('scroll', outlineScrollHandler);
    } catch {
      /* ignore */
    }
  }
  outlineWin = null;
  outlineScrollHandler = null;
}

function markOutlineActive() {
  el.olBody.querySelectorAll<HTMLElement>('.ol-item').forEach((n, i) => n.classList.toggle('active', i === outlineActive));
}

function collectOutline(): OutlineItem[] {
  const d = editor.getDoc();
  if (!d) return [];
  return Array.from(d.querySelectorAll('h1,h2,h3,h4'))
    .map((n) => ({
      text: (n.textContent || '').replace(/\s+/g, ' ').trim(),
      level: parseInt(n.tagName.slice(1), 10) || 1,
    }))
    .filter((x) => x.text.length > 0);
}

function attachOutlineSpy() {
  if (!state.outlineOpen || state.mode === 'source') return;
  const d = editor.getDoc();
  const win = d?.defaultView;
  if (!d || !win) return;
  outlineWin = win;
  let raf = 0;
  outlineScrollHandler = () => {
    if (raf) return;
    raf = win.requestAnimationFrame(() => {
      raf = 0;
      const hs = Array.from(d.querySelectorAll('h1,h2,h3,h4'));
      if (hs.length !== outlineItems.length) return;
      let idx = 0;
      hs.forEach((h, i) => {
        if (h.getBoundingClientRect().top <= 120) idx = i;
      });
      if (idx !== outlineActive) {
        outlineActive = idx;
        markOutlineActive();
      }
    });
  };
  win.addEventListener('scroll', outlineScrollHandler, { passive: true });
}

function renderOutline() {
  detachOutlineSpy();
  const body = el.olBody;
  body.innerHTML = '';
  if (!state.currentPath) {
    outlineItems = [];
    const p = document.createElement('div');
    p.className = 'bl-empty';
    p.textContent = '打开一篇文档后，这里会显示它的标题大纲';
    body.appendChild(p);
    return;
  }
  if (state.mode === 'source') {
    outlineItems = [];
    const p = document.createElement('div');
    p.className = 'bl-empty';
    p.textContent = '源码模式下不显示大纲，切回「编辑」或「预览」就能看到';
    body.appendChild(p);
    return;
  }
  outlineItems = collectOutline();
  if (outlineItems.length === 0) {
    const p = document.createElement('div');
    p.className = 'bl-empty';
    p.textContent = '这篇还没有标题，用 H1 到 H4 标出小标题就会出现';
    body.appendChild(p);
    return;
  }
  if (outlineActive >= outlineItems.length) outlineActive = 0;
  outlineItems.forEach((item, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'ol-item' + (i === outlineActive ? ' active' : '');
    b.style.paddingLeft = `${8 + (item.level - 1) * 14}px`;
    b.textContent = item.text;
    b.addEventListener('click', () => {
      outlineActive = i;
      markOutlineActive();
      scrollToHeading(item.text);
    });
    body.appendChild(b);
  });
  attachOutlineSpy();
}

function scheduleOutlineRefresh() {
  if (!state.outlineOpen) return;
  if (outlineTimer) window.clearTimeout(outlineTimer);
  outlineTimer = window.setTimeout(() => {
    outlineTimer = null;
    renderOutline();
  }, 500);
}

function applyOutlineSidebar() {
  el.sidebarFiles.hidden = state.outlineOpen;
  el.sidebarOutline.hidden = !state.outlineOpen;
  el.btnOutline.classList.toggle('on', state.outlineOpen);
}

function setOutlineOpen(open: boolean) {
  if (open && !state.currentPath) {
    toast('先打开一篇文档再看大纲');
    return;
  }
  state.outlineOpen = open;
  applyOutlineSidebar();
  if (open) {
    el.app.classList.remove('sidebar-collapsed');
    renderOutline();
  } else {
    detachOutlineSpy();
  }
}

/* ---------------- command palette: quick switch & global search ---------------- */

type PaletteMode = 'switch' | 'search';

interface PalItem {
  path: string;
  name: string;
  dir: string;
  kind: 'name' | 'content';
  snippet: string;
}

let palOpen = false;
let palMode: PaletteMode = 'switch';
let palItems: PalItem[] = [];
let palIndex = 0;
let palQuery = '';
let palSearchTimer: number | null = null;
let palToken = 0;

function flattenFiles(): { path: string; name: string; dir: string }[] {
  const out: { path: string; name: string; dir: string }[] = [];
  const walk = (nodes: TreeNode[]) => {
    for (const n of nodes) {
      if (n.is_dir) walk(n.children);
      else out.push({ path: n.path, name: n.name, dir: dirname(n.path) });
    }
  };
  walk(state.tree);
  return out;
}

function dirLabel(path: string): string {
  const dir = dirname(path);
  if (state.libraryRoot && isInside(dir, state.libraryRoot)) {
    const rel = relativePath(state.libraryRoot, dir);
    return rel && rel !== '.' ? rel : '根目录';
  }
  return dir;
}

function openPalette(mode: PaletteMode) {
  if (palOpen && palMode === mode) return;
  palOpen = true;
  palMode = mode;
  palQuery = '';
  palIndex = 0;
  palItems = [];
  el.paletteRoot.hidden = false;
  el.palIco.innerHTML = mode === 'switch' ? icons.file : icons.search;
  el.palInput.value = '';
  el.palInput.placeholder = mode === 'switch' ? '输入文件名，快速切换文档…' : '搜索文件名和正文…';
  updatePalette();
  window.setTimeout(() => {
    el.palInput.focus();
    el.palInput.select();
  }, 0);
}

function closePalette() {
  if (!palOpen) return;
  palOpen = false;
  if (palSearchTimer) {
    window.clearTimeout(palSearchTimer);
    palSearchTimer = null;
  }
  palToken++;
  el.paletteRoot.hidden = true;
}

function appendHighlighted(parent: HTMLElement, text: string, query: string) {
  const q = query.trim();
  if (!q) {
    parent.textContent = text;
    return;
  }
  const lower = text.toLowerCase();
  const ql = q.toLowerCase();
  if (ql.length !== q.length) {
    parent.textContent = text;
    return;
  }
  let pos = 0;
  while (pos < text.length) {
    const i = lower.indexOf(ql, pos);
    if (i < 0) {
      parent.appendChild(document.createTextNode(text.slice(pos)));
      break;
    }
    if (i > pos) parent.appendChild(document.createTextNode(text.slice(pos, i)));
    const mark = document.createElement('mark');
    mark.textContent = text.slice(i, i + q.length);
    parent.appendChild(mark);
    pos = i + q.length;
  }
}

function updatePalette() {
  const raw = palQuery.trim();
  const q = raw.toLowerCase();
  if (palMode === 'switch') {
    const all = flattenFiles();
    const filtered = q ? all.filter((f) => stripExt(f.name).toLowerCase().includes(q) || f.name.toLowerCase().includes(q)) : all;
    filtered.sort((a, b) => {
      const an = stripExt(a.name).toLowerCase();
      const bn = stripExt(b.name).toLowerCase();
      const as = q && an.startsWith(q) ? 0 : 1;
      const bs = q && bn.startsWith(q) ? 0 : 1;
      if (as !== bs) return as - bs;
      return an.localeCompare(bn);
    });
    palItems = filtered.slice(0, 60).map((f) => ({
      path: f.path,
      name: f.name,
      dir: dirLabel(f.path),
      kind: 'name' as const,
      snippet: '',
    }));
    palIndex = 0;
    renderPalette();
    return;
  }
  if (palSearchTimer) {
    window.clearTimeout(palSearchTimer);
    palSearchTimer = null;
  }
  if (!raw) {
    palItems = [];
    palIndex = 0;
    renderPalette();
    return;
  }
  const token = ++palToken;
  palSearchTimer = window.setTimeout(() => {
    palSearchTimer = null;
    if (!state.libraryRoot) {
      palItems = [];
      palIndex = 0;
      renderPalette();
      return;
    }
    void api
      .searchLibrary(state.libraryRoot, raw)
      .then((hits) => {
        if (token !== palToken || !palOpen) return;
        palItems = hits.map((h) => ({
          path: h.path,
          name: h.name,
          dir: dirLabel(h.path),
          kind: h.kind,
          snippet: h.snippet,
        }));
        palIndex = 0;
        renderPalette();
      })
      .catch(() => {});
  }, 140);
}

function renderPalette() {
  const box = el.palResults;
  box.innerHTML = '';
  const raw = palQuery.trim();
  if (palMode === 'search' && !raw) {
    const p = document.createElement('div');
    p.className = 'pal-empty';
    p.textContent = '输入关键词，搜索整个文件库的文件名和正文';
    box.appendChild(p);
    return;
  }
  if (palItems.length === 0) {
    const p = document.createElement('div');
    p.className = 'pal-empty';
    p.textContent = state.libraryRoot ? '没有找到相关文档' : '先在侧栏选一个文件库文件夹';
    box.appendChild(p);
    return;
  }
  palItems.forEach((item, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'pal-item' + (i === palIndex ? ' sel' : '');
    const nameRow = document.createElement('div');
    nameRow.className = 'pal-item-name';
    nameRow.innerHTML = icons.file;
    const nm = document.createElement('span');
    if (item.kind === 'content') nm.textContent = item.name;
    else appendHighlighted(nm, item.name, raw);
    nameRow.appendChild(nm);
    b.appendChild(nameRow);
    if (item.kind === 'content') {
      const snip = document.createElement('div');
      snip.className = 'pal-item-snippet';
      appendHighlighted(snip, item.snippet, raw);
      b.appendChild(snip);
    }
    const meta = document.createElement('div');
    meta.className = 'pal-item-meta';
    meta.textContent = item.dir;
    b.appendChild(meta);
    b.addEventListener('click', () => void choosePaletteItem(i));
    b.addEventListener('mouseenter', () => {
      if (palIndex === i) return;
      palIndex = i;
      box.querySelectorAll<HTMLElement>('.pal-item').forEach((n, idx) => n.classList.toggle('sel', idx === i));
    });
    box.appendChild(b);
  });
  box.querySelector('.pal-item.sel')?.scrollIntoView({ block: 'nearest' });
}

function updatePalSelection() {
  el.palResults.querySelectorAll<HTMLElement>('.pal-item').forEach((n, idx) => n.classList.toggle('sel', idx === palIndex));
  el.palResults.querySelector('.pal-item.sel')?.scrollIntoView({ block: 'nearest' });
}

async function choosePaletteItem(i: number) {
  const item = palItems[i];
  if (!item) return;
  const q = palQuery.trim();
  const isContent = item.kind === 'content' && !!q;
  closePalette();
  await openInternalTarget(item.path);
  if (isContent) {
    window.setTimeout(() => scrollToText(q), 300);
  }
}

function scrollToText(query: string) {
  const d = editor.getDoc();
  if (!d || !query) return;
  const low = query.toLowerCase();
  const walker = d.createTreeWalker(d.body, NodeFilter.SHOW_TEXT);
  let node: Node | null = walker.nextNode();
  while (node) {
    const parentTag = (node.parentElement?.tagName || '').toUpperCase();
    if (parentTag !== 'SCRIPT' && parentTag !== 'STYLE') {
      const val = node.nodeValue || '';
      const i = val.toLowerCase().indexOf(low);
      if (i >= 0) {
        editor.focus();
        const range = d.createRange();
        range.setStart(node, i);
        range.setEnd(node, Math.min(val.length, i + query.length));
        const sel = d.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(range);
        node.parentElement?.scrollIntoView({ block: 'center', behavior: 'smooth' });
        return;
      }
    }
    node = walker.nextNode();
  }
  toast(`没找到「${query}」`);
}

/* ---------------- toolbar ---------------- */

function refreshToolbarState() {
  if (!editor.getDoc() || state.mode !== 'edit') return;
  const s = editor.states();
  const set = (sel: string, on: boolean) => {
    document.querySelector<HTMLElement>(sel)?.classList.toggle('on', on);
  };
  set('[data-cmd="bold"]', s.bold);
  set('[data-cmd="italic"]', s.italic);
  set('[data-cmd="underline"]', s.underline);
  set('[data-cmd="strikeThrough"]', s.strike);
  set('[data-cmd="insertUnorderedList"]', s.ul);
  set('[data-cmd="insertOrderedList"]', s.ol);
  set('[data-block="h1"]', s.block === 'h1');
  set('[data-block="h2"]', s.block === 'h2');
  set('[data-block="h3"]', s.block === 'h3');
  set('[data-block="blockquote"]', s.block === 'blockquote');
  set('[data-block="pre"]', s.block === 'pre');
}

async function linkDialog() {
  if (state.mode !== 'edit') return;
  const info = editor.selectionInfo();
  editor.captureSelection();
  const fields: ModalField[] = [];
  if (info.collapsed) {
    fields.push({ key: 'text', label: '链接文字', placeholder: '要显示的文字', value: '' });
    fields.push({ key: 'url', label: '链接地址', placeholder: 'https://', value: '' });
  } else {
    fields.push({ key: 'url', label: '链接地址', placeholder: 'https://', value: info.href || '' });
  }
  const buttons: ModalButton[] = [
    { label: '取消', value: 'cancel' },
    { label: '确定', value: 'ok', primary: true },
  ];
  if (info.href) buttons.push({ label: '移除链接', value: 'unlink', danger: true });

  const res = await openModal({ title: info.href ? '编辑链接' : '插入链接', fields, buttons });
  if (!res || res.value === 'cancel') return;
  if (res.value === 'unlink') {
    editor.unlink();
    return;
  }
  let url = (res.fields.url || '').trim();
  if (!url) return;
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(url) && !url.startsWith('#') && !url.startsWith('/') && !url.startsWith('.')) {
    url = 'https://' + url;
  }
  if (info.collapsed) {
    const text = (res.fields.text || '').trim() || url;
    editor.insertHtml(`<a href="${escapeHtml(url)}">${escapeHtml(text)}</a>`);
  } else if (info.href) {
    editor.unlink();
    editor.createLink(url);
  } else {
    editor.createLink(url);
  }
  markDirty(true);
}

async function insertMedia(kind: 'image' | 'video') {
  if (state.mode !== 'edit' || !state.currentPath) return;
  editor.captureSelection();
  const picked = await dialogOpen({
    multiple: true,
    title: kind === 'image' ? '选择图片' : '选择视频',
    filters:
      kind === 'image'
        ? [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'avif'] }]
        : [{ name: '视频', extensions: ['mp4', 'mov', 'm4v', 'webm'] }],
  });
  if (!picked) return;
  const files = Array.isArray(picked) ? picked : [picked];
  const docPath = state.currentPath;
  const embed = (kind === 'image' ? settings.imageMode : settings.videoMode) === 'embed';
  let added = 0;
  for (const f of files) {
    try {
      const alt = escapeHtml(stripExt(basename(f)));
      let src: string;
      if (embed) {
        src = await api.readFileDataUrl(f);
      } else {
        src = escapeHtml(await api.importAsset(docPath, f));
      }
      const tag =
        kind === 'image'
          ? `<img src="${src}" alt="${alt}">`
          : `<video src="${src}" controls></video>`;
      editor.insertHtml(tag);
      added++;
    } catch (e) {
      toast('插入失败：' + String(e));
    }
  }
  if (added) {
    markDirty(true);
    const verb = embed ? '已内嵌' : '已插入';
    toast(kind === 'image' ? `${verb}图片` : `${verb}视频`);
  }
}

/* ---------------- word count ---------------- */

function scheduleCount() {
  if (state.countTimer) window.clearTimeout(state.countTimer);
  state.countTimer = window.setTimeout(updateWordCount, 250);
}

function updateWordCount() {
  let text = '';
  if (state.mode === 'source') {
    text = el.source.value.replace(/<[^>]*>/g, ' ');
  } else {
    text = editor.getDoc()?.body?.innerText || '';
  }
  const n = text.replace(/\s+/g, '').length;
  el.statusCount.textContent = n > 0 ? `${n.toLocaleString()} 字` : '';
}

/* ---------------- events ---------------- */

function bindEvents() {
  bindTooltip();
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (settings.theme === 'system') applyTheme();
  });
  el.btnSidebar.addEventListener('click', () => el.app.classList.toggle('sidebar-collapsed'));
  el.btnSave.addEventListener('click', () => void saveCurrent());
  el.btnSettings.addEventListener('click', () => openSettings());
  el.btnBacklinks.addEventListener('click', () => setBacklinksOpen(!state.backlinksOpen));
  el.btnBlClose.addEventListener('click', () => setBacklinksOpen(false));
  el.btnBlRefresh.addEventListener('click', () => void refreshLinks());
  el.btnSearchSb.addEventListener('click', () => openPalette('search'));
  el.btnOutline.addEventListener('click', () => setOutlineOpen(!state.outlineOpen));
  el.btnOlClose.addEventListener('click', () => setOutlineOpen(false));
  el.btnOlRefresh.addEventListener('click', () => renderOutline());

  // 快速切换 / 全局搜索 面板
  el.palOverlay.addEventListener('mousedown', (e) => {
    if (e.target === el.palOverlay) closePalette();
  });
  el.palInput.addEventListener('input', () => {
    palQuery = el.palInput.value;
    palIndex = 0;
    updatePalette();
  });
  el.palInput.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closePalette();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (palItems.length) {
        palIndex = (palIndex + 1) % palItems.length;
        updatePalSelection();
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (palItems.length) {
        palIndex = (palIndex - 1 + palItems.length) % palItems.length;
        updatePalSelection();
      }
    } else if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      void choosePaletteItem(palIndex);
    }
  });

  $('#btn-open-folder').addEventListener('click', () => void chooseLibrary());
  const folderBtn = $('#btn-open-folder');
  folderBtn.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (!state.libraryRoot) {
      openCtxMenu(e.clientX, e.clientY, null);
      return;
    }
    openCtxMenu(e.clientX, e.clientY, {
      path: state.libraryRoot,
      name: basename(state.libraryRoot),
      isDir: true,
    });
  });
  $('#w-open-folder').addEventListener('click', () => void chooseLibrary());
  $('#btn-open-file-sb').addEventListener('click', () => void openFileDialog());
  $('#w-open-file').addEventListener('click', () => void openFileDialog());
  $('#w-new-file').addEventListener('click', () => void newDocument());
  $('#btn-new-file').addEventListener('click', () => {
    if (!state.libraryRoot) {
      toast('先选择文件库文件夹');
      return;
    }
    void newFileInDir(state.libraryRoot);
  });
  $('#btn-new-folder').addEventListener('click', () => {
    if (!state.libraryRoot) {
      toast('先选择文件库文件夹');
      return;
    }
    void newFolderInDir(state.libraryRoot);
  });
  $('#btn-refresh').addEventListener('click', () => void refreshTree());

  // 文件树右键菜单
  el.tree.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    const row = (e.target as Element | null)?.closest?.('.tree-row') as HTMLElement | null;
    if (!row || !row.dataset.path) {
      openCtxMenu(e.clientX, e.clientY, null);
      return;
    }
    openCtxMenu(e.clientX, e.clientY, {
      path: row.dataset.path,
      name: row.dataset.name || basename(row.dataset.path),
      isDir: row.dataset.dir === '1',
    });
  });
  el.ctxMenu.addEventListener('contextmenu', (e) => e.preventDefault());
  el.slashMenu.addEventListener('mousedown', (e) => e.preventDefault());
  el.selToolbar.addEventListener('mousedown', (e) => e.preventDefault());
  buildSelToolbar();
  document.addEventListener(
    'mousedown',
    (e) => {
      const t = e.target as Element | null;
      if (!el.ctxMenu.hidden && !t?.closest?.('#ctx-menu')) hideCtxMenu();
      if (slashOpen && !t?.closest?.('#slash-menu')) closeSlashMenu();
      if (!el.selToolbar.hidden && !t?.closest?.('#sel-toolbar') && e.target !== el.frame) {
        el.selToolbar.hidden = true;
      }
    },
    true
  );
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'Escape') return;
      if (!el.ctxMenu.hidden) hideCtxMenu();
      closeSlashMenu();
      el.selToolbar.hidden = true;
    },
    true
  );
  window.addEventListener('blur', () => {
    hideCtxMenu();
    closeSlashMenu();
    el.selToolbar.hidden = true;
  });
  window.addEventListener('scroll', () => {
    closeSlashMenu();
    el.selToolbar.hidden = true;
  });

  el.modeSwitch.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('.seg');
    if (b?.dataset.mode) void setMode(b.dataset.mode as Mode);
  });

  // 让工具栏按钮不抢走 iframe 里的选区
  el.formatTools.addEventListener('mousedown', (e) => e.preventDefault());
  el.formatTools.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>('button');
    if (!btn || state.mode !== 'edit') return;
    const cmd = btn.dataset.cmd;
    const block = btn.dataset.block;
    if (cmd) {
      editor.exec(cmd);
      refreshToolbarState();
    } else if (block) {
      editor.execBlock(block);
      refreshToolbarState();
    } else if (btn.dataset.action === 'link') {
      void linkDialog();
    } else if (btn.dataset.action === 'wikilink') {
      void wikiLinkDialog();
    } else if (btn.dataset.action === 'image') {
      void insertMedia('image');
    } else if (btn.dataset.action === 'video') {
      void insertMedia('video');
    } else if (btn.dataset.action === 'insert-menu') {
      openInsertMenuAt(btn);
    }
  });

  el.source.addEventListener('input', () => {
    markDirty(true);
    scheduleCount();
    scheduleOutlineRefresh();
  });

  window.addEventListener('keydown', (e) => {
    if (isTabSwitchShortcut(e)) {
      e.preventDefault();
      void switchTabByOffset(tabSwitchDirection(e));
      return;
    }
    if (!(e.metaKey || e.ctrlKey)) return;
    const k = e.key.toLowerCase();
    if (k === 's') {
      e.preventDefault();
      if (state.currentPath) void saveCurrent();
    } else if (k === 'p' && !e.shiftKey) {
      e.preventDefault();
      openPalette('switch');
    } else if (k === 'f' && e.shiftKey) {
      e.preventDefault();
      openPalette('search');
    } else if (k === 'o' && !e.shiftKey) {
      e.preventDefault();
      void openFileDialog();
    } else if (k === 'o' && e.shiftKey) {
      e.preventDefault();
      setOutlineOpen(!state.outlineOpen);
    } else if (k === 'b' && e.shiftKey) {
      e.preventDefault();
      setBacklinksOpen(!state.backlinksOpen);
    } else if (k === 'n') {
      e.preventDefault();
      void newDocument();
    } else if (k === 'w' && !e.shiftKey) {
      e.preventDefault();
      if (state.currentPath) void closeTab(state.currentPath);
    } else if (k === ',') {
      e.preventDefault();
      openSettings();
    }
  });

  const win = getCurrentWindow();
  void win.onCloseRequested(async (event) => {
    if (state.tabs.every((t) => !t.dirty)) return;
    event.preventDefault();
    if (await confirmCloseWindow()) {
      await win.destroy();
    }
  });

  // 从访达把文件拖进窗口打开
  void getCurrentWebview().onDragDropEvent((event) => {
    const p = event.payload;
    if (p.type === 'enter') {
      el.dropOverlay.classList.add('show');
    } else if (p.type === 'drop') {
      el.dropOverlay.classList.remove('show');
      void handleDroppedPaths(p.paths);
    } else if (p.type === 'leave') {
      el.dropOverlay.classList.remove('show');
    }
  });

  // 从 Finder / 访达「打开方式」等系统事件传进来的文件
  void listen<string>('folio-open-file', (ev) => {
    const p = ev.payload;
    if (typeof p === 'string' && /\.html?$/i.test(p)) void openFileByPath(p);
  });

  // 原生菜单（⌘S / ⌘O / ⌘N / ⌘B…）通过事件下发
  void listen<string>('folio-menu', (ev) => {
    const id = ev.payload;
    if (id === 'save') {
      void saveCurrent();
    } else if (id === 'open') {
      void openFileDialog();
    } else if (id === 'new') {
      void newDocument();
    } else if (id === 'bold' && state.mode === 'edit') {
      editor.exec('bold');
      refreshToolbarState();
    } else if (id === 'italic' && state.mode === 'edit') {
      editor.exec('italic');
      refreshToolbarState();
    } else if (id === 'underline' && state.mode === 'edit') {
      editor.exec('underline');
      refreshToolbarState();
    } else if (id === 'mode-edit') {
      void setMode('edit');
    } else if (id === 'mode-preview') {
      void setMode('preview');
    } else if (id === 'mode-source') {
      void setMode('source');
    } else if (id === 'close-tab') {
      if (state.currentPath) void closeTab(state.currentPath);
    } else if (id === 'close-window') {
      void win.close();
    } else if (id === 'quick-switch') {
      openPalette('switch');
    } else if (id === 'global-search') {
      openPalette('search');
    } else if (id === 'toggle-outline') {
      setOutlineOpen(!state.outlineOpen);
    } else if (id === 'toggle-backlinks') {
      setBacklinksOpen(!state.backlinksOpen);
    } else if (id === 'settings') {
      openSettings();
    }
  });
}

/* ---------------- self test ---------------- */

async function runSelfTest() {
  selfTestActive = true;
  if (autoSaveTimer) {
    window.clearTimeout(autoSaveTimer);
    autoSaveTimer = null;
  }
  const savedRecent = state.recent.slice();
  const results: { name: string; ok: boolean; info?: string }[] = [];
  const check = (name: string, ok: boolean, info = '') => results.push({ name, ok: !!ok, info });

  try {
    const root = await api.selfTestSetup();
    const docPath = joinPath(root, 'sample.html');

    const tree = await api.listTree(root);
    check('list_tree', tree.length === 1 && tree[0].name === 'sample.html', JSON.stringify(tree.map((t) => t.name)));

    const text = await api.readText(docPath);
    check('read_text', text.includes('标题'));

    state.libraryRoot = root;
    state.currentPath = docPath;
    state.currentName = 'sample.html';
    await refreshTree();

    await editor.load(text, root, 'edit');
    const d = editor.getDoc();
    check('load_doc', !!d && d.designMode === 'on');
    check('body_text', !!d && d.body.innerText.includes('你好'));

    const img = (d?.querySelector('img') ?? null) as HTMLImageElement | null;
    if (img && !img.complete) {
      await new Promise<void>((resolve) => {
        let done = false;
        const fin = () => {
          if (!done) {
            done = true;
            resolve();
          }
        };
        img.addEventListener('load', fin);
        img.addEventListener('error', fin);
        setTimeout(fin, 3000);
      });
    }
    check('asset_img_loaded', !!img && img.naturalWidth > 0, `src=${img?.src} naturalWidth=${img?.naturalWidth}`);

    // 加粗
    const p = (d?.querySelector('#p') ?? null) as HTMLElement | null;
    let boldOk = false;
    if (d && p && p.firstChild) {
      editor.focus();
      const range = d.createRange();
      range.setStart(p.firstChild, 0);
      range.setEnd(p.firstChild, 2);
      const sel = d.getSelection()!;
      sel.removeAllRanges();
      sel.addRange(range);
      try {
        d.execCommand('styleWithCSS', false, 'false');
      } catch {
        /* ignore */
      }
      d.execCommand('bold', false);
      boldOk = !!p.querySelector('b, strong');
    }
    check('exec_bold', boldOk, `html=${p?.innerHTML}`);

    // 标题
    let headingOk = false;
    if (d && p) {
      const r2 = d.createRange();
      r2.selectNodeContents(p);
      r2.collapse(true);
      const s2 = d.getSelection()!;
      s2.removeAllRanges();
      s2.addRange(r2);
      editor.execBlock('h2');
      headingOk = !!d.querySelector('h2');
    }
    check('format_block', headingOk, (d?.body.innerHTML || '').slice(0, 300));

    // 序列化
    const out = editor.serialize();
    check('serialize_doctype', out.startsWith('<!DOCTYPE html>'), out.slice(0, 40));
    check('serialize_no_injected', !out.includes('data-folio-injected') && !out.includes('<base'));
    check('serialize_keeps_edit', /<h2/.test(out) && (out.includes('<b>') || out.includes('<strong>')));

    const outPath = joinPath(root, 'saved.html');
    await api.writeText(outPath, out);
    const back = await api.readText(outPath);
    check('write_read_roundtrip', back === out);

    // 导入带中文和空格的资源
    const rel = await api.importAsset(docPath, '/tmp/folio-selftest-src/中文 图片.png');
    check('import_asset', rel === 'assets/中文 图片.png' && (await api.exists(joinPath(root, rel))), rel);

    editor.insertHtml(`<img id="uimg" src="${rel}">`);
    await new Promise((r) => setTimeout(r, 300));
    const uimg = (d?.querySelector('#uimg') ?? null) as HTMLImageElement | null;
    if (uimg && !uimg.complete) {
      await new Promise<void>((resolve) => {
        let done = false;
        const fin = () => {
          if (!done) {
            done = true;
            resolve();
          }
        };
        uimg.addEventListener('load', fin);
        uimg.addEventListener('error', fin);
        setTimeout(fin, 3000);
      });
    }
    check('unicode_img_loaded', !!uimg && uimg.naturalWidth > 0, `naturalWidth=${uimg?.naturalWidth} src=${uimg?.src}`);

    // 内嵌 data URL：读取 + 在编辑器里能正常显示
    const dataUrl = await api.readFileDataUrl(joinPath(root, 'assets/pic.png'));
    check('read_data_url', dataUrl.startsWith('data:image/png;base64,'), dataUrl.slice(0, 32));
    editor.insertHtml(`<img id="eimg" src="${dataUrl}">`);
    await new Promise((r) => setTimeout(r, 400));
    const eimg = (d?.querySelector('#eimg') ?? null) as HTMLImageElement | null;
    check('embedded_img_loaded', !!eimg && eimg.naturalWidth > 0, `naturalWidth=${eimg?.naturalWidth}`);

    // 预览模式
    editor.setEditable(false);
    check('preview_readonly', d?.designMode === 'off');
    editor.setEditable(true);
    check('edit_again', d?.designMode === 'on');

    // 多标签：再开一个文件 → 两个标签 → 切回第一个 → 关掉第二个
    const secondPath = joinPath(root, 'second.html');
    await api.writeText(secondPath, '<!doctype html><html><body><p>示例文档</p></body></html>');
    await openFileByPath(secondPath);
    await openFileByPath(docPath);
    await openFileByPath(secondPath);
    await activateTab(docPath);
    check('tabs_two_and_switch', state.tabs.length === 2 && state.currentPath === docPath && state.currentName === 'sample.html', JSON.stringify(state.tabs.map((t) => t.name)));
    await switchTabByOffset(1);
    const swNext = state.currentPath === secondPath;
    await switchTabByOffset(-1);
    const swPrev = state.currentPath === docPath;
    check('tab_switch_offset', swNext && swPrev, `next=${swNext} prev=${swPrev} current=${state.currentPath}`);
    await activateTab(secondPath);
    await closeTab(secondPath);
    check('tab_close', state.tabs.length === 1 && state.currentPath === docPath, JSON.stringify(state.tabs.map((t) => t.name)));
    // 未保存缓存：改脏后切走再切回，内容仍在
    editor.insertHtml('<p id="dirty-p">临时修改</p>');
    markDirty(true);
    await openFileByPath(secondPath);
    await activateTab(docPath);
    const kept = !!editor.getDoc()?.querySelector('#dirty-p');
    check('tab_dirty_stash', state.dirty && kept, `dirty=${state.dirty} kept=${kept}`);

    // 拖拽打开：只接 HTML，非 HTML 忽略
    const thirdPath = joinPath(root, 'third.html');
    await api.writeText(thirdPath, '<!doctype html><html><body><p>拖拽</p></body></html>');
    await handleDroppedPaths([thirdPath, '/tmp/not-html.txt']);
    check('drop_open_html', state.tabs.length === 3 && state.currentPath === thirdPath, JSON.stringify(state.tabs.map((t) => t.name)));

    // 主题切换：夜间 / 白天
    const themeBefore = settings.theme;
    settings.theme = 'dark';
    applyTheme();
    const darkBg = getComputedStyle(document.body).backgroundColor;
    check('theme_dark', document.documentElement.dataset.theme === 'dark' && darkBg === 'rgb(29, 26, 22)', `${document.documentElement.dataset.theme} ${darkBg}`);
    settings.theme = 'light';
    applyTheme();
    const lightBg = getComputedStyle(document.body).backgroundColor;
    check('theme_light', document.documentElement.dataset.theme === 'light' && lightBg === 'rgb(244, 241, 234)', `${document.documentElement.dataset.theme} ${lightBg}`);
    settings.theme = themeBefore;
    applyTheme();

    // 悬停提示：按钮 title 转成自定义 tooltip
    const boldBtn = document.querySelector<HTMLElement>('[data-cmd="bold"]');
    boldBtn?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 320));
    check('hover_tooltip', !!boldBtn && el.tooltip.classList.contains('show') && (el.tooltip.textContent || '').includes('加粗'), el.tooltip.textContent || '');
    hideTip();

    // 双链：构建锚点 + 扫描全库链接
    await refreshTree();
    const wOk = buildWikiAnchorHtml('second');
    const wMiss = buildWikiAnchorHtml('没有这篇');
    check(
      'wikilink_build',
      wOk.includes('href="second.html"') && !wOk.includes('missing') && wMiss.includes('missing') && wMiss.includes('data-folio-wikilink="没有这篇"'),
      `${wOk} | ${wMiss}`
    );
    const linkDoc = joinPath(root, 'links.html');
    await api.writeText(linkDoc, '<!doctype html><html><body><p>看 <a class="folio-wikilink" href="sample.html">样例</a> 和 [[second]]</p></body></html>');
    const links = await api.scanLinks(root);
    const hitAnchor = links.some((l) => l.from === linkDoc && l.to === docPath);
    const hitRaw = links.some((l) => l.from === linkDoc && l.to === secondPath);
    check('scan_links', hitAnchor && hitRaw, JSON.stringify(links.map((l) => [basename(l.from), basename(l.to)])));

    // 大纲 & 全局搜索 & 快速切换
    const outlineDoc = joinPath(root, 'outline.html');
    await api.writeText(
      outlineDoc,
      '<!doctype html><html><body><h1>大标题</h1><h2>小节一</h2><p>正文</p><h3>小节二</h3></body></html>'
    );
    await refreshTree();
    await openFileByPath(outlineDoc);
    renderOutline();
    const olCount = el.olBody.querySelectorAll('.ol-item').length;
    check(
      'outline_collect',
      olCount === 3 && outlineItems[1]?.text === '小节一' && outlineItems[1]?.level === 2,
      `${olCount} ${JSON.stringify(outlineItems)}`
    );

    const searchHits = await api.searchLibrary(root, '标题');
    const hitContent = searchHits.some((h) => h.path === docPath && h.kind === 'content' && h.snippet.includes('标题'));
    check('search_library', hitContent, JSON.stringify(searchHits.slice(0, 4)));

    openPalette('switch');
    palQuery = 'outline';
    updatePalette();
    check('palette_quick_switch', palItems.some((p) => p.name === 'outline.html'), JSON.stringify(palItems.map((p) => p.name)));
    closePalette();

    // 新建空文件夹可出现在树里，删除后同步消失
    const newDir = joinPath(root, '新文件夹');
    await api.createFolder(newDir);
    let treeN = await api.listTree(root);
    check(
      'create_empty_folder',
      treeN.some((n) => n.is_dir && n.name === '新文件夹' && n.children.length === 0),
      JSON.stringify(treeN.map((n) => [n.name, n.children.length]))
    );
    await api.deletePath(newDir);
    treeN = await api.listTree(root);
    check('delete_path', !treeN.some((n) => n.name === '新文件夹'), JSON.stringify(treeN.map((n) => n.name)));

    // 写作体验增强：Markdown 粘贴转换 / 表格 / 待办 / 提示块 / Slash / 快照
    const mdHtml = markdownToHtml(
      '# 标题一\n\n- 项目 A\n- 项目 B\n\n1. 第一\n2. 第二\n\n| 名称 | 数量 |\n| --- | --- |\n| 苹果 | 3 |\n| 梨 | 5 |\n\n> 引用一句\n\n- [ ] 待办\n- [x] 已完成\n\n**加粗** 和 [链接](https://example.com) `代码`'
    );
    check(
      'md_to_html',
      mdHtml.includes('<h1>标题一</h1>') &&
        mdHtml.includes('<ul><li>项目 A</li>') &&
        mdHtml.includes('<ol><li>第一</li>') &&
        mdHtml.includes('<table class="folio-table"') &&
        mdHtml.includes('<blockquote>') &&
        mdHtml.includes('type="checkbox"') &&
        mdHtml.includes('checked') &&
        mdHtml.includes('<strong>加粗</strong>') &&
        mdHtml.includes('href="https://example.com"') &&
        mdHtml.includes('<code>代码</code>'),
      mdHtml.slice(0, 260)
    );
    const tbl = tableHtml(3, 4);
    check('table_html', (tbl.match(/<th /g) || []).length === 4 && (tbl.match(/<td /g) || []).length === 8, tbl.slice(0, 110));
    check('todo_callout_html', todoHtml('测试待办').includes('checkbox') && calloutHtml('warn').includes('警告'), '');
    const dailyTpl = BUILTIN_TEMPLATES.find((t) => t.id === 'daily')!;
    const dailyOut = fillTemplateHtml(dailyTpl, '我的日报');
    check('template_title_replace', dailyOut.includes('<title>我的日报</title>') && !dailyOut.includes('<title>每日笔记</title>'), '');
    // 引用 / 代码块：即使文档本身没写样式，也要用内联样式显出效果
    const bd = editor.getDoc();
    editor.insertHtml('<p id="blk-p">引用测试文字</p>');
    const blkP = bd ? (bd.querySelector('#blk-p') as HTMLElement | null) : null;
    if (bd && blkP) {
      const br = bd.createRange();
      br.selectNodeContents(blkP);
      br.collapse(true);
      const bs = bd.getSelection()!;
      bs.removeAllRanges();
      bs.addRange(br);
      editor.captureSelection();
      editor.setBlockDirect('blockquote');
      const bq = bd.querySelector('blockquote');
      check('block_quote_style', !!bq && (bq.getAttribute('style') || '').includes('border-left:4px solid #c05a2c'), bq?.getAttribute('style') || '');
      editor.setBlockDirect('pre');
      const pe = bd.querySelector('pre');
      check('block_pre_style', !!pe && (pe.getAttribute('style') || '').includes('font-family:ui-monospace'), pe?.getAttribute('style') || '');
    } else {
      check('block_quote_style', false, 'no #blk-p');
      check('block_pre_style', false, 'no #blk-p');
    }

    await openFileByPath(docPath);
    const sd = editor.getDoc()!;
    editor.insertHtml('<p id="slash-p"><br></p>');
    const sp = sd.querySelector('#slash-p') as HTMLElement | null;
    if (sp) {
      sp.textContent = '/todo';
      const tn = sp.firstChild as Text;
      const sr = sd.createRange();
      sr.setStart(tn, 5);
      sr.collapse(true);
      const ss = sd.getSelection()!;
      ss.removeAllRanges();
      ss.addRange(sr);
      editor.captureSelection();
      updateSlashMenuFromCaret();
      const slashOpened = slashOpen && slashItems.some((x) => x.id === 'todo');
      check('slash_open_filter', slashOpened, `open=${slashOpen} items=${slashItems.map((x) => x.id).join(',')}`);
      const ran = tryExecuteSlashById('todo');
      await new Promise((r) => setTimeout(r, 30));
      check('slash_exec_todo', ran && !slashOpen && !!sd.querySelector('.folio-todo-item'), `ran=${ran} html=${(sd.body.innerHTML || '').slice(-160)}`);
      const cb = sd.querySelector('.folio-todo-item input[type="checkbox"]') as HTMLInputElement | null;
      if (cb) {
        cb.click();
        await new Promise((r) => setTimeout(r, 30));
        check('todo_toggle', cb.checked && cb.hasAttribute('checked') && !!cb.closest('.folio-todo-item')?.classList.contains('checked'), `checked=${cb.checked}`);
      } else {
        check('todo_toggle', false, 'no checkbox');
      }
    } else {
      check('slash_open_filter', false, 'no #slash-p');
      check('slash_exec_todo', false, 'no #slash-p');
      check('todo_toggle', false, 'no #slash-p');
    }

    // 表格 Tab 跳格到末尾自动加一行
    editor.insertHtml(tableHtml(2, 2));
    const tblEl = sd.querySelector('table.folio-table');
    const allCells = tblEl ? Array.from(tblEl.querySelectorAll('th,td')) : [];
    const lastCell = allCells[allCells.length - 1] as HTMLTableCellElement | undefined;
    if (lastCell) {
      handleTableTab(lastCell, false, { preventDefault() {} } as unknown as KeyboardEvent);
      const afterCells = tblEl ? tblEl.querySelectorAll('th,td').length : 0;
      check('table_tab_adds_row', afterCells === 6, `cells=${afterCells}`);
    } else {
      check('table_tab_adds_row', false, 'no table');
    }

    // 快照：写入旧内容 → 列出 → 读取
    const snapDoc = joinPath(root, 'snap-test.html');
    await api.writeText(snapDoc, '<!doctype html><html><body><p>v1</p></body></html>');
    await api.saveSnapshot(snapDoc, '<!doctype html><html><body><p>v1</p></body></html>');
    const snaps = await api.listSnapshots(snapDoc);
    let snapRead = '';
    if (snaps.length) snapRead = await api.readSnapshot(snapDoc, snaps[0]!.id);
    check('snapshot_roundtrip', snaps.length >= 1 && snapRead.includes('<p>v1</p>'), `count=${snaps.length} read=${snapRead.slice(0, 50)}`);

    // 重命名 + 自动重写链接
    const renameDir = joinPath(root, 'rename-test');
    await api.createFolder(renameDir);
    const oldDoc = joinPath(renameDir, '旧文档.html');
    const newDoc = joinPath(renameDir, '新文档.html');
    const linkSrc = joinPath(renameDir, 'src.html');
    await api.writeText(oldDoc, '<!doctype html><html><body><p>旧</p></body></html>');
    const srcOrig =
      '<a class="folio-wikilink" href="旧文档.html#节">旧文档</a> <a data-folio-wikilink="旧文档" href="#" class="folio-wikilink missing">旧文档</a> [[旧文档#标题]]';
    await api.writeText(linkSrc, '<!doctype html><html><body>' + srcOrig + '</body></html>');
    await api.renamePath(oldDoc, newDoc);
    const oldExists = await api.exists(oldDoc);
    const newExists = await api.exists(newDoc);
    const rewritten = rewriteLinksInHtml(srcOrig, linkSrc, oldDoc, newDoc, false);
    const okRewrite =
      !oldExists &&
      newExists &&
      rewritten.includes('href="新文档.html#节"') &&
      rewritten.includes('>新文档</a>') &&
      rewritten.includes('data-folio-wikilink="新文档"') &&
      rewritten.includes('[[新文档#标题]]') &&
      !rewritten.includes('旧文档');
    check('rename_rewrite_links', okRewrite, rewritten);
    const folderRewritten = rewriteLinksInHtml(
      '<a href="folderOld/inner.html">x</a>',
      joinPath(root, 'other.html'),
      joinPath(root, 'folderOld'),
      joinPath(root, 'folderNew'),
      true
    );
    check('rename_folder_links', folderRewritten.includes('href="folderNew/inner.html"'), folderRewritten);
    await api.deletePath(renameDir);
  } catch (e) {
    check('exception', false, String(e));
  }

  // 自测不改动用户的“最近打开”
  state.recent = savedRecent;
  localStorage.setItem('folio.recent', JSON.stringify(state.recent));
  await api.selfTestReport(JSON.stringify(results, null, 2));
  await api.selfTestDone();
}

/* ---------------- init ---------------- */

async function init() {
  applyTheme();
  document.querySelectorAll<HTMLElement>('[data-icon]').forEach((n) => {
    const key = n.dataset.icon as keyof typeof icons;
    if (icons[key]) n.innerHTML = icons[key];
  });

  bindEvents();
  renderSidebar();
  showWelcome();
  markDirty(false);
  updateTitlebar();

  // 文件夹被移动/删除后清理失效记录，避免指向不存在的路径
  try {
    if (state.libraryRoot && !(await api.exists(state.libraryRoot))) {
      state.libraryRoot = null;
      localStorage.removeItem('folio.library');
      syncCliLibrary('');
      renderSidebar();
    }
    if (state.libraryRoot) syncCliLibrary(state.libraryRoot);
    if (state.recent.length) {
      const alive: string[] = [];
      for (const p of state.recent) {
        if (p.startsWith('/tmp/folio-selftest')) continue;
        if (await api.exists(p)) alive.push(p);
      }
      if (alive.length !== state.recent.length) {
        state.recent = alive;
        localStorage.setItem('folio.recent', JSON.stringify(state.recent));
        renderRecent();
      }
    }
  } catch {
    /* ignore */
  }

  if (state.libraryRoot) {
    await refreshTree();
  }

  // 恢复双链面板开关状态
  el.backlinks.hidden = !state.backlinksOpen;
  el.btnBacklinks.classList.toggle('on', state.backlinksOpen);
  if (state.backlinksOpen) void refreshLinks();
  else renderBacklinks();

  // 大纲开关：启动时默认显示文件目录
  applyOutlineSidebar();

  // 冷启动时系统打开事件可能早于前端就绪，这里补捞一次
  try {
    for (const f of await api.takeOpenedFiles()) {
      if (/\.html?$/i.test(f)) await openFileByPath(f);
    }
  } catch {
    /* ignore */
  }

  try {
    if (await api.isSelfTest()) {
      await runSelfTest();
    }
  } catch {
    /* ignore */
  }
}

void init();