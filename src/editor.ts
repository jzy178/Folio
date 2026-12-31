export type Mode = 'edit' | 'preview' | 'source';

export interface EditorHooks {
  onInput(): void;
  onSelectionChange(): void;
  onSaveShortcut(): void;
  onOpenLink(href: string, anchor: HTMLAnchorElement): void;
  onContextMenu(x: number, y: number, target: Element | null): void;
  onKeyDown(e: KeyboardEvent): void;
  onPasteText(text: string): boolean;
}

export interface EditorStates {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  ul: boolean;
  ol: boolean;
  block: string;
}

const EDITOR_CSS = `
html{min-height:100%}
body{min-height:100vh}
img,video{max-width:100%}
img{cursor:default}
::selection{background:rgba(192,90,44,.22)}
a.folio-wikilink{color:#c05a2c;text-decoration:none;border-bottom:1px dashed rgba(192,90,44,.55);cursor:pointer}
a.folio-wikilink:hover{background:rgba(192,90,44,.1);border-bottom-color:#c05a2c}
a.folio-wikilink.missing{color:#b23a2c;border-bottom-color:rgba(178,58,44,.55)}
a.folio-wikilink.missing::after{content:" +";font-size:.8em;opacity:.75}
.folio-todo-item{display:flex;align-items:flex-start;gap:8px;margin:6px 0;padding:2px 0}
.folio-todo-item input[type="checkbox"]{margin-top:.45em;accent-color:#c05a2c;width:15px;height:15px;flex-shrink:0;cursor:pointer}
.folio-todo-item.checked>span{text-decoration:line-through;opacity:.55}
table.folio-table td,table.folio-table th{min-width:36px}
`;

function escapeAttr(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** 把本机绝对路径变成应用内可加载的 folioasset:// 地址 */
export function assetUrl(absPath: string): string {
  const normalized = absPath.replace(/\\/g, '/').replace(/\/+$/, '');
  return `folioasset://localhost/${encodeURIComponent(normalized)}`;
}

function dirToBase(dirPath: string): string {
  return assetUrl(dirPath) + '/';
}

function detectDoctype(html: string): string {
  const m = html.match(/<!doctype[^>]*>/i);
  return m ? m[0] : '<!DOCTYPE html>';
}

/** 生成 srcdoc：原样保留文档，只在 head 开头注入 base（解析相对路径）和编辑辅助样式 */
export function buildSrcDoc(html: string, baseHref: string): string {
  const injected = `<base href="${escapeAttr(baseHref)}" data-folio-injected><style data-folio-injected>${EDITOR_CSS}</style>`;
  const headMatch = html.match(/<head\b[^>]*>/i);
  if (headMatch && headMatch.index !== undefined) {
    const at = headMatch.index + headMatch[0].length;
    return html.slice(0, at) + injected + html.slice(at);
  }
  const htmlMatch = html.match(/<html\b[^>]*>/i);
  if (htmlMatch && htmlMatch.index !== undefined) {
    const at = htmlMatch.index + htmlMatch[0].length;
    return html.slice(0, at) + `<head>${injected}</head>` + html.slice(at);
  }
  return injected + html;
}

const BLOCK_TAGS = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'pre', 'p', 'li'];

// 引用 / 代码块用内联样式兜底，这样即使当前 HTML 没写相关 CSS（或像自定义页面把所有边距清零）也能看出效果
const BLOCK_STYLES: Record<string, string> = {
  blockquote:
    'margin:14px 0;padding:8px 16px;border-left:4px solid #c05a2c;background:rgba(128,128,128,.1);border-radius:0 8px 8px 0;color:inherit;font-style:normal',
  pre:
    'margin:14px 0;padding:12px 16px;border-radius:8px;background:rgba(128,128,128,.12);font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:.92em;line-height:1.6;white-space:pre-wrap;word-break:break-word;overflow-x:auto;color:inherit',
};

export class Editor {
  private frame: HTMLIFrameElement;
  private hooks: EditorHooks;
  private doc: Document | null = null;
  private doctype = '<!DOCTYPE html>';
  private baseHref = '';
  private mode: Mode = 'edit';
  private savedRange: Range | null = null;
  private pending: { resolve: () => void } | null = null;
  private observer: MutationObserver | null = null;
  private userActivityAt = 0;
  private markUserActivity = () => {
    this.userActivityAt = Date.now();
  };

