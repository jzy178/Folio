//! Folio 文档库核心：CLI 与 MCP 共用同一套文件、模板、搜索、双链与历史版本能力。

mod templates_data;
use regex::Regex;
use serde::Serialize;
use std::collections::HashMap;
use std::fs;
use std::path::{Component, Path, PathBuf};

pub const VERSION: &str = env!("CARGO_PKG_VERSION");
const SKIP_DIRS: &[&str] = &["node_modules", "assets", "Assets"];

/* ---------------- 配置 ---------------- */

fn home_dir_path() -> PathBuf {
    PathBuf::from(std::env::var("HOME").unwrap_or_default())
}

pub fn config_path() -> PathBuf {
    home_dir_path()
        .join("Library/Application Support/com.folio.editor")
        .join("config.json")
}

pub fn config_json() -> serde_json::Value {
    fs::read_to_string(config_path())
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_else(|| serde_json::json!({}))
}

pub fn config_library() -> Option<PathBuf> {
    config_json()
        .get("library")
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
        .map(PathBuf::from)
}

/// 保存 CLI/MCP 默认文件库路径（与 App 的 config.json 共用，保留其它字段）
pub fn save_library_root(root: &str) -> Result<(), String> {
    let p = config_path();
    if let Some(parent) = p.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("创建配置目录失败：{e}"))?;
    }
    let mut obj = match config_json() {
        serde_json::Value::Object(m) => m,
        _ => serde_json::Map::new(),
    };
    obj.insert("library".to_string(), serde_json::Value::String(root.to_string()));
    let text = serde_json::to_string_pretty(&serde_json::Value::Object(obj)).map_err(|e| e.to_string())?;
    fs::write(&p, text).map_err(|e| format!("写入配置失败：{e}"))
}

/// 解析文件库根目录：参数 > 环境变量 FOLIO_LIBRARY > config.json
pub fn resolve_library(explicit: Option<&str>) -> Result<PathBuf, String> {
    let candidate = if let Some(x) = explicit.filter(|s| !s.trim().is_empty()) {
        Some(PathBuf::from(x))
    } else if let Ok(env_root) = std::env::var("FOLIO_LIBRARY") {
        if env_root.trim().is_empty() {
            None
        } else {
            Some(PathBuf::from(env_root))
        }
    } else {
        config_library()
    };
    let root = candidate.ok_or_else(|| {
        "还没有配置文件库：请运行 `folio library set <文件夹>`，或传 --root，或设置环境变量 FOLIO_LIBRARY".to_string()
    })?;
    if !root.is_dir() {
        return Err(format!("文件库不是有效文件夹：{}", root.display()));
    }
    fs::canonicalize(&root).map_err(|e| format!("解析文件库失败：{e}"))
}

/* ---------------- 路径与文本工具 ---------------- */

fn normalize_path(p: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for comp in p.components() {
        match comp {
            Component::ParentDir => {
                out.pop();
            }
            Component::CurDir => {}
            other => out.push(other.as_os_str()),
        }
    }
    out
}

fn expand_home(input: &str) -> PathBuf {
    if input == "~" {
        return home_dir_path();
    }
    if let Some(rest) = input.strip_prefix("~/") {
        return home_dir_path().join(rest);
    }
    PathBuf::from(input)
}


fn atomic_write(path: &Path, content: &str) -> Result<(), String> {
    let parent = path.parent().ok_or_else(|| "无效路径".to_string())?;
    if !parent.exists() {
        fs::create_dir_all(parent).map_err(|e| format!("创建目录失败：{e}"))?;
    }
    let fname = path
        .file_name()
        .ok_or_else(|| "无效文件名".to_string())?
        .to_string_lossy()
        .to_string();
    let tmp = parent.join(format!(".{}.{}.folio-tmp", fname, std::process::id()));
    fs::write(&tmp, content.as_bytes()).map_err(|e| format!("写入失败：{e}"))?;
    fs::rename(&tmp, path).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        format!("保存失败：{e}")
    })
}

fn read_text(path: &Path) -> Result<String, String> {
    let content = fs::read_to_string(path).map_err(|e| format!("读取失败：{e}"))?;
    Ok(content.trim_start_matches('\u{feff}').to_string())
}

