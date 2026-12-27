#!/usr/bin/env python3
"""Draw results.json as the README's GIF, stills and MP4, in the ClarifyPrompt brand.

    python3 evals/with-vs-without/render.py     # needs: pip install playwright, ffmpeg

The brand type is JetBrains Mono and Instrument Sans (both SIL OFL). Point
BRAND_FONTS at a folder holding jetbrains-mono-variable.woff2 and
instrument-sans-variable.woff2 to use them; system fonts stand in otherwise.

The GIF opens on a scoreboard (totals over every run), then walks through each
category using the first run recorded for it (fixed in advance, not picked).
Replies are excerpted, never rewritten. Frame 0 is the scoreboard, so a preview
that does not animate still shows the result.
"""
import base64
import csv
import json
import os
import random
import re
import subprocess
import sys
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
REPO = HERE.parent.parent
OUT = REPO / "docs" / "screenshots"
W, H = 880, 1010
FPS, BOARD, PAGE = 8, 5.0, 6.5

# ClarifyPrompt palette: slate and dim are what is unresolved, cyan what is resolved.
THEMES = {
    "dark": dict(bg="#0A0E14", card="#0F141C", hair="#232C3A", ink="#E8EEF5", dim="#8B98A8", slate="#4A5A70",
                 cyan="#3FD9F6", bright="#7EEAFF", onCyan="#04141F", fail="#F2777F",
                 cyanTint="rgba(63,217,246,.13)", failTint="rgba(242,119,127,.15)"),
    "light": dict(bg="#F6F8FB", card="#FFFFFF", hair="#E2E5E9", ink="#0A0E14", dim="#5C6470", slate="#9AA6B6",
                  cyan="#0891B2", bright="#22C3E6", onCyan="#FFFFFF", fail="#C2363F",
                  cyanTint="rgba(8,145,178,.11)", failTint="rgba(194,54,63,.10)"),
}

data = json.loads((HERE / "results.json").read_text())
ORDER = [s for s in ("project-rules", "current-version", "blog-summary", "spreadsheet") if s in data["scenarios"]]
TITLES = {"project-rules": "Code", "current-version": "Image prompt",
          "blog-summary": "Blog summary", "spreadsheet": "Spreadsheet"}
PROVIDER = f'{data["provider"]["name"]}, {data["provider"]["runsOn"]}'
MODELS = ", ".join(m["id"] for m in data["models"])
VERSION = data["clarifyPromptVersion"]


def esc(s):
    return str(s).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def cut(s, n):
    return s if len(s) <= n else s[: n - 1] + "…"


def step(at, html, cls="", tag="div"):
    return f'<{tag} class="step {cls}" data-at="{at:.2f}">{html}</{tag}>'


def totals(scn, side):
    runs = scn["runs"]
    return sum(sum(r[side]["passed"].values()) for r in runs), len(runs) * len(scn["checks"])


def tone(n, total):
    return "ok" if n >= 0.75 * total else ("no" if n <= 0.25 * total else "mid")


# --- what each category's output looks like --------------------------------------

