"""Read legacy and compact OpenEyeTrack lab.js CSV exports (Python 3, stdlib)."""
import csv
import json
import sys
from collections import defaultdict

def read_openeyetrack(path):
    """Return one dictionary per session. Behavioral rows and all payloads are retained."""
    csv.field_size_limit(sys.maxsize)
    sessions = defaultdict(lambda: {"behavior": [], "records": defaultdict(list)})
    with open(path, encoding="utf-8-sig", newline="") as f:
        for row in csv.DictReader(f):
            sid = row.get("oet_session_id") or ""
            kind = row.get("oet_record_type")
            if kind:
                sessions[sid]["records"][kind].append(
                    (int(row.get("oet_chunk_index") or 0), json.loads(row["oet_payload"])))
            else:
                sessions[sid]["behavior"].append(row)
    # Unmarked behavioral rows have no session ID in lab.js. Preserve them
    # separately; never guess a session when combining multiple sessions.
    for sid, session in sessions.items():
        records = session["records"]
        ordered = {kind: [p for _, p in sorted(chunks, key=lambda x: x[0])]
                   for kind, chunks in records.items()}
        meta = (ordered.get("metadata") or [{}])[0]
        constants = meta.get("sampleSchema", {}).get("constants", {})
        samples = []
        for chunk in ordered.get("samples", []):
            if isinstance(chunk, list):
                samples.extend(dict(constants, **row) for row in chunk)
            else:
                columns = chunk["columns"]
                decoded = [dict(constants, **dict(zip(columns, row))) for row in chunk["rows"]]
                for i, j in chunk.get("missing", []):
                    decoded[i].pop(columns[j], None)
                samples.extend(decoded)
        session["metadata"] = meta
        session["samples"] = samples
        session["records"] = ordered
        for kind in ("markers", "messages", "blinks", "timing_frames", "timing_videoFrames", "timing_longTasks", "lighting_windows"):
            session[kind] = [row for chunk in ordered.get(kind, []) for row in chunk]
    return dict(sessions)

if __name__ == "__main__":
    for sid, session in read_openeyetrack(sys.argv[1]).items():
        if sid:
            print(sid, len(session["samples"]), "gaze samples")