fn escape_html(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

fn strip_html_ext(name: &str) -> String {
    let low = name.to_ascii_lowercase();
    if low.ends_with(".html") {
        name[..name.len() - 5].to_string()
    } else if low.ends_with(".htm") {
        name[..name.len() - 4].to_string()
    } else {
        name.to_string()
    }
}

fn sanitize_fs_name(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| if "\\/:*?\"<>|".contains(c) { '-' } else { c })
        .collect();
    cleaned.trim_matches('.').trim().to_string()
}

fn insert_before_body_end(html: &str, fragment: &str) -> String {
    let re = Regex::new(r"(?i)</body\s*>").unwrap();
    if let Some(m) = re.find_iter(html).last() {
        let mut out = String::with_capacity(html.len() + fragment.len() + 1);
        out.push_str(&html[..m.start()]);
        out.push_str(fragment);
        if !fragment.ends_with('\n') {
            out.push('\n');
        }
        out.push_str(&html[m.start()..]);
        out
    } else {
        let mut out = html.to_string();
        if !out.ends_with('\n') {
            out.push('\n');
        }
        out.push_str(fragment);
        out
    }
}

fn html_plain(s: &str) -> String {
    let tag_re = Regex::new(r"(?s)<[^>]*>").unwrap();
    let ent_re = Regex::new(r"&(?:[a-zA-Z]+|#\d+);").unwrap();
    let no_tags = tag_re.replace_all(s, " ");
    let mut out = String::new();
    let mut last = 0usize;
    for m in ent_re.find_iter(&no_tags) {
        out.push_str(&no_tags[last..m.start()]);
        let rep = match m.as_str() {
            "&amp;" => "&",
            "&lt;" => "<",
            "&gt;" => ">",
            "&quot;" => "\"",
            "&#39;" | "&apos;" => "'",
            "&nbsp;" => " ",
            _ => "",
        };
        out.push_str(rep);
        last = m.end();
    }
    out.push_str(&no_tags[last..]);
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// 稍微保留段落空行的纯文本抽取，供 agent 阅读正文
pub fn html_to_text(html: &str) -> String {
    let no_script = strip_scripts_styles(html);
    let block_re = Regex::new(r"(?is)</(?:p|div|section|article|h[1-6]|li|tr|blockquote|pre|table|ul|ol)\s*>|<br\s*/?>|<hr\s*/?>").unwrap();
    let spaced = block_re.replace_all(&no_script, "\n");
    let tag_re = Regex::new(r"(?s)<[^>]*>").unwrap();
    let no_tags = tag_re.replace_all(&spaced, " ");
    let ent_re = Regex::new(r"&(?:[a-zA-Z]+|#\d+);").unwrap();
    let decoded = ent_re.replace_all(&no_tags, |caps: &regex::Captures| {
        match caps.get(0).map(|m| m.as_str()).unwrap_or("") {
            "&amp;" => "&",
            "&lt;" => "<",
            "&gt;" => ">",
            "&quot;" => "\"",
            "&#39;" | "&apos;" => "'",
            "&nbsp;" => " ",
            _ => "",
        }
        .to_string()
    });
    let mut lines: Vec<String> = Vec::new();
    for line in decoded.lines() {
        let l = line.split_whitespace().collect::<Vec<_>>().join(" ");
        if l.is_empty() {
            if !lines.is_empty() && lines.last().map(|x| !x.is_empty()).unwrap_or(false) {
                lines.push(String::new());
            }
        } else {
            lines.push(l);
        }
    }
    while lines.last().map(|x| x.is_empty()).unwrap_or(false) {
        lines.pop();
    }
    lines.join("\n")
}

fn strip_scripts_styles(s: &str) -> String {
    let re = Regex::new(r"(?is)<script\b[^>]*>.*?</script>|<style\b[^>]*>.*?</style>").unwrap();
    re.replace_all(s, " ").to_string()
}

fn extract_title(html: &str) -> String {
    let re = Regex::new(r"(?is)<title\b[^>]*>(.*?)</title>").unwrap();
    re.captures(html)
        .and_then(|c| c.get(1))
        .map(|m| html_plain(m.as_str()))
        .filter(|s| !s.is_empty())
        .unwrap_or_default()
}

/* ---------------- 文档树 ---------------- */

#[derive(Serialize, Clone, Debug)]
pub struct TreeNode {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub children: Vec<TreeNode>,
}

fn collect_html_files(dir: &Path, depth: u32, out: &mut Vec<PathBuf>) {
    if depth > 12 {
        return;
    }
    let entries = match fs::read_dir(dir) {
        Ok(rd) => rd,
        Err(_) => return,
    };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with('.') {
            continue;
        }
        let ft = match entry.file_type() {
            Ok(t) => t,
            Err(_) => continue,
        };
        let path = entry.path();
        if ft.is_dir() {
            if SKIP_DIRS.contains(&name.as_str()) {
                continue;
            }
            collect_html_files(&path, depth + 1, out);
        } else if ft.is_file() {
            let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
            if ext == "html" || ext == "htm" {
                out.push(path);
            }
        }
    }
}