  constructor(frame: HTMLIFrameElement, hooks: EditorHooks) {
    this.frame = frame;
    this.hooks = hooks;
    frame.addEventListener('load', () => {
      if (!this.pending) return;
      const p = this.pending;
      this.pending = null;
      this.attach();
      p.resolve();
    });
  }

  load(html: string, dirPath: string, mode: Mode): Promise<void> {
    this.doctype = detectDoctype(html);
    this.baseHref = dirToBase(dirPath);
    this.mode = mode;
    this.savedRange = null;
    const src = buildSrcDoc(html, this.baseHref);
    return new Promise<void>((resolve) => {
      this.pending = { resolve };
      this.frame.srcdoc = src;
    });
  }

  private attach() {
    const d = this.frame.contentDocument;
    if (!d) return;
    this.doc = d;
    try {
      d.designMode = this.mode === 'edit' ? 'on' : 'off';
    } catch {
      /* ignore */
    }

    // WebKit 的 designMode 下 input 事件并不总是触发，用 MutationObserver 兜底；
    // 只认最近有人敲键盘/粘贴时的 DOM 变化，避免页面自带脚本动画把文档误判成“被编辑”
    if (this.observer) this.observer.disconnect();
    this.userActivityAt = 0;
    this.observer = new MutationObserver(() => {
      if (Date.now() - this.userActivityAt < 1200) this.hooks.onInput();
    });
    if (d.body) {
      this.observer.observe(d.body, { childList: true, subtree: true, characterData: true });
    }

    for (const ev of ['keydown', 'beforeinput', 'input', 'compositionupdate', 'paste', 'cut', 'drop']) {
      d.addEventListener(ev, this.markUserActivity, true);
    }

    d.addEventListener('input', () => {
      this.hooks.onInput();
    });

    d.addEventListener('selectionchange', () => {
      const sel = d.getSelection();
      if (sel && sel.rangeCount > 0) {
        const r = sel.getRangeAt(0);
        if (d.body && d.body.contains(r.commonAncestorContainer)) {
          this.savedRange = r.cloneRange();
        }
      }
      this.hooks.onSelectionChange();
    });

    d.addEventListener('click', (e) => {
      const t = e.target as Element | null;
      // 待办复选框：手动切换并同步到 DOM 属性，保证保存时写入 checked
      const cb = t && t.matches && t.matches('input[type="checkbox"]') ? (t as HTMLInputElement) : null;
      if (cb) {
        // 让浏览器完成默认勾选（preventDefault 会撤销勾选），下一拍再把 checked 属性和样式同步进 DOM
        window.setTimeout(() => {
          if (cb.checked) cb.setAttribute('checked', '');
          else cb.removeAttribute('checked');
          const row = cb.closest('.folio-todo-item');
          if (row) row.classList.toggle('checked', cb.checked);
          this.hooks.onInput();
        }, 0);
        return;
      }
      const a = t && t.closest ? (t.closest('a[href], a.folio-wikilink') as HTMLAnchorElement | null) : null;
      if (!a) return;
      const isWiki = a.classList.contains('folio-wikilink') || a.hasAttribute('data-folio-wikilink');
      // 双链单击打开；普通链接在预览模式或按住 ⌘ 时打开
      if (isWiki || e.metaKey || e.ctrlKey || this.mode !== 'edit') {
        e.preventDefault();
        this.hooks.onOpenLink(a.getAttribute('href') || '', a);
      }
    });

    d.addEventListener('contextmenu', (e) => {
      if (this.mode !== 'edit') return;
      e.preventDefault();
      const fr = this.frame.getBoundingClientRect();
      this.hooks.onContextMenu(fr.left + e.clientX, fr.top + e.clientY, e.target as Element | null);
    });

    d.addEventListener('paste', (e) => {
      if (this.mode !== 'edit') return;
      const text = e.clipboardData?.getData('text/plain') || '';
      if (text && this.hooks.onPasteText(text)) {
        e.preventDefault();
      }
    });

    d.addEventListener('keydown', (e) => {
      this.hooks.onKeyDown(e);
      if (!(e.metaKey || e.ctrlKey)) return;
      const k = e.key.toLowerCase();
      if (k === 's') {
        e.preventDefault();
        e.stopPropagation();
        this.hooks.onSaveShortcut();
      } else if (this.mode === 'edit' && k === 'b') {
        e.preventDefault();
        this.exec('bold');
      } else if (this.mode === 'edit' && k === 'i') {
        e.preventDefault();
        this.exec('italic');
      } else if (this.mode === 'edit' && k === 'u') {
        e.preventDefault();
        this.exec('underline');
      }
    });
  }

