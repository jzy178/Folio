// 由模板库与前端空白模板自动生成，保持与 Folio 内置模板一致
pub struct TemplateDef {
    pub id: &'static str,
    pub name: &'static str,
    pub desc: &'static str,
    pub html: &'static str,
}

pub const TEMPLATES: &[TemplateDef] = &[
    TemplateDef {
        id: r####"blank"####,
        name: r####"空白文档"####,
        desc: r####"一张干净的白纸，从零开始写"####,
        html: r####"<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>__FOLIO_TITLE__</title>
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
<h1>__FOLIO_TITLE__</h1>
<p></p>
</body>
</html>
"####,
    },
    TemplateDef {
        id: r####"daily"####,
        name: r####"每日笔记"####,
        desc: r####"日期、要事、随手记与收获"####,
        html: r####"<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>每日笔记</title>
<style>
  :root { --ink:#2b251d; --muted:#8c8172; --accent:#c05a2c; --accent-soft:#f9ebdf; --line:#ece4d7; --paper:#fffdf9; --bg:#f5f0e6; }
  * { box-sizing: border-box; }
  body { margin:0; padding:32px 20px 56px; background:var(--bg); color:var(--ink); font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Hiragino Sans GB",sans-serif; font-size:16px; line-height:1.85; }
  .page { max-width:760px; margin:0 auto; background:var(--paper); border-radius:20px; padding:46px 54px 50px; box-shadow:0 12px 32px rgba(120,90,50,.08); }
  .eyebrow { font-size:11px; letter-spacing:.18em; color:var(--accent); font-weight:700; margin:0 0 6px; }
  h1 { margin:0 0 10px; font-size:32px; line-height:1.3; letter-spacing:-.02em; }
  .meta { display:flex; flex-wrap:wrap; gap:8px 20px; color:var(--muted); font-size:13px; padding-bottom:16px; border-bottom:2px solid var(--accent-soft); margin-bottom:26px; }
  h2 { display:flex; align-items:center; gap:10px; font-size:19px; margin:30px 0 12px; }
  h2::before { content:""; width:4px; height:18px; border-radius:2px; background:var(--accent); }
  p { margin:8px 0; }
  ul { padding-left:22px; margin:8px 0; }
  li { margin:4px 0; }
  ul.check { list-style:none; padding:0; margin:8px 0; }
  ul.check li { display:flex; gap:10px; align-items:flex-start; padding:7px 0; border-bottom:1px dashed var(--line); }
  ul.check li::before { content:"☐"; color:var(--accent); font-size:17px; line-height:1.7; }
  blockquote { margin:10px 0; padding:12px 16px; background:var(--accent-soft); border-left:3px solid var(--accent); border-radius:0 10px 10px 0; color:#6f4a33; }
  .focus { margin-top:28px; padding:18px 20px; border-radius:14px; background:linear-gradient(135deg,#fff7ef,#fbeadf); border:1px solid #f2d8c6; }
  .focus .label { font-size:11px; letter-spacing:.12em; color:var(--accent); font-weight:700; margin-bottom:4px; }
  .tip { margin-top:32px; font-size:12px; color:var(--muted); }
  @media (max-width:640px){ .page{ padding:30px 24px; } h1{font-size:26px;} }
</style>
</head>
<body>
<article class="page">
  <p class="eyebrow">DAILY NOTE · 每日笔记</p>
  <h1>2026 年 12 月 30 日 · 星期三</h1>
  <div class="meta"><span>天气：晴</span><span>心情：平静</span><span>今日一句：慢慢来，比较快</span></div>

  <h2>今日要事</h2>
  <ul class="check">
    <li>最重要的一件事：把方案的第一版写出来</li>
    <li>约 15:00 和小伙伴对齐一下进度</li>
    <li>下班前整理好今天的待办</li>
  </ul>

  <h2>随手记</h2>
  <p>在这里记下今天遇到的灵感、想法，或者值得记住的小事。</p>
  <blockquote>想到什么就先写下来，不用急着判断有没有用。</blockquote>

  <h2>今日收获</h2>
  <ul>
    <li>学到的一个新方法或新观点</li>
    <li>做成的一件小事情</li>
    <li>明天想继续试的一件事</li>
  </ul>

  <div class="focus">
    <div class="label">明日最重要的一件事</div>
    <p>先把最重要的那件事做完，再打开消息列表。</p>
  </div>
  <p class="tip">提示：在 Folio 里直接点文字就能改，写好后按 ⌘S 保存。</p>
</article>
</body>
</html>"####,
    },
    TemplateDef {
        id: r####"meeting"####,
        name: r####"会议纪要"####,
        desc: r####"目标、结论、待办表格一页搞定"####,
        html: r####"<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>会议纪要</title>
<style>
  :root { --ink:#2b251d; --muted:#8c8172; --accent:#c05a2c; --accent-soft:#f9ebdf; --line:#ece4d7; --paper:#fffdf9; --bg:#f5f0e6; }
  * { box-sizing: border-box; }
  body { margin:0; padding:32px 20px 56px; background:var(--bg); color:var(--ink); font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Hiragino Sans GB",sans-serif; font-size:16px; line-height:1.85; }
  .page { max-width:780px; margin:0 auto; background:var(--paper); border-radius:20px; padding:46px 54px 50px; box-shadow:0 12px 32px rgba(120,90,50,.08); }
  .eyebrow { font-size:11px; letter-spacing:.18em; color:var(--accent); font-weight:700; margin:0 0 6px; }
  h1 { margin:0 0 20px; font-size:32px; line-height:1.3; letter-spacing:-.02em; }
  .details { display:grid; grid-template-columns:repeat(2, minmax(0,1fr)); gap:10px 16px; margin:0 0 26px; }
  .detail { background:#faf5ec; border:1px solid var(--line); border-radius:12px; padding:10px 14px; font-size:14px; }
  .detail b { display:block; font-size:11px; letter-spacing:.08em; color:var(--muted); font-weight:600; margin-bottom:2px; }
  h2 { display:flex; align-items:center; gap:10px; font-size:19px; margin:30px 0 12px; }
  h2::before { content:""; width:4px; height:18px; border-radius:2px; background:var(--accent); }
  p { margin:8px 0; }
  ol, ul { padding-left:22px; margin:8px 0; }
  li { margin:5px 0; }
  table { width:100%; border-collapse:collapse; margin:10px 0 4px; font-size:14.5px; }
  th { text-align:left; background:#f7efe4; color:#6f5b47; font-weight:600; }
  th, td { border-bottom:1px solid var(--line); padding:10px 12px; vertical-align:top; }
  .tag { display:inline-block; padding:1px 9px; border-radius:999px; background:var(--accent-soft); color:var(--accent); font-size:12px; font-weight:600; }
  .note { margin-top:26px; padding:16px 18px; border-radius:14px; background:linear-gradient(135deg,#fff7ef,#fbeadf); border:1px solid #f2d8c6; }
  .note .label { font-size:11px; letter-spacing:.12em; color:var(--accent); font-weight:700; margin-bottom:4px; }
  @media (max-width:640px){ .page{ padding:30px 24px; } h1{font-size:26px;} .details{grid-template-columns:1fr;} }
</style>
</head>
<body>
<article class="page">
  <p class="eyebrow">MEETING NOTES · 会议纪要</p>
  <h1>会议主题写这里</h1>

  <div class="details">
    <div class="detail"><b>时间</b>2026-12-30 14:00 — 15:00</div>
    <div class="detail"><b>地点</b>三楼小会议室 / 线上</div>
    <div class="detail"><b>主持</b>姓名</div>
    <div class="detail"><b>参会</b>姓名、姓名、姓名</div>
  </div>

  <h2>会议目标</h2>
  <p>用一句话说清楚今天要解决什么问题，或者要达成什么共识。</p>

  <h2>结论与决定</h2>
  <ol>
    <li>确定了什么方向或方案</li>
    <li>明确了谁的什么职责</li>
    <li>还有哪些事情需要在会后补充</li>
  </ol>

  <h2>待办事项</h2>
  <table>
    <thead><tr><th>事项</th><th>负责人</th><th>截止时间</th><th>状态</th></tr></thead>
    <tbody>
      <tr><td>整理需求清单</td><td>姓名</td><td>12-31</td><td><span class="tag">进行中</span></td></tr>
      <tr><td>确认接口方案</td><td>姓名</td><td>01-02</td><td><span class="tag">待开始</span></td></tr>
      <tr><td>同步会议纪要</td><td>姓名</td><td>今天</td><td><span class="tag">已完成</span></td></tr>
    </tbody>
  </table>

  <h2>待确认问题</h2>
  <ul>
    <li>需要确认的问题一</li>
    <li>需要确认的问题二</li>
  </ul>

  <div class="note">
    <div class="label">一句话纪要</div>
    <p>把会议最重要的结论用一句话写在最下面，方便之后回看。</p>
  </div>
</article>
</body>
</html>"####,
    },
    TemplateDef {
        id: r####"reading"####,
        name: r####"读书笔记"####,
        desc: r####"作者、评分、核心观点与金句"####,
        html: r####"<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>读书笔记</title>
<style>
  :root { --ink:#2b251d; --muted:#8c8172; --accent:#c05a2c; --accent-soft:#f9ebdf; --line:#ece4d7; --paper:#fffdf9; --bg:#f5f0e6; }
  * { box-sizing: border-box; }
  body { margin:0; padding:32px 20px 56px; background:var(--bg); color:var(--ink); font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Hiragino Sans GB",sans-serif; font-size:16px; line-height:1.85; }
  .page { max-width:760px; margin:0 auto; background:var(--paper); border-radius:20px; padding:46px 54px 50px; box-shadow:0 12px 32px rgba(120,90,50,.08); }
  .eyebrow { font-size:11px; letter-spacing:.18em; color:var(--accent); font-weight:700; margin:0 0 6px; }
  h1 { margin:0 0 18px; font-size:32px; line-height:1.3; letter-spacing:-.02em; }
  .book { display:grid; grid-template-columns:repeat(2, minmax(0,1fr)); gap:10px 16px; margin:0 0 26px; padding:16px 18px; background:#faf5ec; border:1px solid var(--line); border-radius:14px; font-size:14px; }
  .book b { display:block; font-size:11px; letter-spacing:.08em; color:var(--muted); font-weight:600; margin-bottom:2px; }
  .stars { color:#d98a3f; letter-spacing:3px; font-size:16px; }
  h2 { display:flex; align-items:center; gap:10px; font-size:19px; margin:30px 0 12px; }
  h2::before { content:""; width:4px; height:18px; border-radius:2px; background:var(--accent); }
  p { margin:8px 0; }
  ol, ul { padding-left:22px; margin:8px 0; }
  li { margin:6px 0; }
  .point { padding:10px 0; border-bottom:1px dashed var(--line); }
  .point strong { color:#8a4a28; }
  blockquote { margin:12px 0; padding:16px 20px; background:var(--accent-soft); border-left:3px solid var(--accent); border-radius:0 12px 12px 0; color:#6f4a33; font-size:16.5px; }
  blockquote p { margin:0; }
  .action { margin-top:28px; padding:18px 20px; border-radius:14px; background:linear-gradient(135deg,#fff7ef,#fbeadf); border:1px solid #f2d8c6; }
  .action .label { font-size:11px; letter-spacing:.12em; color:var(--accent); font-weight:700; margin-bottom:4px; }
  @media (max-width:640px){ .page{ padding:30px 24px; } h1{font-size:26px;} .book{grid-template-columns:1fr;} }
</style>
</head>
<body>
<article class="page">
  <p class="eyebrow">READING NOTES · 读书笔记</p>
  <h1>《书名写在这里》</h1>

  <div class="book">
    <div><b>作者</b>作者名字</div>
    <div><b>读完日期</b>2026-12-30</div>
    <div><b>评分</b><span class="stars">★★★★☆</span></div>
    <div><b>一句话总结</b>这本书最想告诉我的一件事</div>
  </div>

  <h2>为什么读这本书</h2>
  <p>写下翻开这本书的原因：想解决的问题、别人推荐的契机，或者单纯被书名吸引。</p>

  <h2>核心观点</h2>
  <div class="point"><strong>观点一：</strong>用自己的话复述第一个让你印象深刻的观点。</div>
  <div class="point"><strong>观点二：</strong>这个观点和我原来的认知有什么不同？</div>
  <div class="point"><strong>观点三：</strong>哪一个观点是我马上就能用上的？</div>

  <h2>金句摘录</h2>
  <blockquote><p>“把书里最打动你的一句话原样抄在这里，并记下页码。”</p></blockquote>

  <div class="action">
    <div class="label">读完以后我要做的一件事</div>
    <p>把书里的一个方法真正用起来，并写下具体的第一步。</p>
  </div>
</article>
</body>
</html>"####,
    },
    TemplateDef {
        id: r####"weekly"####,
        name: r####"周复盘"####,
        desc: r####"本周完成、亮点、教训与下周重点"####,
        html: r####"<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>周复盘</title>
<style>
  :root { --ink:#2b251d; --muted:#8c8172; --accent:#c05a2c; --accent-soft:#f9ebdf; --line:#ece4d7; --paper:#fffdf9; --bg:#f5f0e6; }
  * { box-sizing: border-box; }
  body { margin:0; padding:32px 20px 56px; background:var(--bg); color:var(--ink); font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Hiragino Sans GB",sans-serif; font-size:16px; line-height:1.85; }
  .page { max-width:780px; margin:0 auto; background:var(--paper); border-radius:20px; padding:46px 54px 50px; box-shadow:0 12px 32px rgba(120,90,50,.08); }
  .eyebrow { font-size:11px; letter-spacing:.18em; color:var(--accent); font-weight:700; margin:0 0 6px; }
  h1 { margin:0 0 12px; font-size:32px; line-height:1.3; letter-spacing:-.02em; }
  .pills { display:flex; flex-wrap:wrap; gap:8px; padding-bottom:18px; border-bottom:2px solid var(--accent-soft); margin-bottom:26px; }
  .pill { padding:3px 12px; border-radius:999px; background:var(--accent-soft); color:#8a4a28; font-size:12.5px; font-weight:600; }
  h2 { display:flex; align-items:center; gap:10px; font-size:19px; margin:30px 0 12px; }
  h2::before { content:""; width:4px; height:18px; border-radius:2px; background:var(--accent); }
  p { margin:8px 0; }
  ol, ul { padding-left:22px; margin:8px 0; }
  li { margin:5px 0; }
  .cards { display:grid; grid-template-columns:repeat(3, minmax(0,1fr)); gap:12px; margin:10px 0 4px; }
  .card { background:#faf5ec; border:1px solid var(--line); border-radius:14px; padding:14px 14px 12px; font-size:14px; line-height:1.7; }
  .card b { display:block; color:var(--accent); font-size:11px; letter-spacing:.1em; margin-bottom:4px; }
  .lesson { padding:14px 18px; background:#fbf3ea; border-radius:12px; border:1px dashed #e3c8b2; color:#6f4a33; }
  .summary { margin-top:28px; padding:18px 20px; border-radius:14px; background:linear-gradient(135deg,#fff7ef,#fbeadf); border:1px solid #f2d8c6; }
  .summary .label { font-size:11px; letter-spacing:.12em; color:var(--accent); font-weight:700; margin-bottom:4px; }
  @media (max-width:640px){ .page{ padding:30px 24px; } h1{font-size:26px;} .cards{grid-template-columns:1fr;} }
</style>
</head>
<body>
<article class="page">
  <p class="eyebrow">WEEKLY REVIEW · 周复盘</p>
  <h1>第 1 周复盘</h1>
  <div class="pills"><span class="pill">专注</span><span class="pill">推进</span><span class="pill">早睡</span></div>

  <h2>本周完成</h2>
  <ul>
    <li>完成的第一件事，顺手写上结果</li>
    <li>完成的第二件事</li>
    <li>完成但还可以更好的事</li>
  </ul>

  <h2>本周亮点</h2>
  <div class="cards">
    <div class="card"><b>做得好的</b>主动沟通，提前把问题摆到桌面上。</div>
    <div class="card"><b>有进步的</b>每天留出了不被打扰的专注时间。</div>
    <div class="card"><b>值得保持</b>睡前不刷手机，第二天状态明显更好。</div>
  </div>

  <h2>踩坑与教训</h2>
  <div class="lesson">这周卡在哪里？下次遇到类似情况，可以怎么处理？</div>

  <h2>下周重点</h2>
  <ol>
    <li>最重要的一件事</li>
    <li>第二件重要的事</li>
    <li>一件让自己开心的小事</li>
  </ol>

  <div class="summary">
    <div class="label">这一周的一句话</div>
    <p>如果只能用一句话总结这周，你会写什么？</p>
  </div>
</article>
</body>
</html>"####,
    },
    TemplateDef {
        id: r####"project"####,
        name: r####"项目计划"####,
        desc: r####"里程碑、任务表、风险与交付物"####,
        html: r####"<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>项目计划</title>
<style>
  :root { --ink:#2b251d; --muted:#8c8172; --accent:#c05a2c; --accent-soft:#f9ebdf; --line:#ece4d7; --paper:#fffdf9; --bg:#f5f0e6; }
  * { box-sizing: border-box; }
  body { margin:0; padding:32px 20px 56px; background:var(--bg); color:var(--ink); font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Hiragino Sans GB",sans-serif; font-size:16px; line-height:1.85; }
  .page { max-width:800px; margin:0 auto; background:var(--paper); border-radius:20px; padding:46px 54px 50px; box-shadow:0 12px 32px rgba(120,90,50,.08); }
  .eyebrow { font-size:11px; letter-spacing:.18em; color:var(--accent); font-weight:700; margin:0 0 6px; }
  h1 { margin:0 0 18px; font-size:32px; line-height:1.3; letter-spacing:-.02em; }
  .meta { display:grid; grid-template-columns:repeat(4, minmax(0,1fr)); gap:10px; margin:0 0 26px; }
  .meta div { background:#faf5ec; border:1px solid var(--line); border-radius:12px; padding:10px 12px; font-size:13.5px; }
  .meta b { display:block; font-size:10.5px; letter-spacing:.08em; color:var(--muted); font-weight:600; margin-bottom:2px; }
  h2 { display:flex; align-items:center; gap:10px; font-size:19px; margin:30px 0 12px; }
  h2::before { content:""; width:4px; height:18px; border-radius:2px; background:var(--accent); }
  p { margin:8px 0; }
  ul, ol { padding-left:22px; margin:8px 0; }
  li { margin:5px 0; }
  .timeline { list-style:none; padding:0; margin:12px 0 4px; }
  .timeline li { position:relative; padding:0 0 18px 26px; border-left:2px solid var(--accent-soft); margin:0 0 0 6px; }
  .timeline li:last-child { border-left-color:transparent; padding-bottom:0; }
  .timeline li::before { content:""; position:absolute; left:-7px; top:7px; width:12px; height:12px; border-radius:50%; background:var(--accent); box-shadow:0 0 0 3px var(--paper); }
  .timeline .when { display:block; font-size:11.5px; letter-spacing:.06em; color:var(--accent); font-weight:700; }
  table { width:100%; border-collapse:collapse; margin:10px 0 4px; font-size:14.5px; }
  th { text-align:left; background:#f7efe4; color:#6f5b47; font-weight:600; }
  th, td { border-bottom:1px solid var(--line); padding:10px 12px; vertical-align:top; }
  .tag { display:inline-block; padding:1px 9px; border-radius:999px; background:var(--accent-soft); color:var(--accent); font-size:12px; font-weight:600; }
  .note { margin-top:26px; padding:16px 18px; border-radius:14px; background:linear-gradient(135deg,#fff7ef,#fbeadf); border:1px solid #f2d8c6; }
  .note .label { font-size:11px; letter-spacing:.12em; color:var(--accent); font-weight:700; margin-bottom:4px; }
  @media (max-width:640px){ .page{ padding:30px 24px; } h1{font-size:26px;} .meta{grid-template-columns:repeat(2,1fr);} }
</style>
</head>
<body>
<article class="page">
  <p class="eyebrow">PROJECT BRIEF · 项目计划</p>
  <h1>项目名称写这里</h1>

  <div class="meta">
    <div><b>负责人</b>姓名</div>
    <div><b>周期</b>01-01 — 01-31</div>
    <div><b>状态</b><span class="tag">进行中</span></div>
    <div><b>优先级</b>P1</div>
  </div>

  <h2>背景与目标</h2>
  <p>为什么要做这件事？希望达到什么样的结果？用两三句话讲清楚。</p>

  <h2>里程碑</h2>
  <ul class="timeline">
    <li><span class="when">W1 · 01-03</span>完成需求梳理和方案评审</li>
    <li><span class="when">W2 · 01-10</span>完成核心功能开发与自测</li>
    <li><span class="when">W3 · 01-17</span>试运行并收集反馈</li>
    <li><span class="when">W4 · 01-24</span>正式交付与复盘</li>
  </ul>

  <h2>任务拆解</h2>
  <table>
    <thead><tr><th>任务</th><th>负责人</th><th>截止时间</th><th>状态</th></tr></thead>
    <tbody>
      <tr><td>任务一</td><td>姓名</td><td>01-05</td><td><span class="tag">进行中</span></td></tr>
      <tr><td>任务二</td><td>姓名</td><td>01-10</td><td><span class="tag">待开始</span></td></tr>
      <tr><td>任务三</td><td>姓名</td><td>01-17</td><td><span class="tag">待开始</span></td></tr>
    </tbody>
  </table>

  <h2>风险与预案</h2>
  <table>
    <thead><tr><th>可能的风险</th><th>应对办法</th></tr></thead>
    <tbody>
      <tr><td>进度延期</td><td>提前拆分任务，必要时砍掉非核心范围</td></tr>
      <tr><td>需求变更</td><td>变更先记录下来，统一排期评审</td></tr>
    </tbody>
  </table>

  <div class="note">
    <div class="label">最终交付物</div>
    <p>写清楚这个项目结束时，要交出去的具体成果是什么。</p>
  </div>
</article>
</body>
</html>"####,
    },
];
