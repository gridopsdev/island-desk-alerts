# Reads each new CBRM council and committee agenda (PDF) and lists the business items on it, so Island Desk can
# show "On the agenda" under each meeting. Only the agenda's own list of items is read; nothing is summarized
# or rewritten. Runs once a day on GitHub and saves agendas.json in this repository.
import json, os, re, subprocess, sys, tempfile, urllib.request

SITE = os.environ.get('SITE', 'https://www.islanddesk.ca/')
OUT = 'agendas.json'
SKIP = re.compile(r'proclamation|minutes|approval of (the )?agenda|adjourn|in camera|land acknowledg|roll call|o.? canada|call to order|correspondence', re.I)

def get(url, timeout=60):
    req = urllib.request.Request(url, headers={'user-agent': 'IslandDesk/1.0 (+https://www.islanddesk.ca; public information hub)'})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()

def items_from_text(txt):
    lines = txt.replace('\f', '\n').split('\n')
    out, cur, section_ok, started, is_sec = [], None, True, False, False
    def flush():
        nonlocal cur
        if cur and section_ok:
            t = re.sub(r'\s+', ' ', cur).strip()
            t = re.sub(r'\(See page[^)]*\)', '', t).strip()
            t = re.sub(r'\s+\d{1,4}\s*$', '', t).strip()
            t = re.split(r':\s+(?=(?:[A-Z][a-z]+\.? )?[A-Z][a-z]+ [A-Z]|Councillor|Deputy Mayor|Mayor|Chief|Director|Manager|CAO)', t)[0].strip(' :-')
            t = t.replace('’', "'")
            t = re.sub(r',?\s*\(PID [\d ]+,?\s*', ' (', t)
            if t.lower() not in ('staff report', 'report') and 4 <= len(t) <= 160 and not SKIP.search(t) and not re.match(r'verbal update', t, re.I):
                out.append(t)
        cur = None
    for raw in lines:
        line = raw.strip()
        if not line:
            continue
        if re.match(r'^adjournment\b', line, re.I):
            flush(); break
        if re.match(r'^(Page \d+|.*Agenda\s+Page \d+ of \d+|\d{1,4})$', line):
            continue
        m = re.match(r'^(\d{1,2})\.\s+(.+)$', line)
        if m and not re.match(r'^\d{1,2}\.\d', line):
            flush(); started = True
            section_ok = not SKIP.search(m.group(2))
            cur, is_sec = m.group(2), True  # a section with no sub-items is an item itself
            continue
        m = re.match(r'^(\d{1,2}\.\d{1,2})\s+(.+)$', line)
        if m:
            if is_sec: cur = None
            else: flush()
            started, is_sec = True, False
            cur = m.group(2)
            continue
        if cur is not None and started:
            if re.match(r'^(Verbal Update|\(See page)', line, re.I) or re.match(r'^\d{1,4}$', line):
                continue
            cur += ' ' + line
    flush()
    seen, res = set(), []
    for t in out:
        k = t.lower()
        if k not in seen:
            seen.add(k); res.append(t)
    return res[:12]

def read_agenda(url):
    with tempfile.TemporaryDirectory() as d:
        p = os.path.join(d, 'a.pdf')
        open(p, 'wb').write(get(url, 120))
        txt = subprocess.run(['pdftotext', '-l', '10', '-layout', p, '-'], capture_output=True, text=True, timeout=120).stdout
    return items_from_text(txt)

def main():
    try:
        old = json.load(open(OUT))
    except Exception:
        old = {}
    c = json.loads(get(SITE + 'api/daily?s=council'))
    meetings = (c.get('upcoming') or []) + (c.get('recent') or [])
    out, changed = {}, False
    for m in meetings:
        a = m.get('agenda')
        if not a:
            continue
        if a in old and old[a].get('items'):
            out[a] = old[a]; continue
        try:
            its = read_agenda(a)
        except Exception as e:
            print('could not read', a, e); continue
        print(m.get('date'), m.get('t'), len(its), 'items')
        if its:
            out[a] = {'date': m.get('date'), 'items': its}; changed = True
    for k, v in old.items():
        if k not in out and len(out) < 40:
            out[k] = v
    if changed or set(out) != set(old):
        json.dump(out, open(OUT, 'w'), indent=1, ensure_ascii=False); open(OUT, 'a').write('\n')
        print('saved', len(out))
    else:
        print('no change')

if __name__ == '__main__':
    main()
