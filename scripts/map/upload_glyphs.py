"""Upload scripts/map/out/glyphs to the public `map` Storage bucket.

Needs a temporary insert policy for anon on bucket 'map' (path glyphs/%); drop it right
after. The SQL is in the docstring of scripts/map/README section of docs, or:

    create policy map_upload_once on storage.objects for insert to anon
      with check (bucket_id = 'map' and name like 'glyphs/%');
    python scripts/map/upload_glyphs.py
    drop policy map_upload_once on storage.objects;

Public URL: <supabase>/storage/v1/object/public/map/glyphs/{fontstack}/{range}.pbf
"""

import io
import sys
import urllib.error
import urllib.request
from pathlib import Path

HERE = Path(__file__).parent
GLYPHS = HERE / "out" / "glyphs"
APP_ENV = HERE.parent.parent / "app" / ".env.example"


def app_env() -> dict[str, str]:
    env = {}
    for line in io.open(APP_ENV, encoding="utf-8"):
        if "=" in line and not line.startswith("#"):
            k, v = line.strip().split("=", 1)
            env[k] = v
    return env


def main() -> None:
    env = app_env()
    base = env["EXPO_PUBLIC_SUPABASE_URL"] + "/storage/v1/object/map/glyphs"
    key = env["EXPO_PUBLIC_SUPABASE_KEY"]
    n = 0
    for f in sorted(GLYPHS.rglob("*.pbf")):
        rel = f.relative_to(GLYPHS).as_posix()
        req = urllib.request.Request(
            f"{base}/{rel}",
            data=f.read_bytes(),
            method="POST",
            headers={"apikey": key, "Authorization": f"Bearer {key}", "Content-Type": "application/x-protobuf", "Cache-Control": "max-age=31536000"},
        )
        try:
            urllib.request.urlopen(req, timeout=60).read()
        except urllib.error.HTTPError as e:
            body = e.read()[:200]
            if b"Duplicate" in body or b"already exists" in body:
                print(f"  exists {rel}")
                continue
            sys.exit(f"HTTP {e.code} for {rel}: {body!r}")
        n += 1
        print(f"  {rel}")
    print(f"Uploaded {n} files")


if __name__ == "__main__":
    main()