fn collect_tree(dir: &Path, depth: u32) -> Vec<TreeNode> {
    if depth > 12 {
        return Vec::new();
    }
    let mut dirs: Vec<TreeNode> = Vec::new();
    let mut files: Vec<TreeNode> = Vec::new();
    let entries = match fs::read_dir(dir) {
        Ok(rd) => rd,
        Err(_) => return Vec::new(),
    };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with('.') {
            continue;
        }
        let ft = match entry.file_type() {
            Ok(t) => t,
            Err(_) => continue,
        };
        let path = entry.path();
        if ft.is_dir() {
            if SKIP_DIRS.contains(&name.as_str()) {
                continue;
            }
            let children = collect_tree(&path, depth + 1);
            dirs.push(TreeNode {
                name,
                path: path.to_string_lossy().to_string(),
                is_dir: true,
                children,
            });
        } else if ft.is_file() {
            let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
            if ext == "html" || ext == "htm" {
                files.push(TreeNode {
                    name,
                    path: path.to_string_lossy().to_string(),
                    is_dir: false,
                    children: Vec::new(),
                });
            }
        }
    }
    dirs.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    files.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    dirs.extend(files);
    dirs
}

pub fn list_tree(root: &Path, subpath: Option<&str>) -> Result<Vec<TreeNode>, String> {
    let mut dir = root.to_path_buf();
    if let Some(sub) = subpath.filter(|s| !s.trim().is_empty()) {
        let cand = if Path::new(sub).is_absolute() {
            PathBuf::from(sub)
        } else {
            root.join(sub)
        };
        let cand = normalize_path(&cand);
        if !cand.is_dir() {
            return Err(format!("不是文件夹：{}", sub));
        }
        dir = fs::canonicalize(&cand).map_err(|e| e.to_string())?;
        if !dir.starts_with(root) {
            return Err(format!("目录不在当前文件库内：{}", sub));
        }
    }
    Ok(collect_tree(&dir, 0))
}

/* ---------------- 文档解析 / 读写 ---------------- */

/// 解析已有文档：支持绝对路径、相对文件库路径、以及唯一文件名/文件名（不带 .html）
pub fn resolve_existing_document(root: &Path, input: &str) -> Result<PathBuf, String> {
    let raw = input.trim();
    if raw.is_empty() {
        return Err("缺少文档路径".to_string());
    }
    let direct = expand_home(raw);
    let direct = if direct.is_absolute() { direct } else { root.join(&direct) };
    let direct = normalize_path(&direct);
    if direct.is_file() {
        return fs::canonicalize(&direct).map_err(|e| e.to_string());
    }
    // 在文件库里按文件名 / 文件名去扩展名查找
    let want = raw.rsplit('/').next().unwrap_or(raw).to_lowercase();
    let want_html = format!("{}.html", want);
    let want_htm = format!("{}.htm", want);
    let mut files: Vec<PathBuf> = Vec::new();
    collect_html_files(root, 0, &mut files);
    let mut hits: Vec<PathBuf> = Vec::new();
    for f in files {
        let name = f
            .file_name()
            .map(|s| s.to_string_lossy().to_lowercase())
            .unwrap_or_default();
        if name == want || name == want_html || name == want_htm {
            hits.push(f);
        }
    }
    hits.sort();
    if hits.len() == 1 {
        return fs::canonicalize(&hits[0]).map_err(|e| e.to_string());
    }
    if hits.len() > 1 {
        let names = hits
            .iter()
            .take(6)
            .map(|p| p.to_string_lossy().to_string())
            .collect::<Vec<_>>()
            .join("\n");
        return Err(format!("找到多篇同名文档，请用更完整的路径：\n{names}"));
    }
    Err(format!("未找到文档：{}", input))
}

