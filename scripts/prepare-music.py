#!/usr/bin/env python3
"""Prepare the game music (runs in the "Publish music" GitHub workflow, needs ffmpeg).

  python3 scripts/prepare-music.py <folder with .zip files and/or song files> <output folder>

- Unzips every .zip (Hebrew file names from Windows zips are kept).
- Songs that exist twice (a full version and an edited "[cut_123sec]" version, "- עותק", "(1)")
  are kept once, preferring the cut version.
- Every song is volume-normalized and compressed to Opus 64 kbps (.ogg), named by content hash
  so phones never confuse an old cached song with a new one.
- Writes music.json (the list the game downloads).
"""
import hashlib, json, os, re, struct, subprocess, sys, zipfile
from concurrent.futures import ThreadPoolExecutor

AUDIO = ('.mp3', '.m4a', '.wav', '.ogg', '.flac', '.aac', '.opus', '.wma')
src, out = sys.argv[1], sys.argv[2]
work = os.path.join(out, '_src')
os.makedirs(work, exist_ok=True)

def zip_name(i):
    ex, p = i.extra, 0
    while p + 4 <= len(ex):
        hid, ln = struct.unpack('<HH', ex[p:p + 4])
        if hid == 0x7075:  # Info-ZIP Unicode path
            return ex[p + 9:p + 4 + ln].decode('utf8')
        p += 4 + ln
    if i.flag_bits & 0x800:
        return i.filename
    return i.filename.encode('cp437').decode('cp862', 'replace')

files = []
for root, _, names in os.walk(src):
    for n in names:
        path = os.path.join(root, n)
        if n.lower().endswith('.zip'):
            with zipfile.ZipFile(path) as z:
                for i in z.infolist():
                    name = zip_name(i)
                    if name.endswith('/') or not name.lower().endswith(AUDIO) or '..' in name:
                        continue
                    dest = os.path.join(work, name)
                    os.makedirs(os.path.dirname(dest), exist_ok=True)
                    with z.open(i) as f, open(dest, 'wb') as o:
                        o.write(f.read())
                    files.append(dest)
        elif n.lower().endswith(AUDIO):
            files.append(path)

def key(f):
    n = os.path.splitext(os.path.basename(f))[0]
    n = re.sub(r'_\[cut_\d+sec\]$', '', n)
    n = re.sub(r'\s*-\s*עותק$', '', n)
    n = re.sub(r'\s*\(\d\)$', '', n)
    return re.sub(r'\s+', ' ', n).strip()

groups = {}
for f in sorted(files):
    groups.setdefault(key(f), []).append(f)
songs = []
for k, fs in sorted(groups.items()):
    cut = [f for f in fs if '[cut_' in f]
    songs.append((k, (cut or fs)[0]))
print(f'{len(files)} files -> {len(songs)} songs')

def convert(item):
    title, path = item
    tmp = os.path.join(out, hashlib.sha1(path.encode()).hexdigest() + '.tmp.ogg')
    subprocess.run(['ffmpeg', '-nostdin', '-v', 'error', '-y', '-i', path, '-vn', '-map_metadata', '-1',
                    '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11', '-ar', '48000', '-c:a', 'libopus', '-b:a', '64k', tmp], check=True)
    data = open(tmp, 'rb').read()
    name = 'song_' + hashlib.sha256(data).hexdigest()[:12] + '.ogg'
    os.replace(tmp, os.path.join(out, name))
    dur = float(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0',
                                os.path.join(out, name)], capture_output=True, text=True).stdout or 0)
    return {'file': name, 'title': title, 'seconds': round(dur), 'bytes': len(data)}

with ThreadPoolExecutor(os.cpu_count() or 2) as ex:
    tracks = list(ex.map(convert, songs))
manifest = {'version': 1, 'tracks': tracks}
json.dump(manifest, open(os.path.join(out, 'music.json'), 'w'), ensure_ascii=False, indent=1)
total = sum(t['bytes'] for t in tracks)
print(f'{len(tracks)} songs, {total / 1e6:.0f} MB, {sum(t["seconds"] for t in tracks) / 3600:.1f} hours')
