#!/usr/bin/env python3
"""List Vietnamese text and UI attribute values in HTML and local JavaScript."""

import argparse
import json
import re
import unicodedata
from collections import Counter
from html.parser import HTMLParser
from pathlib import Path


ATTRIBUTES = {
    "alt", "aria-description", "aria-label", "aria-valuetext", "content",
    "label", "placeholder", "title", "value",
}
VIETNAMESE = re.compile(r"[\u0300\u0301\u0302\u0303\u0306\u0309\u031b\u0323\u0110\u0111]")
# Treat comments and regex literals as tokens so their quotes are not read as strings.
JS_TOKEN = re.compile(
    r"(?P<comment>//[^\r\n]*|/\*[\s\S]*?\*/)"
    r"|(?P<regex>(?<=[=(,:!\[?;]) */(?![/*])(?:\\.|\[[^\]\r\n]*\]|[^/\\\[\r\n])+/[a-z]*)"
    r"""|(?P<string>'(?:\\[\s\S]|[^'\\\r\n])*'|"(?:\\[\s\S]|[^"\\\r\n])*")"""
)
UNICODE_ESCAPE = re.compile(r"\\u(?:\{([0-9a-fA-F]{1,6})\}|([0-9a-fA-F]{4}))|\\x([0-9a-fA-F]{2})")


def decode_escape(match):
    number = int(next(group for group in match.groups() if group is not None), 16)
    return chr(number) if number <= 0x10FFFF else match[0]


def javascript_strings(source):
    """Yield literal offsets and text, including literals inside template expressions."""
    def walk(start=0, expression=False):
        offset, braces = start, 0
        while offset < len(source):
            character = source[offset]
            if character == "`":
                template_start, offset = offset, offset + 1
                while offset < len(source):
                    if source[offset] == "\\":
                        offset += 2
                    elif source[offset:offset + 2] == "${":
                        offset = yield from walk(offset + 2, True)
                    elif source[offset] == "`":
                        yield template_start, source[template_start + 1:offset]
                        offset += 1
                        break
                    else:
                        offset += 1
                continue
            if expression:
                if character == "}" and braces == 0:
                    return offset + 1
                braces += (character == "{") - (character == "}")
            token = JS_TOKEN.match(source, offset)
            if token:
                if token.lastgroup == "string":
                    yield offset, token[0][1:-1]
                offset = token.end()
            else:
                offset += 1
        return offset

    for offset, value in walk():
        yield offset, UNICODE_ESCAPE.sub(decode_escape, value)


class Inventory(HTMLParser):
    def __init__(self, name, record):
        super().__init__(convert_charrefs=True)
        self.name, self.record, self.raw = name, record, None
        self.script_type = ""

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag in {"script", "style"}:
            self.raw = tag
            if tag == "script":
                self.script_type = attrs.get("type", "")
        for key, value in attrs.items():
            if key in ATTRIBUTES and value:
                self.record(self.name, self.getpos()[0], f"attribute:{key}", value)

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        self.handle_endtag(tag)

    def handle_endtag(self, tag):
        if self.raw == tag:
            self.raw = None

    def handle_data(self, data):
        line = self.getpos()[0]
        if self.raw == "script" and self.script_type in {"", "module", "text/javascript"}:
            add_script(self.name, data, line, self.record)
        elif self.raw is None:
            self.record(self.name, line, "text", data)


def add_script(name, source, first_line, record):
    for offset, value in javascript_strings(source):
        record(name, first_line + source.count("\n", 0, offset), "javascript", value)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("files", nargs="*", type=Path, default=[Path("index.html")])
    parser.add_argument("--json", action="store_true", help="emit the inventory and counts as JSON")
    args = parser.parse_args()
    entries = []

    def record(file, line, kind, value):
        if not VIETNAMESE.search(unicodedata.normalize("NFD", value)):
            return
        text = " ".join(value.split())
        if text:
            entries.append({"file": file, "line": line, "kind": kind, "text": text})

    for path in args.files:
        source = path.read_text(encoding="utf-8-sig")
        if path.suffix.lower() in {".html", ".htm"}:
            scanner = Inventory(path.as_posix(), record)
            scanner.feed(source)
            scanner.close()
        else:
            add_script(path.as_posix(), source, 1, record)

    entries.sort(key=lambda entry: (entry["file"], entry["line"]))
    counts = Counter(entry["kind"].split(":")[0] for entry in entries)
    unique = len({entry["text"] for entry in entries})
    if args.json:
        print(json.dumps({"occurrences": len(entries), "unique": unique, "counts": counts, "entries": entries},
                         ensure_ascii=False, indent=2))
    else:
        for entry in entries:
            print(f'{entry["file"]}:{entry["line"]} [{entry["kind"]}] {entry["text"]}')
        groups = ", ".join(f"{name}={count}" for name, count in sorted(counts.items()))
        print(f"{len(entries)} occurrences, {unique} unique ({groups})")


if __name__ == "__main__":
    main()