#[derive(Serialize)]
pub struct DocumentRead {
    pub path: String,
    pub title: String,
    pub size: u64,
    pub format: String,
    pub content: String,
}

pub fn read_document(root: &Path, input: &str, format: Option<&str>) -> Result<DocumentRead, String> {
    let path = resolve_existing_document(root, input)?;
    let raw = read_text(&path)?;
    let fmt = format.unwrap_or("html").to_lowercase();
    let content = match fmt.as_str() {
        "html" | "raw" => raw.clone(),
        "text" | "plain" => html_to_text(&raw),
        other => return Err(format!("不支持的格式：{}（可选 html / text）", other)),
    };
    let size = fs::metadata(&path).map(|m| m.len()).unwrap_or(raw.len() as u64);
    let title = extract_title(&raw);
    Ok(DocumentRead {
        path: path.to_string_lossy().to_string(),
        title,
        size,
        format: if fmt == "raw" { "html".to_string() } else { fmt },
        content,
    })
}

#[derive(Serialize)]
pub struct WriteResult {
    pub path: String,
    pub bytes: usize,
    pub snapshot_saved: bool,
}

fn write_document_path(path: &Path, html: &str) -> Result<WriteResult, String> {
    let old = fs::read_to_string(path).unwrap_or_default();
    let snapshot_saved = if !old.is_empty() && old != html {
        save_snapshot(path, &old)?
    } else {
        false
    };
    atomic_write(path, html)?;
    Ok(WriteResult {
        path: path.to_string_lossy().to_string(),
        bytes: html.len(),
        snapshot_saved,
    })
}

/// 整篇覆盖写入已有文档；写入前自动把旧内容存一份历史快照
pub fn write_document(root: &Path, input: &str, html: &str) -> Result<WriteResult, String> {
    if html.trim().is_empty() {
        return Err("写入内容为空：请用完整 HTML 覆盖，不要写入空字符串".to_string());
    }
    let path = resolve_existing_document(root, input)?;
    write_document_path(&path, html)
}

/// 在文档 </body> 前追加一段 HTML 片段；同样自动快照
pub fn append_html(root: &Path, input: &str, fragment: &str) -> Result<WriteResult, String> {
    if fragment.trim().is_empty() {
        return Err("追加内容不能为空".to_string());
    }
    let path = resolve_existing_document(root, input)?;
    let current = read_text(&path)?;
    let next = insert_before_body_end(&current, fragment);
    write_document_path(&path, &next)
}

/* ---------------- 模板与新建 ---------------- */

#[derive(Serialize)]
pub struct TemplateInfo {
    pub id: String,
    pub name: String,
    pub desc: String,
}

pub fn list_templates() -> Vec<TemplateInfo> {
    templates_data::TEMPLATES
        .iter()
        .map(|t| TemplateInfo {
            id: t.id.to_string(),
            name: t.name.to_string(),
            desc: t.desc.to_string(),
        })
        .collect()
}

fn render_template(tpl_id: &str, title: &str, content: Option<&str>) -> Result<(String, String), String> {
    let id = if tpl_id.trim().is_empty() { "blank".to_string() } else { tpl_id.trim().to_lowercase() };
    let tpl = templates_data::TEMPLATES
        .iter()
        .find(|t| t.id == id.as_str())
        .ok_or_else(|| {
            let ids = templates_data::TEMPLATES
                .iter()
                .map(|t| t.id)
                .collect::<Vec<_>>()
                .join(", ");
            format!("未知模板：{}（可选：{}）", tpl_id, ids)
        })?;
    let t = escape_html(title);
    let mut html = if tpl.id == "blank" {
        tpl.html.replace("__FOLIO_TITLE__", &t)
    } else if let Some(m) = Regex::new(r"(?is)<title>.*?</title>").unwrap().find(tpl.html) {
        let mut out = String::with_capacity(tpl.html.len() + t.len());
        out.push_str(&tpl.html[..m.start()]);
        out.push_str(&format!("<title>{}</title>", t));
        out.push_str(&tpl.html[m.end()..]);
        out
    } else {
        tpl.html.to_string()
    };
    if let Some(frag) = content.filter(|s| !s.trim().is_empty()) {
        if html.contains("<p></p>") {
            html = html.replacen("<p></p>", frag, 1);
        } else {
            html = insert_before_body_end(&html, frag);
        }
    }
    Ok((tpl.id.to_string(), html))
}

