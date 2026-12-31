use base64::Engine as _;
use percent_encoding::percent_decode_str;
use serde::Serialize;
use std::borrow::Cow;
use std::collections::HashMap;
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use regex::Regex;
use tauri::http::{Request, Response};
use tauri::menu::{MenuBuilder, MenuItemBuilder, PredefinedMenuItem, SubmenuBuilder};
use tauri::{Emitter, Manager, RunEvent};

struct PendingOpens(Mutex<Vec<String>>);

#[tauri::command]
fn take_opened_files(state: tauri::State<PendingOpens>) -> Vec<String> {
    let mut g = state.0.lock().unwrap();
    std::mem::take(&mut *g)
}

#[derive(Serialize, Clone)]
struct LinkEntry {
    from: String,
    to: String,
    label: String,
    snippet: String,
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

fn strip_scripts_styles(s: &str) -> String {
    let re = Regex::new(r"(?is)<script\b[^>]*>.*?</script>|<style\b[^>]*>.*?</style>").unwrap();
    re.replace_all(s, " ").to_string()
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
    let decoded = percent_decode_str(path_part).decode_utf8_lossy().to_string();
    let parent = from.parent().unwrap_or_else(|| Path::new("/"));
    let cand = normalize_path(&parent.join(decoded));
    let ext = cand.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    if ext != "html" && ext != "htm" {
        return None;
    }
    if cand.is_file() {
        Some(cand)
    } else {
        None
    }
}

fn make_snippet(clean: &str, start: usize, end: usize, label: &str) -> String {
    let before = tail_plain(&clean[..start], 40);
    let after = head_plain(&clean[end..], 40);
    let full = format!("{} {} {}", before, label, after);
    full.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(120).collect()
}

#[tauri::command]
fn scan_links(root: String) -> Result<Vec<LinkEntry>, String> {
    let root_path = PathBuf::from(&root);
    if !root_path.is_dir() {
        return Err(format!("不是文件夹：{}", root));
    }
    let mut files: Vec<PathBuf> = Vec::new();
    collect_html_files(&root_path, 0, &mut files);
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
                    t
                }
            } else if let Some(h) = &href {
                resolve_href(f, h)
            } else {
                None
            };

            if let Some(to) = target {
                if !to.starts_with(&root_path) {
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

        // 文本里直接写的 [[名称]]（还没转成 a 标签也计入）
        for caps in raw_wiki.captures_iter(&clean) {
            let m = caps.get(0).unwrap();
            let inner = caps.get(1).unwrap().as_str();
            let name = inner.split('#').next().unwrap_or("").trim().to_lowercase();
            if name.is_empty() {
                continue;
            }
            let t = by_stem
                .get(&name)
                .cloned()
                .or_else(|| by_stem.get(&(name.clone() + ".html")).cloned());
            if let Some(to) = t {
                if !to.starts_with(&root_path) {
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

#[derive(Serialize, Clone)]
struct SearchHit {
    path: String,
    name: String,
    kind: String,
    snippet: String,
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

#[tauri::command]
fn search_library(root: String, query: String) -> Result<Vec<SearchHit>, String> {
    let root_path = PathBuf::from(&root);
    if !root_path.is_dir() {
        return Err(format!("不是文件夹：{}", root));
    }
    let q = query.trim().to_lowercase();
    if q.is_empty() {
        return Ok(Vec::new());
    }
    let mut files: Vec<PathBuf> = Vec::new();
    collect_html_files(&root_path, 0, &mut files);
    files.sort();
    let mut hits: Vec<SearchHit> = Vec::new();
    for f in &files {
        if hits.len() >= 200 {
            break;
        }
        let path_str = f.to_string_lossy().to_string();
        let name = f
            .file_name()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_default();
        let name_low = name.to_lowercase();
        let stem = f
            .file_stem()
            .map(|s| s.to_string_lossy().to_lowercase())
            .unwrap_or_default();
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

#[derive(Serialize)]
struct TreeNode {
    name: String,
    path: String,
    is_dir: bool,
    children: Vec<TreeNode>,
}

const SKIP_DIRS: &[&str] = &["node_modules", "assets", "Assets"];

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
            let ext = path
                .extension()
                .and_then(|e| e.to_str())
                .unwrap_or("")
                .to_ascii_lowercase();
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

#[tauri::command]
fn list_tree(root: String) -> Result<Vec<TreeNode>, String> {
    let p = PathBuf::from(&root);
    if !p.is_dir() {
        return Err(format!("不是文件夹：{}", root));
    }
    Ok(collect_tree(&p, 0))
}

#[tauri::command]
fn read_text_file(path: String) -> Result<String, String> {
    let content = fs::read_to_string(&path).map_err(|e| format!("读取失败：{e}"))?;
    Ok(content.trim_start_matches('\u{feff}').to_string())
}

#[tauri::command]
fn write_text_file(path: String, content: String) -> Result<(), String> {
    let p = PathBuf::from(&path);
    let parent = p.parent().ok_or_else(|| "无效路径".to_string())?;
    if !parent.exists() {
        fs::create_dir_all(parent).map_err(|e| format!("创建目录失败：{e}"))?;
    }
    let fname = p.file_name().ok_or_else(|| "无效文件名".to_string())?.to_string_lossy().to_string();
    let tmp = parent.join(format!(".{}.{}.folio-tmp", fname, std::process::id()));
    fs::write(&tmp, content.as_bytes()).map_err(|e| format!("写入失败：{e}"))?;
    fs::rename(&tmp, &p).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        format!("保存失败：{e}")
    })?;
    Ok(())
}

#[tauri::command]
fn import_asset(doc_path: String, src_path: String) -> Result<String, String> {
    let doc = PathBuf::from(&doc_path);
    let dir = doc.parent().ok_or_else(|| "无效文档路径".to_string())?;
    let assets = dir.join("assets");
    fs::create_dir_all(&assets).map_err(|e| format!("创建 assets 目录失败：{e}"))?;

    let src = PathBuf::from(&src_path);
    if !src.is_file() {
        return Err(format!("找不到文件：{src_path}"));
    }
    let fname = src
        .file_name()
        .ok_or_else(|| "无效文件名".to_string())?
        .to_string_lossy()
        .to_string();

    let mut target = assets.join(&fname);
    if target.exists() {
        let same = match (fs::canonicalize(&src), fs::canonicalize(&target)) {
            (Ok(a), Ok(b)) => a == b,
            _ => false,
        };
        if !same {
            let stem = Path::new(&fname)
                .file_stem()
                .map(|s| s.to_string_lossy().to_string())
                .unwrap_or_else(|| "asset".to_string());
            let ext = Path::new(&fname)
                .extension()
                .map(|e| format!(".{}", e.to_string_lossy()))
                .unwrap_or_default();
            let mut i = 1;
            loop {
                let cand = assets.join(format!("{}-{}{}", stem, i, ext));
                if !cand.exists() {
                    target = cand;
                    break;
                }
                i += 1;
            }
        }
    }

    let same = match (fs::canonicalize(&src), fs::canonicalize(&target)) {
        (Ok(a), Ok(b)) => a == b,
        _ => false,
    };
    if !same {
        fs::copy(&src, &target).map_err(|e| format!("复制失败：{e}"))?;
    }

    let name = target
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_default();
    Ok(format!("assets/{}", name))
}

#[tauri::command]
fn read_file_data_url(path: String) -> Result<String, String> {
    let p = PathBuf::from(&path);
    let data = fs::read(&p).map_err(|e| format!("读取失败：{e}"))?;
    let mime = mime_guess::from_path(&p).first_or_octet_stream().to_string();
    let b64 = base64::engine::general_purpose::STANDARD.encode(&data);
    Ok(format!("data:{};base64,{}", mime, b64))
}

#[tauri::command]
fn create_folder(path: String) -> Result<(), String> {
    let p = PathBuf::from(&path);
    if p.exists() {
        return Err(format!("已经存在：{}", path));
    }
    fs::create_dir_all(&p).map_err(|e| format!("创建文件夹失败：{e}"))
}

#[tauri::command]
fn rename_path(from: String, to: String) -> Result<(), String> {
    let f = PathBuf::from(&from);
    let t = PathBuf::from(&to);
    if !f.exists() {
        return Err("原文件或文件夹不存在".to_string());
    }
    if f == t {
        return Ok(());
    }
    let same_lower = from.to_lowercase() == to.to_lowercase();
    if t.exists() && !same_lower {
        return Err(format!("已经存在同名文件或文件夹：{}", to));
    }
    if t.exists() && same_lower {
        // 仅大小写不同：借助临时名完成改名
        let fname = f
            .file_name()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_else(|| "item".to_string());
        let tmp = f.with_file_name(format!(".{}.folio-renaming", fname));
        fs::rename(&f, &tmp).map_err(|e| format!("重命名失败：{e}"))?;
        if let Err(e) = fs::rename(&tmp, &t) {
            let _ = fs::rename(&tmp, &f);
            return Err(format!("重命名失败：{e}"));
        }
        return Ok(());
    }
    fs::rename(&f, &t).map_err(|e| format!("重命名失败：{e}"))
}

#[tauri::command]
fn delete_path(path: String) -> Result<(), String> {
    let p = PathBuf::from(&path);
    if !p.exists() {
        return Ok(());
    }
    let meta = fs::symlink_metadata(&p).map_err(|e| format!("读取失败：{e}"))?;
    if meta.is_dir() {
        fs::remove_dir_all(&p).map_err(|e| format!("删除文件夹失败：{e}"))
    } else {
        fs::remove_file(&p).map_err(|e| format!("删除文件失败：{e}"))
    }
}

#[tauri::command]
fn open_local(path: String, reveal: bool) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        let mut cmd = std::process::Command::new("open");
        if reveal {
            cmd.arg("-R");
        }
        cmd.arg(&path);
        cmd.spawn().map(|_| ()).map_err(|e| format!("打开失败：{e}"))
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (path, reveal);
        Err("当前系统暂不支持".to_string())
    }
}

fn history_dir(doc_path: &str) -> PathBuf {
    use std::collections::hash_map::DefaultHasher;
    use std::hash::{Hash, Hasher};
    let mut h = DefaultHasher::new();
    doc_path.hash(&mut h);
    let home = std::env::var("HOME").unwrap_or_default();
    PathBuf::from(home)
        .join("Library/Application Support/com.folio.editor/history")
        .join(format!("{:x}", h.finish()))
}

#[derive(Serialize)]
struct SnapshotInfo {
    id: String,
    saved_at: u64,
    size: u64,
}

#[tauri::command]
fn save_snapshot(doc_path: String, html: String) -> Result<(), String> {
    let dir = history_dir(&doc_path);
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
    // 与最新一份内容相同就不重复存
    if let Some((_, latest)) = entries.first() {
        if let Ok(prev) = fs::read_to_string(latest) {
            if prev == html {
                return Ok(());
            }
        }
    }
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64;
    let path = dir.join(format!("{}.html", now));
    fs::write(&path, html.as_bytes()).map_err(|e| e.to_string())?;
    // 最多保留 40 份
    for (_, p) in entries.into_iter().skip(39) {
        let _ = fs::remove_file(p);
    }
    Ok(())
}

#[tauri::command]
fn list_snapshots(doc_path: String) -> Result<Vec<SnapshotInfo>, String> {
    let dir = history_dir(&doc_path);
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

#[tauri::command]
fn read_snapshot(doc_path: String, id: String) -> Result<String, String> {
    if !id.chars().all(|c| c.is_ascii_digit()) {
        return Err("无效的快照".to_string());
    }
    let p = history_dir(&doc_path).join(format!("{}.html", id));
    fs::read_to_string(&p).map_err(|e| format!("读取快照失败：{e}"))
}

#[tauri::command]
fn save_cli_library(root: String) -> Result<(), String> {
    let home = std::env::var("HOME").unwrap_or_default();
    let dir = PathBuf::from(home).join("Library/Application Support/com.folio.editor");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let p = dir.join("config.json");
    let mut map = fs::read_to_string(&p)
        .ok()
        .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
        .and_then(|v| v.as_object().cloned())
        .unwrap_or_default();
    if root.trim().is_empty() {
        map.remove("library");
    } else {
        map.insert("library".to_string(), serde_json::Value::String(root));
    }
    let text = serde_json::to_string_pretty(&serde_json::Value::Object(map)).map_err(|e| e.to_string())?;
    fs::write(&p, text).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn path_exists(path: String) -> bool {
    Path::new(&path).exists()
}

#[tauri::command]
fn home_dir() -> String {
    std::env::var("HOME").unwrap_or_default()
}

#[tauri::command]
fn is_selftest() -> bool {
    std::env::var("FOLIO_SELFTEST").is_ok()
}

#[tauri::command]
fn selftest_report(report: String) -> Result<(), String> {
    fs::write("/tmp/folio-selftest-report.json", report).map_err(|e| e.to_string())
}

#[tauri::command]
fn selftest_done() {
    std::thread::spawn(|| {
        std::thread::sleep(std::time::Duration::from_millis(600));
        std::process::exit(0);
    });
}

#[tauri::command]
fn selftest_setup() -> Result<String, String> {
    let root = PathBuf::from("/tmp/folio-selftest");
    let _ = fs::remove_dir_all(&root);
    fs::create_dir_all(root.join("assets")).map_err(|e| e.to_string())?;

    // 1x1 png
    let png = base64::engine::general_purpose::STANDARD
        .decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==")
        .map_err(|e| e.to_string())?;
    fs::write(root.join("assets/pic.png"), &png).map_err(|e| e.to_string())?;

    let src_dir = PathBuf::from("/tmp/folio-selftest-src");
    fs::create_dir_all(&src_dir).map_err(|e| e.to_string())?;
    fs::write(src_dir.join("中文 图片.png"), &png).map_err(|e| e.to_string())?;

    let sample = r#"<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<title>自测样例</title>
<style>body{font-family:sans-serif;max-width:640px;margin:24px auto}</style>
</head>
<body>
<h1>标题</h1>
<p id="p">你好 world</p>
<img id="pic" src="assets/pic.png" alt="pic">
</body>
</html>
"#;
    fs::write(root.join("sample.html"), sample).map_err(|e| e.to_string())?;
    Ok(root.to_string_lossy().to_string())
}

fn asset_response(request: &Request<Vec<u8>>) -> Response<Cow<'static, [u8]>> {
    let simple = |status: u16, body: Vec<u8>, mime: &str| -> Response<Cow<'static, [u8]>> {
        Response::builder()
            .status(status)
            .header("Content-Type", mime)
            .header("Access-Control-Allow-Origin", "*")
            .body(Cow::Owned(body))
            .unwrap()
    };

    let raw_path = request.uri().path().trim_start_matches('/');
    let decoded = match percent_decode_str(raw_path).decode_utf8() {
        Ok(p) => p.to_string(),
        Err(_) => return simple(400, b"bad path".to_vec(), "text/plain"),
    };
    let path = PathBuf::from(&decoded);
    let meta = match fs::metadata(&path) {
        Ok(m) if m.is_file() => m,
        _ => return simple(404, b"not found".to_vec(), "text/plain"),
    };
    let _ = meta;
    let data = match fs::read(&path) {
        Ok(d) => d,
        Err(_) => return simple(500, b"read error".to_vec(), "text/plain"),
    };
    let total = data.len();
    let mime = mime_guess::from_path(&path).first_or_octet_stream().to_string();

    if let Some(range) = request.headers().get("Range").and_then(|v| v.to_str().ok()) {
        if let Some(spec) = range.strip_prefix("bytes=") {
            let spec = spec.split(',').next().unwrap_or(spec).trim();
            if let Some((s, e)) = spec.split_once('-') {
                let (start, end) = if s.is_empty() {
                    let n: usize = e.parse().unwrap_or(0);
                    (total.saturating_sub(n), total.saturating_sub(1))
                } else {
                    let start: usize = s.parse().unwrap_or(0);
                    let end: usize = if e.is_empty() {
                        total.saturating_sub(1)
                    } else {
                        e.parse::<usize>().unwrap_or(total.saturating_sub(1)).min(total.saturating_sub(1))
                    };
                    (start, end)
                };
                if total > 0 && start <= end && end < total {
                    let chunk = data[start..=end].to_vec();
                    let resp = Response::builder()
                        .status(206)
                        .header("Content-Type", mime.as_str())
                        .header("Accept-Ranges", "bytes")
                        .header("Content-Range", format!("bytes {}-{}/{}", start, end, total))
                        .header("Content-Length", chunk.len().to_string())
                        .header("Access-Control-Allow-Origin", "*")
                        .body(Cow::Owned(chunk))
                        .unwrap();
                    return resp;
                }
            }
        }
    }

    Response::builder()
        .status(200)
        .header("Content-Type", mime.as_str())
        .header("Accept-Ranges", "bytes")
        .header("Content-Length", total.to_string())
        .header("Access-Control-Allow-Origin", "*")
        .body(Cow::Owned(data))
        .unwrap()
}

fn build_menu(app: &tauri::AppHandle) -> tauri::Result<tauri::menu::Menu<tauri::Wry>> {
    let app_menu = SubmenuBuilder::new(app, "Folio")
        .item(&PredefinedMenuItem::about(app, Some("关于 Folio"), None)?)
        .separator()
        .item(&MenuItemBuilder::with_id("settings", "设置…").accelerator("CmdOrCtrl+,").build(app)?)
        .separator()
        .item(&PredefinedMenuItem::services(app, Some("服务"))?)
        .separator()
        .item(&PredefinedMenuItem::hide(app, Some("隐藏 Folio"))?)
        .item(&PredefinedMenuItem::hide_others(app, Some("隐藏其他"))?)
        .item(&PredefinedMenuItem::show_all(app, Some("全部显示"))?)
        .separator()
        .item(&PredefinedMenuItem::quit(app, Some("退出 Folio"))?)
        .build()?;

    let file_menu = SubmenuBuilder::new(app, "文件")
        .item(&MenuItemBuilder::with_id("new", "新建文档").accelerator("CmdOrCtrl+N").build(app)?)
        .item(&MenuItemBuilder::with_id("open", "打开 HTML 文件…").accelerator("CmdOrCtrl+O").build(app)?)
        .item(&MenuItemBuilder::with_id("quick-switch", "快速切换文档…").accelerator("CmdOrCtrl+P").build(app)?)
        .separator()
        .item(&MenuItemBuilder::with_id("save", "保存").accelerator("CmdOrCtrl+S").build(app)?)
        .separator()
        .item(&MenuItemBuilder::with_id("close-tab", "关闭标签页").accelerator("CmdOrCtrl+W").build(app)?)
        .item(&MenuItemBuilder::with_id("close-window", "关闭窗口").accelerator("CmdOrCtrl+Shift+W").build(app)?)
        .build()?;

    let edit_menu = SubmenuBuilder::new(app, "编辑")
        .item(&PredefinedMenuItem::undo(app, Some("撤销"))?)
        .item(&PredefinedMenuItem::redo(app, Some("重做"))?)
        .separator()
        .item(&PredefinedMenuItem::cut(app, Some("剪切"))?)
        .item(&PredefinedMenuItem::copy(app, Some("复制"))?)
        .item(&PredefinedMenuItem::paste(app, Some("粘贴"))?)
        .item(&PredefinedMenuItem::select_all(app, Some("全选"))?)
        .separator()
        .item(&MenuItemBuilder::with_id("global-search", "全局搜索…").accelerator("CmdOrCtrl+Shift+F").build(app)?)
        .separator()
        .item(&MenuItemBuilder::with_id("bold", "加粗").accelerator("CmdOrCtrl+B").build(app)?)
        .item(&MenuItemBuilder::with_id("italic", "斜体").accelerator("CmdOrCtrl+I").build(app)?)
        .item(&MenuItemBuilder::with_id("underline", "下划线").accelerator("CmdOrCtrl+U").build(app)?)
        .build()?;

    let view_menu = SubmenuBuilder::new(app, "显示")
        .item(&MenuItemBuilder::with_id("mode-edit", "编辑").build(app)?)
        .item(&MenuItemBuilder::with_id("mode-preview", "预览").build(app)?)
        .item(&MenuItemBuilder::with_id("mode-source", "源码").build(app)?)
        .separator()
        .item(&MenuItemBuilder::with_id("toggle-outline", "大纲").accelerator("CmdOrCtrl+Shift+O").build(app)?)
        .item(&MenuItemBuilder::with_id("toggle-backlinks", "双链面板").accelerator("CmdOrCtrl+Shift+B").build(app)?)
        .separator()
        .item(&PredefinedMenuItem::fullscreen(app, Some("进入全屏"))?)
        .build()?;

    let window_menu = SubmenuBuilder::new(app, "窗口")
        .item(&PredefinedMenuItem::minimize(app, Some("最小化"))?)
        .item(&PredefinedMenuItem::maximize(app, Some("缩放"))?)
        .build()?;

    MenuBuilder::new(app)
        .items(&[&app_menu, &file_menu, &edit_menu, &view_menu, &window_menu])
        .build()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(PendingOpens(Mutex::new(Vec::new())))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .register_uri_scheme_protocol("folioasset", |_ctx, request| asset_response(&request))
        .setup(|app| {
            let menu = build_menu(&app.handle())?;
            app.set_menu(menu)?;
            Ok(())
        })
        .on_menu_event(|app, event| {
            let id = event.id().as_ref();
            if matches!(
                id,
                "new" | "open" | "save" | "close-tab" | "close-window" | "settings" | "quick-switch" | "global-search" | "toggle-outline" | "toggle-backlinks" | "bold" | "italic" | "underline" | "mode-edit" | "mode-preview" | "mode-source"
            ) {
                let _ = app.emit("folio-menu", id.to_string());
            }
        })
        .invoke_handler(tauri::generate_handler![
            list_tree,
            read_text_file,
            write_text_file,
            import_asset,
            path_exists,
            home_dir,
            is_selftest,
            selftest_report,
            selftest_done,
            selftest_setup,
            take_opened_files,
            read_file_data_url,
            scan_links,
            search_library,
            create_folder,
            delete_path,
            open_local,
            rename_path,
            save_snapshot,
            list_snapshots,
            read_snapshot,
            save_cli_library
        ])
        .build(tauri::generate_context!())
        .expect("error while running tauri application")
        .run(|app_handle, event| {
            #[cfg(target_os = "macos")]
            if let RunEvent::Opened { urls } = event {
                for url in urls {
                    if let Ok(path) = url.to_file_path() {
                        let s = path.to_string_lossy().to_string();
                        if let Some(state) = app_handle.try_state::<PendingOpens>() {
                            if let Ok(mut g) = state.0.lock() {
                                g.push(s.clone());
                            }
                        }
                        let _ = app_handle.emit("folio-open-file", s);
                    }
                }
            }
            #[cfg(not(target_os = "macos"))]
            let _ = (app_handle, event);
        });
}