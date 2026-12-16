"""Shortens the network waits in a recorded demo and encodes it as MP4.

Each wait in result.json longer than KEEP seconds is cut down to KEEP seconds
(the spinner stays visible briefly, the rest is skipped).
Usage: python3 demo/cut.py demo/raw/result.json demo/payveil-demo.mp4
"""
import json
import subprocess
import sys

KEEP = 1.2
result = json.load(open(sys.argv[1]))
out = sys.argv[2]
cuts = [(s + KEEP, e) for s, e in result["waits"] if e - s > KEEP]
keep = []
t = 0.0
for s, e in cuts:
    keep.append((t, s))
    t = e
keep.append((t, None))
expr = "+".join(
    f"between(t,{a:.3f},{b:.3f})" if b is not None else f"gte(t,{a:.3f})" for a, b in keep
)
subprocess.run(
    [
        "ffmpeg", "-v", "error", "-y", "-i", result["video"],
        "-vf", f"select='{expr}',setpts=N/FRAME_RATE/TB,fps=30,format=yuv420p",
        "-an", "-c:v", "libx264", "-preset", "slow", "-crf", "20", "-movflags", "+faststart", out,
    ],
    check=True,
)
print(out)