#[derive(Serialize)]
pub struct CreateResult {
    pub path: String,
    pub title: String,
    pub template: String,
    pub bytes: usize,
}

/// 新建文档：name 是文件名；dir 是相对文件库的子目录；template 可选；content 可选 HTML 片段
pub fn create_document(
    root: &Path,
    name: &str,
    dir: Option<&str>,
    template: Option<&str>,
    content: Option<&str>,
) -> Result<CreateResult, String> {
    let base = match name.rsplit('/').next() {
        Some(x) if !x.trim().is_empty() => x.to_string(),
        _ => return Err("文件名不能为空".to_string()),
    };
    let mut clean = sanitize_fs_name(&base);
    if clean.is_empty() {
        return Err("文件名不能为空".to_string());
    }
    if !(clean.to_ascii_lowercase().ends_with(".html") || clean.to_ascii_lowercase().ends_with(".htm")) {
        clean.push_str(".html");
    }
    let mut dir_path = root.to_path_buf();
    if let Some(sub) = dir.filter(|s| !s.trim().is_empty()) {
        let cand = if Path::new(sub).is_absolute() {
            PathBuf::from(sub)
        } else {
            root.join(sub)
        };
        let cand = normalize_path(&cand);
        if !cand.starts_with(root) {
            return Err(format!("目录不能超出文件库：{}", sub));
        }
        dir_path = cand;
    }
    fs::create_dir_all(&dir_path).map_err(|e| format!("创建目录失败：{e}"))?;
    let dir_canon = fs::canonicalize(&dir_path).map_err(|e| e.to_string())?;
    if !dir_canon.starts_with(root) {
        return Err(format!("目录不能超出文件库：{}", dir_path.display()));
    }
    let target = dir_canon.join(&clean);
    if target.exists() {
        return Err(format!("已经存在同名文件：{}", target.display()));
    }
    let title = strip_html_ext(&clean);
    let (tpl_id, html) = render_template(template.unwrap_or("blank"), &title, content)?;
    atomic_write(&target, &html)?;
    let target_canon = fs::canonicalize(&target).map_err(|e| e.to_string())?;
    Ok(CreateResult {
        path: target_canon.to_string_lossy().to_string(),
        title,
        template: tpl_id,
        bytes: html.len(),
    })
}

/* ---------------- 搜索 ---------------- */

#[derive(Serialize, Clone)]
pub struct SearchHit {
    pub path: String,
    pub name: String,
    pub kind: String,
    pub snippet: String,
}

fn plain_snippet(plain: &str, start: usize, end: usize, radius: usize) -> String {
    let before: String = plain[..start]
        .chars()
        .rev()
        .take(radius)
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .collect();
    let after: String = plain[end..].chars().take(radius).collect();
    let mut s = String::new();
    if start > 0 {
        s.push('…');
    }
    s.push_str(before.trim_start());
    s.push_str(&plain[start..end]);
    s.push_str(after.trim_end());
    if end < plain.len() {
        s.push('…');
    }
    s
}