  getDoc(): Document | null {
    return this.doc;
  }

  getMode(): Mode {
    return this.mode;
  }

  focus() {
    this.frame.focus();
    try {
      this.doc?.body?.focus();
    } catch {
      /* ignore */
    }
  }

  private restoreSelection() {
    const d = this.doc;
    if (!d) return;
    const sel = d.getSelection();
    if (!sel) return;
    if (this.savedRange) {
      try {
        sel.removeAllRanges();
        sel.addRange(this.savedRange);
      } catch {
        /* ignore */
      }
    }
  }

  setEditable(editable: boolean) {
    if (!this.doc) return;
    try {
      this.doc.designMode = editable ? 'on' : 'off';
    } catch {
      /* ignore */
    }
    if (editable) this.focus();
  }

  private liveRange(): Range | null {
    const d = this.doc;
    if (!d) return null;
    const sel = d.getSelection();
    if (!sel || sel.rangeCount === 0) return null;
    const r = sel.getRangeAt(0);
    if (d.body && d.body.contains(r.commonAncestorContainer)) return r.cloneRange();
    return null;
  }

  /** 在打开弹窗或失焦前，手动把当前选区记下来 */
  captureSelection() {
    const r = this.liveRange();
    if (r) this.savedRange = r;
  }

  /** 取当前选区（优先实时选区，其次记住的选区），重新聚焦后恢复它 */
  private prepareSelection() {
    const d = this.doc;
    if (!d) return;
    const range = this.liveRange() ?? this.savedRange;
    this.focus();
    const sel = d.getSelection();
    if (range && sel) {
      try {
        sel.removeAllRanges();
        sel.addRange(range);
        this.savedRange = range.cloneRange();
      } catch {
        /* ignore */
      }
    }
  }

  exec(cmd: string, value?: string) {
    const d = this.doc;
    if (!d || this.mode !== 'edit') return;
    this.prepareSelection();
    try {
      d.execCommand('styleWithCSS', false, 'false' as unknown as string);
    } catch {
      /* ignore */
    }
    try {
      d.execCommand(cmd, false, value);
    } catch {
      /* ignore */
    }
    this.hooks.onInput();
    this.hooks.onSelectionChange();
  }

  currentBlockTag(): string {
    const d = this.doc;
    if (!d) return 'p';
    const sel = d.getSelection();
    if (!sel || sel.rangeCount === 0) return 'p';
    const node = sel.focusNode;
    let el: Element | null = node ? (node.nodeType === 1 ? (node as Element) : node.parentElement) : null;
    while (el && el !== d.body) {
      const t = el.tagName.toLowerCase();
      if (BLOCK_TAGS.includes(t)) return t;
      el = el.parentElement;
    }
    return 'p';
  }

  execBlock(tag: string) {
    const d = this.doc;
    if (!d || this.mode !== 'edit') return;
    const cur = this.currentBlockTag();
    const target = cur === tag ? 'p' : tag;
    this.prepareSelection();
    try {
      d.execCommand('formatBlock', false, `<${target}>`);
    } catch {
      /* ignore */
    }
    if (this.currentBlockTag() !== target) {
      try {
        d.execCommand('formatBlock', false, target);
      } catch {
        /* ignore */
      }
    }
    this.applyBlockInlineStyle(target);
    this.hooks.onInput();
    this.hooks.onSelectionChange();
  }

