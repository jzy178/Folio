export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function newDocTemplate(title: string): string {
  const t = escapeHtml(title || '未命名');
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${t}</title>
<style>
  :root { color-scheme: light; }
  body {
    max-width: 720px;
    margin: 48px auto;
    padding: 0 24px 64px;
    font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Helvetica Neue", sans-serif;
    font-size: 16px;
    line-height: 1.85;
    color: #24292f;
    background: #ffffff;
    word-wrap: break-word;
  }
  h1, h2, h3, h4 { line-height: 1.35; margin: 1.4em 0 0.6em; }
  h1 { font-size: 2em; border-bottom: 1px solid #e5e7eb; padding-bottom: 0.3em; }
  h2 { font-size: 1.5em; }
  h3 { font-size: 1.25em; }
  p { margin: 0.8em 0; }
  a { color: #0969da; }
  img, video { max-width: 100%; height: auto; border-radius: 8px; }
  blockquote {
    margin: 1em 0;
    padding: 0.4em 1em;
    border-left: 4px solid #d0d7de;
    color: #57606a;
    background: #f6f8fa;
  }
  pre {
    background: #f6f8fa;
    padding: 12px 16px;
    border-radius: 8px;
    overflow-x: auto;
    line-height: 1.5;
  }
  code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 0.92em; }
  table { border-collapse: collapse; margin: 1em 0; }
  th, td { border: 1px solid #d0d7de; padding: 6px 12px; }
  th { background: #f6f8fa; }
  hr { border: none; border-top: 1px solid #e5e7eb; margin: 2em 0; }
</style>
</head>
<body>
<h1>${t}</h1>
<p></p>
</body>
</html>
`;
}