def code_panel(reply, good, rows=12, width=54):
    """Real lines of the first code block, the ones the checks look at first."""
    block = re.search(r"```[^\n]*\n(.*?)```", reply, re.S)
    lines = (block.group(1) if block else reply).splitlines()
    code = [i for i, l in enumerate(lines) if not l.lstrip().startswith(("#", "//", "*", "/*"))]
    wanted = [r"^\s*(import |export |def |function )", r"\b(throw|raise)\b|print\(|console\.|log\.info",
              r"\b\d+\.\d\d?\b", r"AppError|[Cc]ents\b"]
    keep = set()

    def height(picked):
        order = sorted(picked)
        return len(order) + sum(1 for x, y in zip(order, order[1:]) if y != x + 1)

    for pattern in wanted:
        for i in code:
            if re.search(pattern, lines[i]) and height(keep | {i}) <= rows:
                keep.add(i)
    shown, last = [], None
    for i in sorted(keep):
        if last is not None and i != last + 1:
            shown.append("…")
        text = lines[i].rstrip()
        indent = len(text) - len(text.lstrip())
        shown.append(cut(" " * (indent // 2) + text.lstrip(), width))
        last = i
    mark = (r"(AppError|log\.info|\b\w*[Cc]ents\b|^export\b)" if good
            else r"(\b\d+\.\d+\b|\bprint\b|console\.log|\bdef\b|new Error)")
    html = "".join(step(0.8 + i * 0.14, re.sub(mark, rf'<b class="{"g" if good else "r"}">\1</b>', esc(l)) or "&nbsp;")
                   for i, l in enumerate(shown))
    return f'<div class="panel dark mono">{html}</div>'


def prompt_panel(reply, good):
    lines = [l.strip() for l in reply.splitlines() if l.strip()]
    start = next((i for i, l in enumerate(lines) if re.search(r"--(v|version|ar)\b", l)), 0)
    text = "\n".join(lines[max(0, start - 2): start + 3])
    html = re.sub(r"(--(?:v|version)\s+[\d.]+)", rf'<b class="{"g" if good else "r"}">\1</b>', esc(cut(text, 620)))
    return f'<div class="panel paper">{step(0.8, html)}</div>'


def prose(text):
    return re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", esc(text))


def text_panel(reply):
    return f'<div class="panel paper">{step(0.8, prose(cut(reply.strip(), 700)))}</div>'


def summary_panel(reply, good):
    count = len([w for w in reply.split() if re.search(r"\w", w)])
    body = prose(cut(reply.strip(), 760))
    if good:
        body = re.sub(r"(Bottom line:|\b19 hours\b)", r'<b class="g">\1</b>', body, flags=re.I)
    label = f'<div class="count {"ok" if count <= 80 else "no"}">{count} words</div>'
    return f'<div class="panel paper">{step(0.6, label)}{step(0.9, body)}</div>'


def table_of(reply):
    block = re.search(r"```csv[^\n]*\n(.*?)```", reply, re.S | re.I)
    if block:
        return [r for r in csv.reader(block.group(1).strip().splitlines(), skipinitialspace=True) if r]
    lines = []
    for line in reply.splitlines():
        if line.strip().startswith("|"):
            lines.append(line)
        elif lines:
            break
    return [[c.strip(" *`") for c in l.strip().strip("|").split("|")]
            for l in lines if not re.fullmatch(r"[\s|:\-]+", l)]


def sheet_panel(reply, good):
    rows = table_of(reply)
    if len(rows) < 2:
        return text_panel(reply)
    if len(rows) > 8:
        rows = rows[:6] + [["…"]] + rows[-1:]
    width = max(len(r) for r in rows)
    pick = list(range(width)) if width <= 5 else [0, 1, 2, None, width - 1]
    html = ""
    for n, row in enumerate(rows):
        cells = ""
        for col in pick:
            value = "…" if col is None else (row[col] if col < len(row) else "")
            cls = "f" if value.startswith("=") else ("bad" if "$" in value else "")
            cells += f'<td class="{cls}">{esc(cut(value, 15))}</td>'
        html += step(0.8 + n * 0.17, cells, "head" if n == 0 else "", "tr")
    return f'<div class="panel paper sheet"><table>{html}</table></div>'


PANELS = {"project-rules": code_panel, "current-version": prompt_panel,
          "blog-summary": summary_panel, "spreadsheet": sheet_panel}


# --- brand pieces ----------------------------------------------------------------

def logo(theme, height):
    svg = (REPO / "docs" / "brand" / f"clarifyprompt-logo-horizontal-{theme}.svg").read_bytes()
    src = "data:image/svg+xml;base64," + base64.b64encode(svg).decode()
    return f'<img alt="clarifyprompt-mcp" src="{src}" style="height:{height}px">'


def aperture():
    """Loose dots (raw intent) converge into a point and leave as an exact grid."""
    rnd = random.Random(7)
    fx, fy = 196, 90
    out = ['<svg class="field" viewBox="0 0 370 180" width="370" height="180">',
           '<defs><radialGradient id="glow"><stop offset="0" class="s-bright" stop-opacity=".55"/>'
           '<stop offset="1" class="s-bright" stop-opacity="0"/></radialGradient></defs>']
    loose = [(8 + 112 * rnd.random() ** 0.8, 16 + 148 * rnd.random()) for _ in range(90)]
    for i, (x, y) in enumerate(loose):
        out.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{0.8 + rnd.random() * 1.8:.1f}" class="f-slate" opacity="{0.35 + rnd.random() * 0.6:.2f}"/>')
    for n, (x, y) in enumerate(rnd.sample(loose, 16)):
        ty = fy + (y - fy) * 0.08
        out.append(f'<path id="in{n}" d="M{x:.1f} {y:.1f} Q{x + (fx - x) * 0.55:.1f} {y + (ty - y) * 0.15:.1f} {fx - 6} {ty:.1f}" class="thread"/>')
    out.append(f'<circle cx="{fx}" cy="{fy}" r="44" fill="url(#glow)"/>')
    for r in range(7):
        for c in range(8):
            x, y = 240 + c * 17, 39 + r * 17
            fade = (0.35 + 0.65 * (1 - abs(r - 3) / 3)) * (1 - 0.5 * c / 7)
            out.append(f'<circle cx="{x}" cy="{y}" r="{2.2 if r in (1, 3, 5) else 1.5}" class="f-cyan" opacity="{fade:.2f}"/>')
    # the Focus C ring (logo kit geometry), open towards the compiled side
    k = 1.45
    out.append(f'<path transform="translate({fx - 32 * k} {fy - 32 * k}) scale({k})" d="M45.44 18.56 A19 19 0 1 0 45.44 45.44" class="ring"/>')
    out.append(f'<rect x="{fx - 8}" y="{fy - 8}" width="16" height="16" rx="2" class="f-cyan"/>'
               f'<rect x="{fx - 4.5}" y="{fy - 4.5}" width="9" height="9" rx="1" fill="#fff" opacity=".9"/>')
    # packets: in along a thread, then out along a grid row
    for k in range(9):
        out.append(f'<circle class="pkt" r="2.6" data-path="in{k}" data-phase="{k / 9:.3f}"/>')
    out.append('</svg>')
    return "".join(out)


# --- pages -----------------------------------------------------------------------

def knows(sid, scn):
    """What only the ClarifyPrompt side had to work with."""
    if sid == "project-rules":
        return "the project's CLAUDE.md", [l for l in data["projectFiles"]["CLAUDE.md"].splitlines() if l.startswith("- ")]
    if "savedFacts" in scn:
        return "facts saved once with memory_remember", [f'- user {f["predicate"]} {f["object"]}' for f in scn["savedFacts"]]
    platform = scn["toolCall"]["arguments"]["platform"]
    return "its own dated notes on the platform", [f'- tool argument platform: "{platform}"',
                                                   "- its built-in notes for that platform, checked against the vendor's docs"]


def receives(sid, scn, run):
    """(plain chat, ClarifyPrompt): what goes to the model that writes the reply."""
    extra = ["", "+ the blog post, unchanged"] if scn.get("attachment") else []
    plain = "<br>".join([esc(scn["request"])] + extra)
    if sid == "current-version":
        sent = "\n".join(m["content"] for call in run["clarifyprompt"]["modelCalls"] for m in call)
        rows = [l.strip() for l in sent.splitlines() if re.search(r"--v\b|\bV8|8\.2", l)][:5]
    else:
        rows = [l.strip() for l in run["clarifyprompt"]["compiledPrompt"].splitlines() if l.strip()]
        limit = 4 if extra else 6
        rows = rows[:limit] + (["…"] if len(rows) > limit else [])
    right = "".join(f"<div>{esc(cut(l, 250 if len(rows) == 1 else 54))}</div>" for l in rows + extra[1:])
    return plain, right or "your words and the platform notes"


def column(sid, scn, run, side, got):
    good = side == "clarifyprompt"
    checks = ""
    for i, check in enumerate(scn["checks"]):
        ok = run[side]["passed"][check["id"]]
        checks += step(3.0 + i * 0.3, f'<i>{"✓" if ok else "✗"}</i>{esc(check["label"])}', f'chk pop {"ok" if ok else "no"}')
    n, total = sum(run[side]["passed"].values()), len(scn["checks"])
    if not good:
        label = "Model receives: your words"
    elif sid == "current-version":
        label = "ClarifyPrompt's notes to the model"
    else:
        args = ", ".join(k for k in scn["toolCall"]["arguments"] if k in ("prompt", "cwd"))
        label = f"Model receives: optimize_prompt({args})"
    return f"""<div class="col {"b" if good else "a"}">
  <div class="fig">{"fig. 02 · compiled" if good else "fig. 01 · raw intent"}</div>
  <h2>{"Through ClarifyPrompt" if good else "Sent straight to chat"}</h2>
  <div class="tag">{label}</div>
  {step(0.3, got, "got mono")}
  <div class="tag">What you get back</div>
  {PANELS[sid](run[side]["reply"], good)}
  <div class="checks">{checks}</div>
  {step(4.6, f"{n}<span>/{total}</span>", f"score pop {tone(n, total)}")}
</div>"""


def header(theme, active):
    names = ["Scoreboard"] + [TITLES[s] for s in ORDER]
    tabs = "".join(f'<span class="{"on" if i == active else ""}">{n}</span>' for i, n in enumerate(names))
    return f'<div class="top">{logo(theme, 32)}<div class="tabs">{tabs}</div></div>'


def score_cell(n, total):
    return (f'<div class="cell {tone(n, total)}"><div class="num">{n}<span>/{total}</span></div>'
            f'<div class="bar"><div style="width:{100 * n / total:.0f}%"></div></div></div>')


def board(theme):
    rows, sums = "", {"direct": [0, 0], "clarifyprompt": [0, 0]}
    for place, sid in enumerate(ORDER):
        scn = data["scenarios"][sid]
        cells = ""
        for side in ("direct", "clarifyprompt"):
            n, total = totals(scn, side)
            sums[side][0] += n
            sums[side][1] += total
            cells += score_cell(n, total)
        rows += (f'<div class="row" style="top:{300 + place * 82}px"><div class="what"><b>{TITLES[sid]}</b>'
                 f'<span class="mono">“{esc(scn["request"])}”</span></div>{cells}</div>')
    total_row = (f'<div class="row total" style="top:{300 + len(ORDER) * 82}px"><div class="what"><b>All checks</b></div>'
                 f'{score_cell(*sums["direct"])}{score_cell(*sums["clarifyprompt"])}</div>')
    runs = len(data["scenarios"][ORDER[0]]["runs"])
    every = [r for sid in ORDER for r in data["scenarios"][sid]["runs"]]
    calls = sorted({len(r["clarifyprompt"]["modelCalls"]) for r in every})
    own = str(calls[0]) if len(calls) == 1 else f"{calls[0]} to {calls[-1]}"
    return f"""<section class="page">
  <div class="top">{logo(theme, 40)}<div class="by">by LumaByte · Apache-2.0</div></div>
  {aperture()}
  <h1>Vague in,<br>exact out.</h1>
  <p class="sub">Same request, same model: sent straight to chat,<br>and through ClarifyPrompt first. Checks passed, over {runs} runs each.</p>
  <div class="row heads"><div class="what"></div><div class="cell"><em>fig. 01</em>Sent straight to chat</div><div class="cell"><em>fig. 02</em>Through ClarifyPrompt</div></div>
  {rows}{total_row}
  <div class="meta"><b>models</b>{esc(MODELS)}<br><b>provider</b>{esc(PROVIDER)}<br>
  <b>settings</b>identical on both sides, no system prompt<br>
  <b>difference</b>only ClarifyPrompt reads your project rules and saved facts<br>
  <b>the price</b>{own} extra model calls before the answer</div>
  <div class="ask mono"><span class="cmd">npx -y clarifyprompt-mcp</span><span>★ github.com/LumabyteCo/clarifyprompt-mcp</span></div>
  <footer>{data["date"]} · ClarifyPrompt {VERSION} · every input, reply and check: evals/with-vs-without/</footer>
</section>"""


def page(theme, index, sid):
    scn = data["scenarios"][sid]
    run = scn["runs"][0]
    title, lines = knows(sid, scn)
    plain, compiled = receives(sid, scn, run)
    (d, total), (c, _) = totals(scn, "direct"), totals(scn, "clarifyprompt")
    return f"""<section class="page">{header(theme, index)}
  <div class="req mono"><em>you type</em>{esc(scn["request"])}</div>
  <div class="inputs">
    <div class="box run">
      <div class="tag">Same on both sides</div>
      <div><b>Model</b>{esc(run["model"])}</div>
      <div><b>Provider</b>{esc(PROVIDER)}</div>
      <div><b>Settings</b>defaults, no system prompt</div>
    </div>
    <div class="box knows">
      <div class="tag">Only ClarifyPrompt has: {esc(title)}</div>
      <div class="mono">{"".join(f"<div>{esc(l)}</div>" for l in lines)}</div>
    </div>
  </div>
  {column(sid, scn, run, "direct", plain)}
  {column(sid, scn, run, "clarifyprompt", compiled)}
  <footer>{esc(run["model"])}, run {run["run"]} shown · all {len(scn["runs"])} runs: {d}/{total} vs {c}/{total} · {data["date"]} · by LumaByte</footer>
</section>"""


def font_css():
    folder = os.environ.get("BRAND_FONTS")
    faces = ""
    for family, name in (("JBM", "jetbrains-mono-variable.woff2"), ("IS", "instrument-sans-variable.woff2")):
        path = Path(folder or "/nonexistent") / name
        if path.is_file():
            faces += (f"@font-face{{font-family:{family};font-weight:100 900;"
                      f"src:url(data:font/woff2;base64,{base64.b64encode(path.read_bytes()).decode()})}}")
        else:
            print(f"note: {name} not found (set BRAND_FONTS); using a system font", file=sys.stderr)
    return faces


MONO = 'JBM,"SF Mono",Menlo,Consolas,monospace'
CSS = """
*{box-sizing:border-box;margin:0;padding:0}
body{width:880px;height:1010px;overflow:hidden;background:var(--bg);color:var(--ink);font-family:IS,-apple-system,"Helvetica Neue",Arial,sans-serif}
.mono{font-family:MONO}
.page{position:absolute;inset:0;display:none}
.top{position:absolute;top:18px;left:24px;right:24px;display:flex;justify-content:space-between;align-items:center}
.top img{display:block}
.by{font:400 12px MONO;color:var(--dim)}
.tabs{display:flex;gap:6px}
.tabs span{font:500 11.5px MONO;color:var(--dim);padding:5px 10px;border-radius:999px;border:1px solid var(--hair);background:var(--card)}
.tabs span.on{background:var(--cyan);border-color:var(--cyan);color:var(--onCyan);font-weight:700}
h1{position:absolute;top:84px;left:24px;font-size:58px;font-weight:600;letter-spacing:-.028em;line-height:1.06}
.sub{position:absolute;top:218px;left:24px;font-size:16.5px;line-height:24px;color:var(--dim)}
.field{position:absolute;top:70px;right:24px}
.s-bright{stop-color:var(--bright)}.f-slate{fill:var(--slate)}.f-cyan{fill:var(--cyan)}
.thread{fill:none;stroke:var(--slate);stroke-width:.7;opacity:.55}
.pkt{fill:var(--bright)}.ring{fill:none;stroke:var(--ink);stroke-width:6.5;stroke-linecap:round}
.row{position:absolute;left:24px;right:24px;display:flex;align-items:center;height:82px;border-top:1px solid var(--hair)}
.row.heads{top:264px;height:36px;border:0;font-weight:600;font-size:15px;color:var(--dim)}
.row.total{height:90px;border-top:1.5px solid var(--slate);border-bottom:1.5px solid var(--slate)}
.heads .cell:nth-child(3){color:var(--cyan)}
.heads em{font:500 10.5px MONO;font-style:normal;margin-right:8px;opacity:.8}
.what{width:292px;font-size:21px;font-weight:600}.what b{font-weight:600}
.what span{display:block;font-size:10px;font-weight:400;line-height:14px;color:var(--dim);margin-top:4px}
.cell{width:270px;text-align:center}
.num{font:800 38px MONO;line-height:44px;letter-spacing:-.03em}.num span{font-size:18px;font-weight:500;opacity:.55}
.total .num{font-size:50px;line-height:56px}.total .num span{font-size:22px}
.total .what{font-size:24px}
.bar{height:6px;margin:4px 52px 0;background:var(--hair);border-radius:3px;overflow:hidden}.bar div{height:100%}
.cell.ok .num{color:var(--cyan)}.cell.no .num{color:var(--dim)}.cell.mid .num{color:var(--ink)}
.cell.ok .bar div{background:var(--cyan)}.cell.no .bar div{background:var(--slate)}.cell.mid .bar div{background:var(--ink)}
.meta{position:absolute;left:24px;right:24px;top:740px;font:400 12px MONO;line-height:27px;color:var(--ink);background:var(--card);border:1px solid var(--hair);border-radius:12px;padding:12px 18px}
.meta b{display:inline-block;width:112px;color:var(--dim);font-weight:500}
.ask{position:absolute;left:24px;right:24px;top:916px;display:flex;justify-content:space-between;align-items:center;font-size:13px;color:var(--ink)}
.cmd{color:var(--cyan);border:1px solid var(--cyan);border-radius:8px;padding:9px 14px;font-weight:700;background:var(--cyanTint)}
.req{position:absolute;top:66px;left:20px;right:20px;font-size:14px;padding:11px 16px;background:var(--card);border:1px solid var(--cyan);border-radius:10px}
.req em{font:500 10.5px MONO;font-style:normal;text-transform:uppercase;letter-spacing:.08em;color:var(--cyan);margin-right:14px}
.inputs{position:absolute;top:118px;left:20px;right:20px;height:110px;display:flex;gap:12px}
.box{background:var(--card);border:1px solid var(--hair);border-radius:12px;padding:8px 12px;overflow:hidden;white-space:nowrap}
.tag{font:600 10px MONO;text-transform:uppercase;letter-spacing:.07em;color:var(--dim);margin:6px 0 6px;white-space:nowrap;overflow:hidden}
.box .tag{margin:0 0 6px}
.run{width:262px;font-size:12px;line-height:21px}.run b{display:inline-block;width:60px;color:var(--dim);font-weight:500}
.knows{flex:1;font-size:9.4px;line-height:13.2px;white-space:normal}.knows .mono div{padding-left:10px;text-indent:-10px}
.col{position:absolute;top:240px;width:414px}.col.a{left:20px}.col.b{left:446px}
.fig{font:500 10.5px MONO;letter-spacing:.08em;text-transform:uppercase;text-align:center;color:var(--dim)}
.b .fig{color:var(--cyan)}
h2{font-size:20px;font-weight:600;text-align:center;height:28px;line-height:26px}.a h2{color:var(--dim)}
.got{height:122px;border-radius:12px;padding:9px 12px;font-size:10.5px;line-height:17px;overflow:hidden}
.a .got{background:var(--card);border:1px dashed var(--slate);color:var(--dim)}
.b .got{background:var(--cyanTint);border:1px solid var(--cyan)}
.panel{height:262px;border-radius:12px;padding:11px 13px;overflow:hidden;background:var(--card);border:1px solid var(--hair)}
.b .panel{border-color:var(--slate)}
.dark{font-size:11px;line-height:20px;white-space:pre}
.paper{font-size:13px;line-height:19px;white-space:pre-wrap;word-break:break-word}
.paper.sheet{padding:8px;white-space:normal}
b.r{color:var(--fail);background:var(--failTint);border-radius:3px}b.g{color:var(--cyan);background:var(--cyanTint);border-radius:3px}
.count{display:inline-block;font:700 12px MONO;padding:2px 9px;border-radius:10px;margin-bottom:6px}
.count.ok{background:var(--cyanTint);color:var(--cyan)}.count.no{background:var(--failTint);color:var(--fail)}
table{border-collapse:collapse;width:100%;font-size:10px;font-family:MONO;white-space:nowrap}
td{border:1px solid var(--hair);padding:5px 4px}tr.head td{background:var(--hair);font-weight:700}
td.f{background:var(--cyanTint);color:var(--cyan);font-weight:700}td.bad{background:var(--failTint);color:var(--fail)}
.checks{margin-top:12px;height:150px}
.chk{display:flex;align-items:center;gap:9px;font-size:14px;height:25px;transform-origin:left center}
i{font-style:normal;display:inline-flex;align-items:center;justify-content:center;width:19px;height:19px;border-radius:50%;color:var(--onCyan);font-size:12px;font-weight:800;flex:none}
.ok i{background:var(--cyan)}.no i{background:var(--fail)}.chk.no{color:var(--dim)}
.score{text-align:center;font:800 46px MONO;line-height:54px}.score span{font-size:22px;font-weight:500;opacity:.55}
.score.ok{color:var(--cyan)}.score.no{color:var(--fail)}.score.mid{color:var(--ink)}
footer{position:absolute;bottom:10px;left:0;right:0;text-align:center;font:400 10.5px MONO;color:var(--dim)}
""".replace("MONO", MONO)

SECONDS = BOARD + PAGE * len(ORDER)


def scene(theme):
    colours = ";".join(f"--{k}:{v}" for k, v in THEMES[theme].items())
    return f"""<!doctype html><meta charset="utf-8"><style>{font_css()}:root{{{colours}}}{CSS}</style>
{board(theme)}
{"".join(page(theme, i + 1, sid) for i, sid in enumerate(ORDER))}
<script>
const pages=[...document.querySelectorAll('.page')];
window.renderAt=s=>{{
  const i = s<{BOARD} ? 0 : 1+Math.floor((s-{BOARD})/{PAGE});
  const local = i ? s-{BOARD}-(i-1)*{PAGE} : 0;
  pages.forEach((p,n)=>p.style.display = n===i ? 'block' : 'none');
  for(const el of pages[i].querySelectorAll('.step')){{
    const at=+el.dataset.at;
    el.style.opacity=Math.min(1,Math.max(0,(local-at)/0.25));
    el.style.transform = el.classList.contains('pop') ? `scale(${{1+0.12*Math.max(0,1-Math.abs(local-at-0.2)/0.2)}})` : 'none';
  }}
  for(const dot of pages[i].querySelectorAll('.pkt')){{
    const path=document.getElementById(dot.dataset.path), u=(s/2.5 + +dot.dataset.phase)%1;
    const at = u<0.65 ? path.getPointAtLength(path.getTotalLength()*u/0.65)
                      : {{x:226+(u-0.65)/0.35*133, y:39+17*[1,3,5][Math.round(dot.dataset.phase*9)%3]}};
    dot.setAttribute('cx',at.x); dot.setAttribute('cy',at.y);
    dot.setAttribute('opacity', Math.min(1,u*8,(1-u)*8).toFixed(2));
  }}
}};
window.renderAt(0);
</script>"""


def ffmpeg(*args):
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", *args], check=True)


def load(browser, path):
    pg = browser.new_page(viewport={"width": W, "height": H}, device_scale_factor=2)
    pg.goto(path.as_uri())
    pg.evaluate("document.fonts.ready.then(() => true)")
    return pg


with tempfile.TemporaryDirectory() as tmp:
    tmp = Path(tmp)
    OUT.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for theme, suffix in (("dark", ""), ("light", "-light")):
            (tmp / f"{theme}.html").write_text(scene(theme))
            pg = load(browser, tmp / f"{theme}.html")
            pg.evaluate("window.renderAt(0)")
            pg.screenshot(path=str(OUT / f"with-vs-without{suffix}.png"))
            if theme == "dark":  # one still per category, once everything has appeared
                for n, sid in enumerate(ORDER):
                    pg.evaluate(f"window.renderAt({BOARD + PAGE * n + PAGE - 0.1})")
                    pg.screenshot(path=str(OUT / f"with-vs-without-{sid}.png"))
            frames = tmp / theme
            frames.mkdir()
            for i in range(int(SECONDS * FPS)):
                pg.evaluate(f"window.renderAt({i / FPS})")
                pg.screenshot(path=str(frames / f"f{i:04d}.png"))
            pg.close()
            video = ["-framerate", str(FPS), "-i", str(frames / "f%04d.png")]
            small = f"scale={W}:{H}:flags=lanczos"
            ffmpeg(*video, "-vf", f"{small},palettegen=stats_mode=full", str(tmp / f"{theme}-pal.png"))
            ffmpeg(*video, "-i", str(tmp / f"{theme}-pal.png"), "-lavfi",
                   f"{small}[s];[s][1:v]paletteuse=dither=none:diff_mode=rectangle",
                   "-loop", "0", str(OUT / f"with-vs-without{suffix}.gif"))
            if theme == "dark":  # for posting where a GIF is flattened; the silent track is needed there too
                ffmpeg(*video, "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo", "-shortest",
                       "-r", "24", "-c:v", "libx264", "-crf", "22", "-preset", "slow", "-pix_fmt", "yuv420p",
                       "-c:a", "aac", "-b:a", "64k", "-movflags", "+faststart", str(OUT / "with-vs-without.mp4"))
        browser.close()

for path in sorted(OUT.glob("with-vs-without*")):
    print(f"{path.name}  {path.stat().st_size / 1e6:.2f} MB")