pub fn search_library(root: &Path, query: &str) -> Result<Vec<SearchHit>, String> {
    let q = query.trim().to_lowercase();
    if q.is_empty() {
        return Ok(Vec::new());
    }
    let mut files: Vec<PathBuf> = Vec::new();
    collect_html_files(root, 0, &mut files);
    files.sort();
    let mut hits: Vec<SearchHit> = Vec::new();
    for f in &files {
        if hits.len() >= 200 {
            break;
        }
        let path_str = f.to_string_lossy().to_string();
        let name = f.file_name().map(|s| s.to_string_lossy().to_string()).unwrap_or_default();
        let name_low = name.to_lowercase();
        let stem = f.file_stem().map(|s| s.to_string_lossy().to_lowercase()).unwrap_or_default();
        if name_low.contains(&q) || stem.contains(&q) {
            hits.push(SearchHit {
                path: path_str.clone(),
                name: name.clone(),
                kind: "name".to_string(),
                snippet: name.clone(),
            });
        }
        let content = match fs::read_to_string(f) {
            Ok(c) => c,
            Err(_) => continue,
        };
        let clean = strip_scripts_styles(&content);
        let plain = html_plain(&clean);
        let low = plain.to_lowercase();
        if low.len() != plain.len() {
            continue;
        }
        let mut from = 0usize;
        let mut taken = 0;
        while taken < 3 && hits.len() < 200 {
            let rel = match low[from..].find(&q) {
                Some(r) => r,
                None => break,
            };
            let start = from + rel;
            let end = start + q.len();
            if !plain.is_char_boundary(start) || !plain.is_char_boundary(end) {
                from = (start + 1).max(end);
                continue;
            }
            let snippet = plain_snippet(&plain, start, end, 28);
            hits.push(SearchHit {
                path: path_str.clone(),
                name: name.clone(),
                kind: "content".to_string(),
                snippet,
            });
            taken += 1;
            from = end;
        }
    }
    Ok(hits)
}

/* ---------------- 双链 / 链接 ---------------- */

#[derive(Serialize, Clone)]
pub struct LinkEntry {
    pub from: String,
    pub to: String,
    pub label: String,
    pub snippet: String,
}

fn resolve_href(from: &Path, href: &str) -> Option<PathBuf> {
    let href = href.trim();
    if href.is_empty() || href.starts_with('#') {
        return None;
    }
    let low = href.to_ascii_lowercase();
    if low.starts_with("http:")
        || low.starts_with("https:")
        || low.starts_with("mailto:")
        || low.starts_with("javascript:")
        || low.starts_with("data:")
        || low.starts_with("folioasset:")
    {
        return None;
    }
    let path_part = href.split('#').next().unwrap_or("").split('?').next().unwrap_or("");
    if path_part.is_empty() {
        return None;
    }
    let decoded = percent_encoding::percent_decode_str(path_part).decode_utf8_lossy().to_string();
    let parent = from.parent().unwrap_or_else(|| Path::new("/"));
    let cand = normalize_path(&parent.join(decoded));
    let ext = cand.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    if ext != "html" && ext != "htm" {
        return None;
    }
    if cand.is_file() {
        fs::canonicalize(&cand).ok().or(Some(cand))
    } else {
        None
    }
}

fn tail_plain(s: &str, n: usize) -> String {
    let p = html_plain(s);
    let chars: Vec<char> = p.chars().collect();
    if chars.len() <= n {
        p
    } else {
        chars[chars.len() - n..].iter().collect()
    }
}

fn head_plain(s: &str, n: usize) -> String {
    html_plain(s).chars().take(n).collect()
}

fn make_snippet(clean: &str, start: usize, end: usize, label: &str) -> String {
    let before = tail_plain(&clean[..start], 40);
    let after = head_plain(&clean[end..], 40);
    let full = format!("{} {} {}", before, label, after);
    full.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(120).collect()
}

