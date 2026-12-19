"""Shared credential redaction for public excerpts and preview log streams."""
import re
import sys

KEY = r'(?:authorization|(?:set[-_])?cookie|password|token|secret|api[_-]?key|access[_-]?token)'
QUOTED = re.compile(r'''(?i)(["']''' + KEY + r'''["']\s*:\s*)(["'])(?:\\.|(?!\2).)*\2''')
QUOTED_ASSIGNMENT = re.compile(r'''(?i)(\b''' + KEY + r'''\s*=\s*)(["'])(?:\\.|(?!\2).)*\2''')
HEADER = re.compile(r'(?im)(\b(?:authorization|(?:set-)?cookie)\s*:\s*)[^\r\n]*')
ASSIGNMENT = re.compile(r'''(?i)(\b''' + KEY + r'''\s*[=:]\s*)(?!["'])[^\s,;&]+''')
URL_QUERY = re.compile(r'(?i)((?:https?://|/)[^\s?]+)\?[^\s]*')


def redact(value):
    """Remove entire header values, quoted secrets, assignments and URL queries."""
    value = re.sub(r'(?i)postgres(?:ql)?://[^\s]+', '<redacted-dsn>', value)
    value = QUOTED.sub(lambda match: match.group(1) + match.group(2) + '<redacted>' + match.group(2), value)
    value = QUOTED_ASSIGNMENT.sub(lambda match: match.group(1) + match.group(2) + '<redacted>' + match.group(2), value)
    value = HEADER.sub(lambda match: match.group(1) + '<redacted>', value)
    value = ASSIGNMENT.sub(lambda match: match.group(1) + '<redacted>', value)
    return URL_QUERY.sub(r'\1?<redacted>', value)


if __name__ == '__main__':
    # The detached sink receives both child streams. Flush each complete line.
    for line in sys.stdin.buffer:
        sys.stdout.write(redact(line.decode('utf-8', errors='replace')))
        sys.stdout.flush()
