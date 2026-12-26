"""Write a read-only copy of Mizan that any static host can serve.

    cd frontend && npm run build && cd ..
    .venv/bin/python scripts/export_public.py
    cd artifacts/public && npx vercel deploy --prod

It takes every live run, failed ones included, and the labelled demo. There is no server and no key
behind the result: each API answer is a saved file, and only the addresses in REWRITES exist.
"""
import json
import re
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from fastapi.testclient import TestClient  # noqa: E402

from backend.main import app  # noqa: E402

OUT = ROOT / "artifacts/public"
PRIVATE = re.compile(r"/Users/|/home/|sk-[A-Za-z0-9_-]{8}|Bearer |[\w.]+@[\w-]+\.\w+")
REWRITES = {
    "/api/config": "/data/config.json",
    "/api/dataset": "/data/dataset.json",
    "/api/runs": "/data/runs.json",
    "/api/runs/:id": "/data/runs/:id.json",
}
EXPORTS = [
    {"source": "/api/runs/:id/export", "has": [{"type": "query", "key": "format", "value": "csv"}], "destination": "/data/runs/:id.csv"},
    {"source": "/api/runs/:id/export", "destination": "/data/runs/:id.json"},
]


def public(run):
    run["protocol"] = {**run["protocol"], "endpoints": "Left out of the public copy."}
    return run


def main():
    dist = ROOT / "frontend/dist"
    if not (dist / "index.html").exists():
        raise SystemExit("Build the frontend first: cd frontend && npm run build")
    api = TestClient(app)
    chosen = [r for r in api.get("/api/runs").json() if r["mode"] == "live" or r["id"] == "demo-starter"]
    files = {
        "config.json": json.dumps({**api.get("/api/config").json(), "read_only": True}, ensure_ascii=False),
        "dataset.json": api.get("/api/dataset").text,
        "runs.json": json.dumps([public(r) for r in chosen], ensure_ascii=False),
    }
    for run in chosen:
        files[f"runs/{run['id']}.json"] = json.dumps(public(api.get(f"/api/runs/{run['id']}").json()), ensure_ascii=False)
        files[f"runs/{run['id']}.csv"] = api.get(f"/api/runs/{run['id']}/export?format=csv").text
    for name, text in files.items():
        if found := PRIVATE.search(text):
            raise SystemExit(f"{name} holds something private near character {found.start()}. Nothing was written.")

    # Keep .vercel, which links the folder to its project.
    for old in OUT.glob("*"):
        if old.name != ".vercel":
            shutil.rmtree(old) if old.is_dir() else old.unlink()
    shutil.copytree(dist, OUT, dirs_exist_ok=True)
    for name, text in files.items():
        path = OUT / "data" / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text)
    (OUT / "vercel.json").write_text(json.dumps({
        "rewrites": EXPORTS + [{"source": s, "destination": d} for s, d in REWRITES.items()],
        "headers": [
            {"source": "/(.*)", "headers": [
                {"key": "X-Content-Type-Options", "value": "nosniff"},
                {"key": "X-Frame-Options", "value": "DENY"},
                {"key": "Referrer-Policy", "value": "strict-origin-when-cross-origin"}]},
            {"source": "/api/runs/:id/export", "headers": [{"key": "Content-Disposition", "value": "attachment"}]},
            {"source": "/balance/(.*)", "headers": [{"key": "Cache-Control", "value": "public, max-age=604800"}]},
            {"source": "/assets/(.*)", "headers": [{"key": "Cache-Control", "value": "public, max-age=31536000, immutable"}]}],
    }, indent=2))
    print(f"{len(chosen)} runs and {len(files)} data files written to {OUT}")


if __name__ == "__main__":
    main()
