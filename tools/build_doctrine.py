#!/usr/bin/env python3
"""Build the tradecraft, methods, standards, corrections and OOVS pages from the kit.

    python tools/build_doctrine.py <tic-doctrine checkout>

The text is the kit's (metacog-osint/tic-doctrine, docs/); edit it there, not in the pages.
Standard library only. The pages are committed, so the deploy needs no build step.
"""
import html, pathlib, re, subprocess, sys

SITE = pathlib.Path(__file__).resolve().parent.parent / "site"
KIT_URL = "https://github.com/metacog-osint/tic-doctrine/blob/main/"
PAGES = [  # folder, kit file, short name, description
    ("tradecraft", "tradecraft.md", "Tradecraft",
     "Where each ICD 203 analytic tradecraft standard shows in the programs' feeds, with known limits."),
    ("methods", "method-cards.md", "Method cards",
     "For each program: what it measures, its baseline, its known failure modes and its licence."),
    ("standards", "standards.md", "Analytic standards",
     "The versioned analytic standards every program works to, with a change log."),
    ("corrections", "corrections.md", "Corrections",
     "What a program published that was wrong, and the fix."),
    ("oovs", "oovs-mapping.md", "OOVS mapping",
     "Where each requirement of the OWASP OSINT Verification Standard is met, and where it is not."),
]
BY_FILE = {f: d for d, f, _, _ in PAGES}
# The hub's own section on a kit page, put in before the page's first section heading, and how the source line then
# names the rest of the page
OWN = {"methods": ("live-and-beta.html", "The method cards on this page are")}
# The page view counter (Cloudflare Web Analytics), last on every page
COUNTER = ('<script type="module" src="https://static.cloudflareinsights.com/beacon.min.js" '
           """data-cf-beacon='{"token": "b57ed2949a6842e5a45837b0b6f8aef2", "spa": false}'></script>""")
NEWTAB = ' target="_blank" rel="noopener" aria-describedby="newtab"'


def href(url):
    if url.startswith("#"):
        return url, ""
    if url.startswith("http"):
        return url, NEWTAB
    name, _, frag = url.partition("#")
    if name in BY_FILE:
        return f"/{BY_FILE[name]}/" + (f"#{frag}" if frag else ""), ""
    path = name[3:] if name.startswith("../") else "docs/" + name
    return KIT_URL + path + (f"#{frag}" if frag else ""), NEWTAB


def inline(text):
    held = []

    def hold(s):
        held.append(s)
        return f"\x00{len(held) - 1}\x00"

    def link(url, label):
        to, extra = href(url)
        return hold(f'<a href="{html.escape(to)}"{extra}>{label}</a>')

    text = re.sub(r"`([^`]+)`", lambda m: hold(f"<code>{html.escape(m[1])}</code>"), text)
    text = re.sub(r"<(https?://[^>\s]+)>", lambda m: link(m[1], html.escape(m[1])), text)
    text = re.sub(r"\[([^\]]+)\]\(([^)\s]+)\)", lambda m: link(m[2], inline_plain(m[1])), text)
    text = inline_plain(text)
    while "\x00" in text:
        text = re.sub(r"\x00(\d+)\x00", lambda m: held[int(m[1])], text)
    return text


def inline_plain(text):
    text = html.escape(text, quote=False)
    text = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", text)
    return re.sub(r"(?<![\w*])\*(?!\s)(.+?)(?<!\s)\*(?![\w*])", r"<em>\1</em>", text)


def slug(text):
    return re.sub(r"[^a-z0-9 -]", "", text.lower()).strip().replace(" ", "-")


def cells(row):
    return [c.strip() for c in re.split(r"(?<!\\)\|", row.strip().strip("|"))]


