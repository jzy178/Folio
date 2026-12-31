# Folio

English | [简体中文](README.md)

![Folio folded-corner sticky-note mascot](public/icon.png)

![Platform macOS 11+](https://img.shields.io/badge/platform-macOS%2011%2B-000000)

![License MIT](https://img.shields.io/badge/license-MIT-4CAF50)

---

## Why Folio exists

I am not a programmer, and I do not write Markdown.

I tried taking notes in Markdown: while writing, it is just a pile of `#`, `*`, and `[]()`, and I have to preview to see the result. Adding an image, embedding a video, or tweaking the layout means memorizing syntax or switching tools. But what I really wanted was simple: **open a document and see exactly how it will look; edit it, save it, and get an HTML file that opens with a double-click**.

HTML feels much more natural to me: the document *is* the final result. Images, videos, tables, quotes, code blocks, and carefully designed layouts can all live in one file — send it to someone, put it on a hard drive, open it ten years later, and it still looks the same. So I built Folio, an HTML document library and editor for myself: a folder-based document manager and a what-you-see-is-what-you-get HTML editor in one app.

You do not need to know HTML syntax to use it. You can type like in Typora, or paste an already-styled HTML page and keep editing it.

![Folio main window](docs/screenshots/hero.png)

---

## What Folio is

- **Local HTML document library** — Pick a local folder as your library; every HTML file inside appears as a tree. Creating files and folders, renaming, and deleting are synced directly to disk.
- **WYSIWYG editor** — Format with the toolbar, text selection, or slash commands, without writing HTML syntax. Plain text stays easy to edit, while complex HTML keeps its original markup and styling.
- **Your files stay on your computer** — No cloud, no account, no uploading. Documents are ordinary `.html` files on your disk.
- **A built-in writing experience** — Slash commands, Markdown-style shortcuts, an Insert menu, table editing, to-do lists, callouts, a floating selection toolbar, and paste Markdown as HTML.
- **Templates, backlinks, search, history** — Six built-in templates, `[[wikilinks]]` and a backlink panel, filename and content search, idle auto-save, and restorable history snapshots.
- **Agent friendly** — Comes with a `folio` CLI and `folio mcp`, so future AI agents can read, write, organize, and search your document library.

---

## Feature highlights

### 1. Write HTML without writing HTML syntax

What you see is a normal document; underneath it is a real web page you can double-click and open. Folio puts editing and presentation in the same window:

- Top toolbar: undo/redo, bold, italic, underline, strikethrough, H1/H2/H3, lists, quote, code block
- **Insert menu**: table, to-do list, divider, quote, code block, callout, today's date
- **Table editing**: right-click a cell to add or remove rows and columns; `Tab` moves between cells and adds a new row at the end
- **Quote / code block / callout**: even if the original HTML has no styles for them, Folio applies inline styling so they remain clearly visible

### 2. Slash commands and Markdown-style shortcuts

Type `/` on an empty line to open the command menu: headings, lists, to-dos, tables, quotes, code blocks, callouts, wikilinks, images, videos... Type to filter, use the arrow keys to choose, and press Enter to run.

![Slash command menu](docs/screenshots/slash-menu.png)

If you are fast on the keyboard, you can also type Markdown-like shortcuts:

| Type | Result |
| --- | --- |
| `# ` / `## ` / `### ` | H1 / H2 / H3 heading |
| `- ` / `* ` | Bulleted list |
| `1. ` | Numbered list |
| `- [ ] ` | To-do item |
| `> ` | Blockquote |
| three backticks | Code block |
| `---` | Divider |

### 3. Select text, get a toolbar

Select some text in the editor and a floating toolbar appears: bold, italic, link, wikilink, and one-click conversion to H1/H2/H3 or body text. Right-clicking the editor also opens its own context menu, so you do not have to hunt for buttons at the top.

### 4. Start new documents from a template

When creating a file or using "New Document" on the welcome screen, you can start from one of six built-in templates:

- Blank document
- Daily note
- Meeting notes
- Reading notes
- Weekly review
- Project plan

![Template picker](docs/screenshots/templates.png)

### 5. Wikilinks, backlinks, and outline

Type `[[another document]]` in a document, or click "Insert wikilink" in the toolbar, to connect documents into a network. The "Links" panel on the right shows both outgoing links and backlinks.

![Links and backlinks panel](docs/screenshots/backlinks-dark.png)

The left sidebar can switch to an Outline view for jumping between H1/H2/H3 headings; close the outline to return to the folder tree.

### 6. Auto-save and version history

With auto-save on, Folio writes to disk about two seconds after you stop typing. Before every save (including auto-saves), it keeps a snapshot of the previous content — up to 40 versions per document.

Right-click any file in the left sidebar and choose **Version history…** to see the timeline:

![Version history](docs/screenshots/history.png)

Pick a version to restore. Before restoring, Folio automatically saves the current file on disk as another snapshot, so a misclick never loses your work.

### 7. Light, dark, or follow the system

Switch between three appearances in one click. The app chrome can go dark while the document content keeps its own styling:

![Dark mode](docs/screenshots/dark-mode.png)

### 8. Embed images and videos, or keep them as assets

In Settings you can choose how images and videos are stored:

- **Embed in HTML** — Convert to base64 and write into the document; the whole document is a single `.html` file, which is the easiest to share.
- **External assets folder** — Copy files into an `assets/` folder next to the document; the HTML only stores relative paths, keeping files small and organized.

![Settings panel](docs/screenshots/settings.png)

The same panel also switches themes and toggles auto-save.

### 9. CLI and MCP for AI agents

Folio ships with a local command-line tool and an MCP server so agents can read and write your library directly — **with automatic history snapshots before every write**:

```bash
folio info                      # library overview
folio tree                      # list the document tree
folio read example --text       # plain text; omit --text for raw HTML
folio search keyword            # search filenames and content
folio append example --html "<h2>New section</h2><p>More content</p>"
folio history example           # list history versions
folio restore example <version-id>  # restore a history version
```

The MCP entry point is `folio mcp`. Add it to any MCP-capable client (such as Claude, Doubao, etc.):

```json
{
  "mcpServers": {
    "folio": {
      "command": "/Users/yourname/.local/bin/folio",
      "args": ["mcp"]
    }
  }
}
```

Twelve MCP tools are available: document tree, read document, search, create, write full document, append HTML, list templates, query links, list/read/restore history, and library info. See [AGENT-CLI-MCP.md](AGENT-CLI-MCP.md) for full details (in Chinese).

---

## Installation

### Regular users (macOS)

1. Go to the **Releases** page of this repository and download the latest `.dmg` installer.
2. Open the DMG and drag Folio into your Applications folder.
3. If macOS says the developer cannot be verified on first launch, go to **System Settings → Privacy & Security** and click **Open Anyway**.

> Currently only macOS is available; Windows and Linux are on the roadmap.

### Run from source

Requirements: macOS 11+, Node.js, Rust, and Xcode Command Line Tools.

```bash
git clone <this repository>
cd Folio

npm install
npm run tauri dev      # development mode
npm run tauri build    # build DMG / .app
```

### CLI and MCP

```bash
cargo build --release --manifest-path folio-cli/Cargo.toml
cp folio-cli/target/release/folio-cli ~/.local/bin/folio
chmod +x ~/.local/bin/folio

folio library set /path/to/your/html/library
folio --version
```

If you prefer not to configure a default library, pass `--root /path/to/library` to every command instead.

---

## How to use

1. Open Folio and click **Open Folder (Library)** to choose a folder containing HTML files.
2. Click `+` in the left sidebar to create a file (with an optional template), or drag `.html` files into the window.
3. Type in the editor and format with the toolbar, slash commands, or the right-click menu.
4. Press `⌘S` to save (auto-save handles this if enabled). Multiple documents can stay open in tabs.
5. To view older versions, right-click a file in the sidebar and choose **Version history…**.

### Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| `⌘S` | Save current document |
| `⌘P` | Quick switch document |
| `⌘⇧F` | Global search (filename + content) |
| `⌘⇧O` | Toggle outline |
| `⌘⇧B` | Toggle links/backlinks panel |
| `⌘N` | New document |
| `⌘W` | Close current tab |
| `⌃Tab` / `⌃⇧Tab` | Next / previous tab (also `⌘⇧]` / `⌘⇧[`) |
| `⌘,` | Open settings |
| `⌘Z` / `⌘⇧Z` | Undo / redo |
| `⌘B` / `⌘I` / `⌘U` | Bold / italic / underline |

---

## Data and privacy

- All documents are ordinary `.html` files on your disk. Folio itself does not connect to the network or upload anything (external images, fonts, or scripts referenced by a document are the exception).
- History snapshots are stored locally at `~/Library/Application Support/com.folio.editor/history/<document-hash>/<timestamp-ms>.html`.
- Settings and recent files live in local WebView storage; the CLI and the app share a config file at `~/Library/Application Support/com.folio.editor/config.json`.
- The source repository contains no personal documents, paths, or account information.

---

## Tech stack and project structure

- **Desktop app**: Tauri 2 + TypeScript + Vite
- **Core capabilities**: `folio-core` (Rust), shared by the CLI and MCP
- **CLI / MCP**: `folio-cli` (Rust, no extra runtime dependencies)

```
Folio/
├── src/                 # Frontend (WYSIWYG editor, library, links, templates, etc.)
├── src-tauri/           # Tauri backend (file I/O, asset import, history snapshots)
├── folio-core/          # Shared Rust core for CLI and MCP
├── folio-cli/           # folio CLI and folio mcp
├── docs/screenshots/    # README screenshots
└── AGENT-CLI-MCP.md     # Agent integration guide (Chinese)
```

---

## Roadmap

- [ ] Windows / Linux versions
- [ ] Smoother table editing (merged cells, column resizing)
- [ ] More built-in templates and a template gallery
- [ ] More agent tools and one-click integration setup
- [ ] Plugin / theme system

---

## Contributing and feedback

This is still a small early-stage project. Issues and PRs are welcome — bugs, UX feedback, and feature ideas are all good topics.

If Folio is useful to you, a ⭐ Star is appreciated.

## License

This project is open source under the [MIT License](LICENSE), Copyright (c) 2026 jzy178.