pub fn scan_links(root: &Path) -> Result<Vec<LinkEntry>, String> {
    let mut files: Vec<PathBuf> = Vec::new();
    collect_html_files(root, 0, &mut files);
    files.sort();
    let mut by_stem: HashMap<String, PathBuf> = HashMap::new();
    for f in &files {
        if let Some(stem) = f.file_stem().and_then(|s| s.to_str()) {
            by_stem.entry(stem.to_lowercase()).or_insert_with(|| f.clone());
        }
        if let Some(name) = f.file_name().and_then(|s| s.to_str()) {
            by_stem.entry(name.to_lowercase()).or_insert_with(|| f.clone());
        }
    }
    let anchor_re = Regex::new(r"(?is)<a\b([^>]*)>(.*?)</a>").unwrap();
    let attr_href = Regex::new(r#"(?i)\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')"#).unwrap();
    let attr_wiki = Regex::new(r#"(?i)data-folio-wikilink\s*=\s*(?:"([^"]*)"|'([^']*)')"#).unwrap();
    let raw_wiki = Regex::new(r"\[\[([^\[\]<>]{1,80})\]\]").unwrap();
    let mut out: Vec<LinkEntry> = Vec::new();
    for f in &files {
        let content = match fs::read_to_string(f) {
            Ok(c) => c,
            Err(_) => continue,
        };
        let clean = strip_scripts_styles(&content);
        let from_str = f.to_string_lossy().to_string();
        for caps in anchor_re.captures_iter(&clean) {
            let attrs = caps.get(1).map(|m| m.as_str()).unwrap_or("");
            let inner = caps.get(2).map(|m| m.as_str()).unwrap_or("");
            let whole = caps.get(0).unwrap();
            let label = html_plain(inner);
            let wiki_attr = attr_wiki
                .captures(attrs)
                .and_then(|c| c.get(1).or_else(|| c.get(2)).map(|m| m.as_str().to_string()));
            let href = attr_href
                .captures(attrs)
                .and_then(|c| c.get(1).or_else(|| c.get(2)).map(|m| m.as_str().to_string()));
            let target: Option<PathBuf> = if let Some(w) = &wiki_attr {
                let name = w.split('#').next().unwrap_or("").trim().to_lowercase();
                if name.is_empty() {
                    None
                } else {
                    let mut t = by_stem.get(&name).cloned();
                    if t.is_none() {
                        t = by_stem.get(&(name.clone() + ".html")).cloned();
                    }
                    t.map(|p| fs::canonicalize(&p).unwrap_or(p))
                }
            } else if let Some(h) = &href {
                resolve_href(f, h)
            } else {
                None
            };
            if let Some(to) = target {
                if !to.starts_with(root) {
                    continue;
                }
                let snippet = make_snippet(&clean, whole.start(), whole.end(), &label);
                out.push(LinkEntry {
                    from: from_str.clone(),
                    to: to.to_string_lossy().to_string(),
                    label: if label.is_empty() { "(未命名链接)".to_string() } else { label },
                    snippet,
                });
            }
        }
        for caps in raw_wiki.captures_iter(&clean) {
            let m = caps.get(0).unwrap();
            let inner = caps.get(1).map(|x| x.as_str()).unwrap_or("");
            let name = inner.split('#').next().unwrap_or("").trim().to_lowercase();
            if name.is_empty() {
                continue;
            }
            let t = by_stem
                .get(&name)
                .cloned()
                .or_else(|| by_stem.get(&(name.clone() + ".html")).cloned());
            if let Some(to) = t {
                let to = fs::canonicalize(&to).unwrap_or(to);
                if !to.starts_with(root) {
                    continue;
                }
                let label = inner.trim().to_string();
                let snippet = make_snippet(&clean, m.start(), m.end(), &label);
                out.push(LinkEntry {
                    from: from_str.clone(),
                    to: to.to_string_lossy().to_string(),
                    label,
                    snippet,
                });
            }
        }
    }
    Ok(out)
}

/// 按文档筛选双链：direction = outgoing / backlinks / all
pub fn document_links(
    root: &Path,
    doc_input: Option<&str>,
    direction: Option<&str>,
) -> Result<Vec<LinkEntry>, String> {
    let all = scan_links(root)?;
    let Some(input) = doc_input.filter(|s| !s.trim().is_empty()) else {
        return Ok(all);
    };
    let doc = resolve_existing_document(root, input)?;
    let dir = direction.unwrap_or("all").to_lowercase();
    let want_from = dir == "outgoing" || dir == "all" || dir == "out";
    let want_to = dir == "backlinks" || dir == "backlink" || dir == "in" || dir == "all";
    Ok(all
        .into_iter()
        .filter(|l| {
            let from_match = want_from && Path::new(&l.from) == doc.as_path();
            let to_match = want_to && Path::new(&l.to) == doc.as_path();
            from_match || to_match
        })
        .collect())
}

/* ---------------- 历史快照 ---------------- */

pub fn history_dir(doc_path: &Path) -> PathBuf {
    use std::collections::hash_map::DefaultHasher;
    use std::hash::{Hash, Hasher};
    let mut h = DefaultHasher::new();
    doc_path.to_string_lossy().hash(&mut h);
    home_dir_path()
        .join("Library/Application Support/com.folio.editor/history")
        .join(format!("{:x}", h.finish()))
}

#[derive(Serialize, Clone)]
pub struct SnapshotInfo {
    pub id: String,
    pub saved_at: u64,
    pub size: u64,
}

/// 保存历史快照（与 App 完全相同的目录与规则）；返回是否真的新增了一份
pub fn save_snapshot(doc_path: &Path, html: &str) -> Result<bool, String> {
    let dir = history_dir(doc_path);
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let mut entries: Vec<(u64, PathBuf)> = Vec::new();
    if let Ok(rd) = fs::read_dir(&dir) {
        for ent in rd.flatten() {
            let p = ent.path();
            if p.extension().and_then(|e| e.to_str()) != Some("html") {
                continue;
            }
            let stem = p.file_stem().and_then(|s| s.to_str()).unwrap_or("");
            if let Ok(ts) = stem.parse::<u64>() {
                entries.push((ts, p));
            }
        }
    }
    entries.sort_by(|a, b| b.0.cmp(&a.0));
    if let Some((_, latest)) = entries.first() {
        if let Ok(prev) = fs::read_to_string(latest) {
            if prev == html {
                return Ok(false);
            }
        }
    }
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64;
    let path = dir.join(format!("{}.html", now));
    fs::write(&path, html.as_bytes()).map_err(|e| e.to_string())?;
    for (_, p) in entries.into_iter().skip(39) {
        let _ = fs::remove_file(p);
    }
    Ok(true)
}

pub fn list_snapshots(doc_path: &Path) -> Result<Vec<SnapshotInfo>, String> {
    let dir = history_dir(doc_path);
    let mut out: Vec<SnapshotInfo> = Vec::new();
    if let Ok(rd) = fs::read_dir(&dir) {
        for ent in rd.flatten() {
            let p = ent.path();
            if p.extension().and_then(|e| e.to_str()) != Some("html") {
                continue;
            }
            let stem = p.file_stem().and_then(|s| s.to_str()).unwrap_or("").to_string();
            if let Ok(ts) = stem.parse::<u64>() {
                let size = fs::metadata(&p).map(|m| m.len()).unwrap_or(0);
                out.push(SnapshotInfo { id: stem, saved_at: ts, size });
            }
        }
    }
    out.sort_by(|a, b| b.saved_at.cmp(&a.saved_at));
    Ok(out)
}

pub fn read_snapshot(doc_path: &Path, id: &str) -> Result<String, String> {
    if !id.chars().all(|c| c.is_ascii_digit()) || id.is_empty() {
        return Err("无效的快照 id（应为纯数字）".to_string());
    }
    let p = history_dir(doc_path).join(format!("{}.html", id));
    fs::read_to_string(&p).map_err(|e| format!("读取快照失败：{e}"))
}

#[derive(Serialize)]
pub struct RestoreResult {
    pub path: String,
    pub restored_id: String,
    pub snapshot_saved: bool,
    pub bytes: usize,
}

pub fn restore_snapshot(root: &Path, input: &str, id: &str) -> Result<RestoreResult, String> {
    let doc = resolve_existing_document(root, input)?;
    let snap = read_snapshot(&doc, id)?;
    let current = fs::read_to_string(&doc).unwrap_or_default();
    let snapshot_saved = if !current.is_empty() && current != snap {
        save_snapshot(&doc, &current)?
    } else {
        false
    };
    atomic_write(&doc, &snap)?;
    Ok(RestoreResult {
        path: doc.to_string_lossy().to_string(),
        restored_id: id.to_string(),
        snapshot_saved,
        bytes: snap.len(),
    })
}

/* ---------------- 文件库概览 ---------------- */

#[derive(Serialize)]
pub struct LibraryInfo {
    pub library: String,
    pub exists: bool,
    pub documents: usize,
    pub config_path: String,
    pub version: String,
}

pub fn library_info(root: &Path) -> LibraryInfo {
    let mut files: Vec<PathBuf> = Vec::new();
    collect_html_files(root, 0, &mut files);
    LibraryInfo {
        library: root.to_string_lossy().to_string(),
        exists: root.is_dir(),
        documents: files.len(),
        config_path: config_path().to_string_lossy().to_string(),
        version: VERSION.to_string(),
    }
}