def convert(md):
    """The subset of Markdown the kit's pages use. Returns (title, body html)."""
    md = re.sub(r"<!--.*?-->", "", md, flags=re.S)
    lines = md.replace("\r\n", "\n").split("\n")
    title, out, i, tables = "", [], 0, 0
    heading = ""
    starts = re.compile(r"^(#{1,4} |\||```|\s*[-*] |\d+\. |> )")
    while i < len(lines):
        line = lines[i]
        if not line.strip():
            i += 1
        elif line.startswith("```"):
            j = i + 1
            while not lines[j].startswith("```"):
                j += 1
            code = html.escape("\n".join(lines[i + 1:j]), quote=False)
            out.append(f'<pre tabindex="0"><code>{code}</code></pre>')
            i = j + 1
        elif m := re.match(r"(#{1,4}) (.+)", line):
            level, text = len(m[1]), m[2].strip()
            if level == 1:
                title = text
            else:
                heading = re.sub(r"[`*]|\[|\]\([^)]*\)", "", text)
                css = ' class="tagging-h"' if level == 2 else ""
                out.append(f'<h{level}{css} id="{slug(heading)}">{inline(text)}</h{level}>')
            i += 1
        elif line.startswith("|"):
            rows = []
            while i < len(lines) and lines[i].startswith("|"):
                rows.append(cells(lines[i]))
                i += 1
            tables += 1
            label = html.escape(f"Table {tables}: {heading or title}")
            head = "".join(f'<th scope="col">{inline(c)}</th>' for c in rows[0])
            body = "".join("<tr>" + "".join(f"<td>{inline(c)}</td>" for c in r) + "</tr>\n"
                           for r in rows[2:])
            out.append(f'<div class="tagging-scroll" tabindex="0" role="region" aria-label="{label}">\n'
                       f'<table class="tagging-table"><thead><tr>{head}</tr></thead>\n<tbody>\n{body}</tbody></table>\n</div>')
        elif m := re.match(r"([-*]|\d+\.) ", line):
            tag = "ol" if m[1][0].isdigit() else "ul"
            items = []
            while i < len(lines):
                if m2 := re.match(r"(?:[-*]|\d+\.) (.*)", lines[i]):
                    items.append(m2[1])
                elif lines[i].startswith("  ") and lines[i].strip():
                    if lines[i].lstrip().startswith(("- ", "* ")):
                        raise SystemExit(f"nested list not handled: {lines[i]!r}")
                    items[-1] += " " + lines[i].strip()
                else:
                    break
                i += 1
            out.append(f"<{tag}>" + "".join(f"<li>{inline(t)}</li>" for t in items) + f"</{tag}>")
        elif line.startswith("> "):
            quote = []
            while i < len(lines) and lines[i].startswith(">"):
                quote.append(lines[i].lstrip("> "))
                i += 1
            out.append(f"<blockquote><p>{inline(' '.join(quote))}</p></blockquote>")
        else:
            para = [line.strip()]
            i += 1
            while i < len(lines) and lines[i].strip() and not starts.match(lines[i]):
                para.append(lines[i].strip())
                i += 1
            out.append(f"<p>{inline(' '.join(para))}</p>")
    return title, "\n".join(out)


def main(kit):
    template = (SITE / "sources" / "index.html").read_text(encoding="utf-8")
    top = template[:template.index("<main ")]
    foot = template[template.index('<footer class="foot">'):template.index('<script src="/status/')]
    # The sources page mounts the time settings in its own script, which these pages don't load.
    tag = '<script src="/shared/tic-time.js"></script>\n'
    assert tag in foot
    foot = foot.replace(tag, tag + '<script src="/time.js"></script>\n')
    commit = subprocess.run(["git", "-C", kit, "log", "-1", "--format=%h", "origin/main"],
                            capture_output=True, text=True, check=True).stdout.strip()
    for folder, source, name, desc in PAGES:
        md = subprocess.run(["git", "-C", kit, "show", f"origin/main:docs/{source}"],
                            capture_output=True, check=True).stdout.decode("utf-8")
        title, body = convert(md)
        built = "This page is"
        if folder in OWN:
            part, built = OWN[folder]
            own = pathlib.Path(__file__).with_name(part).read_text(encoding="utf-8")
            at = body.index("<h2")
            body = body[:at] + own + body[at:]
        head = re.sub(r"<title>.*?</title>", f"<title>{name} · The Intelligence Company</title>", top)
        head = head.replace("theintelligence.company/sources/", f"theintelligence.company/{folder}/")
        head = re.sub(r'(<meta (?:name="|property="og:)description" content=")[^"]*', lambda m: m[1] + html.escape(desc), head)
        head = re.sub(r'(<meta property="og:title" content=")[^"]*', lambda m: f"{m[1]}{name} · The Intelligence Company", head)
        nav = "".join(f'<a href="/{d}/"' + (' aria-current="page"' if d == folder else "") + f">{n}</a>"
                         for d, _, n, _ in PAGES)
        page = (f'{head}<main id="main" class="wrap tagging doc">\n'
                f'  <p class="kicker">{name}</p>\n'
                f'  <h1 class="section-h">{inline(title)}</h1>\n'
                f'  <nav class="doc-nav" aria-label="Standards pages">{nav}</nav>\n'
                f"{body}\n"
                f'  <p class="doc-src">{built} built from <a href="{KIT_URL}docs/{source}"{NEWTAB}>'
                f"docs/{source}</a> in the public doctrine kit, commit <code>{commit}</code>.</p>\n"
                f"</main>\n\n{foot}"
                f"{COUNTER}\n</body>\n</html>\n")
        (SITE / folder).mkdir(exist_ok=True)
        (SITE / folder / "index.html").write_text(page, encoding="utf-8", newline="\n")
        print(folder, len(page))


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    main(sys.argv[1])