  private applyBlockInlineStyle(tag: string) {
    const d = this.doc;
    if (!d) return;
    const sel = d.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const node = sel.focusNode;
    if (!node) return;
    const start = node.nodeType === 1 ? (node as Element) : node.parentElement;
    if (!start) return;
    if (tag === 'blockquote' || tag === 'pre') {
      const blk = start.closest(tag);
      if (blk) blk.setAttribute('style', BLOCK_STYLES[tag]!);
      return;
    }
    const blk = start.closest('p,h1,h2,h3,h4,h5,h6');
    if (blk) {
      const st = blk.getAttribute('style') || '';
      if (st.includes('border-left:4px solid #c05a2c') || st.includes('font-family:ui-monospace')) {
        blk.removeAttribute('style');
      }
    }
  }

  /** 直接把当前块设置成指定标签（不做 toggle） */
  setBlockDirect(tag: string) {
    const d = this.doc;
    if (!d || this.mode !== 'edit') return;
    this.prepareSelection();
    try {
      d.execCommand('formatBlock', false, `<${tag}>`);
    } catch {
      /* ignore */
    }
    if (this.currentBlockTag() !== tag) {
      try {
        d.execCommand('formatBlock', false, tag);
      } catch {
        /* ignore */
      }
    }
    this.applyBlockInlineStyle(tag);
    this.hooks.onInput();
    this.hooks.onSelectionChange();
  }

  states(): EditorStates {
    const d = this.doc;
    if (!d) return { bold: false, italic: false, underline: false, strike: false, ul: false, ol: false, block: 'p' };
    const q = (c: string) => {
      try {
        return d.queryCommandState(c);
      } catch {
        return false;
      }
    };
    return {
      bold: q('bold'),
      italic: q('italic'),
      underline: q('underline'),
      strike: q('strikeThrough'),
      ul: q('insertUnorderedList'),
      ol: q('insertOrderedList'),
      block: this.currentBlockTag(),
    };
  }

  /** 把当前 DOM 序列化回完整 HTML 文本（去掉注入的 base / 编辑样式） */
  serialize(): string {
    const d = this.doc;
    if (!d) return '';
    const clone = d.documentElement.cloneNode(true) as HTMLElement;
    clone.querySelectorAll('[data-folio-injected]').forEach((n) => n.remove());
    return `${this.doctype}\n${clone.outerHTML}\n`;
  }

  selectionInfo(): { collapsed: boolean; text: string; href: string | null } {
    const d = this.doc;
    if (!d) return { collapsed: true, text: '', href: null };
    const sel = d.getSelection();
    if (!sel || sel.rangeCount === 0) return { collapsed: true, text: '', href: null };
    const range = sel.getRangeAt(0);
    let href: string | null = null;
    const node = sel.focusNode;
    const el: Element | null = node ? (node.nodeType === 1 ? (node as Element) : node.parentElement) : null;
    const a = el?.closest('a[href]');
    if (a) href = a.getAttribute('href');
    return { collapsed: range.collapsed, text: sel.toString(), href };
  }

  createLink(url: string) {
    const d = this.doc;
    if (!d) return;
    this.prepareSelection();
    try {
      d.execCommand('createLink', false, url);
    } catch {
      /* ignore */
    }
    this.hooks.onInput();
    this.hooks.onSelectionChange();
  }

  unlink() {
    const d = this.doc;
    if (!d) return;
    this.prepareSelection();
    try {
      d.execCommand('unlink', false);
    } catch {
      /* ignore */
    }
    this.hooks.onInput();
    this.hooks.onSelectionChange();
  }

  insertHtml(html: string) {
    const d = this.doc;
    if (!d || this.mode !== 'edit') return;
    const sel = d.getSelection();
    if (!sel) return;
    let range: Range | null = this.liveRange();
    if (!range && this.savedRange && d.body.contains(this.savedRange.commonAncestorContainer)) {
      try {
        range = this.savedRange.cloneRange();
      } catch {
        range = null;
      }
    }
    this.focus();
    if (!range) {
      range = d.createRange();
      range.selectNodeContents(d.body);
      range.collapse(false);
    }
    sel.removeAllRanges();
    sel.addRange(range);
    range.deleteContents();
    const frag = range.createContextualFragment(html);
    const last = frag.lastChild;
    range.insertNode(frag);
    if (last) {
      const r = d.createRange();
      r.setStartAfter(last);
      r.collapse(true);
      sel.removeAllRanges();
      sel.addRange(r);
      this.savedRange = r.cloneRange();
    }
    this.hooks.onInput();
  }
}