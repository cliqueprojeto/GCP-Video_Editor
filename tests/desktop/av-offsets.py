#!/usr/bin/env python3
"""Finds every white flash (picture) and every beep (sound) in a video and prints how far apart
they are. The test media of tests/desktop/export-formats.js has both at the same instant.

Usage: python3 -I tests/desktop/av-offsets.py <video> [<video> ...]
"""
import subprocess
import sys

W, H = 32, 18


def flashes(path):
    out = subprocess.run(
        ['ffmpeg', '-v', 'info', '-i', path, '-an', '-vf', f'scale={W}:{H},format=gray,showinfo',
         '-f', 'rawvideo', '-'],
        capture_output=True,
    )
    times = [float(line.split('pts_time:')[1].split()[0])
             for line in out.stderr.decode(errors='replace').splitlines() if 'pts_time:' in line]
    frames = [out.stdout[i * W * H:(i + 1) * W * H] for i in range(len(out.stdout) // (W * H))]
    found, prev = [], False
    for t, f in zip(times, frames):
        # Center of the frame (a title may cover the top or bottom).
        rows = f[W * 6:W * 12]
        bright = sum(rows) / len(rows) > 150
        if bright and not prev:
            found.append(t)
        prev = bright
    return found


def beeps(path, rate=48000):
    out = subprocess.run(
        ['ffmpeg', '-v', 'error', '-i', path, '-vn', '-ac', '1', '-ar', str(rate), '-f', 's16le', '-'],
        capture_output=True,
    ).stdout
    import array
    a = array.array('h', out)
    found, quiet = [], rate  # samples since the last loud one
    win = rate // 1000  # 1 ms
    for i in range(0, len(a) - win, win):
        loud = max(abs(x) for x in a[i:i + win]) > 6000
        if loud and quiet > rate // 5:
            found.append(i / rate)
        quiet = 0 if loud else quiet + win
    return found


def pair(fl, bp):
    rows = []
    for f in fl:
        near = min(bp, key=lambda b: abs(b - f), default=None)
        if near is not None and abs(near - f) < 0.4:
            rows.append((f, (near - f) * 1000))
        else:
            rows.append((f, None))
    return rows


def main():
    for path in sys.argv[1:]:
        fl, bp = flashes(path), beeps(path)
        rows = pair(fl, bp)
        offs = [o for _, o in rows if o is not None]
        missing = sum(1 for _, o in rows if o is None)
        summary = (f'média {sum(offs) / len(offs):+.0f} ms, faixa {min(offs):+.0f}…{max(offs):+.0f} ms'
                   if offs else 'sem pares')
        print(f'{path.split("/")[-1]}: {len(fl)} flashes, {len(bp)} bipes, som − imagem {summary}'
              + (f', {missing} flash(es) sem bipe' if missing else ''))
        print('   ' + '  '.join(f'{t:.2f}s:{"—" if o is None else f"{o:+.0f}"}' for t, o in rows))


if __name__ == '__main__':
    main()
