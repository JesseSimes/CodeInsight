"""Downloads the Codeforces dataset into ml-service/data/codeforces/.

    py ml-service/scripts/get_codeforces.py

- submissions.csv: 17.6M submissions by ~15k anonymized users, from
  https://huggingface.co/datasets/denkCF/UsersCodeforcesSubmissionsEnd2024
  (Daniel Volostnov, CC BY 4.0). Columns: handle, rating_at_submission, problem_rating,
  id_of_submission_task, verdict, time (Unix seconds).
- problems.csv: every Codeforces problem with its tags and rating, from the official API
  (https://codeforces.com/api/problemset.problems). problem_id matches id_of_submission_task.

Standard library only. Files that already exist are kept, so it is safe to run again.
"""
import csv
import json
import time
import urllib.request
import zipfile
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "data" / "codeforces"
ZIP_URL = "https://huggingface.co/datasets/denkCF/UsersCodeforcesSubmissionsEnd2024/resolve/main/usersCodeforcesSubmissionsEnd2024.zip"
ZIP_SIZE = 135_112_482
PROBLEMS_URL = "https://codeforces.com/api/problemset.problems"


def fetch(url, tries=5):
    """GET with retries: the Hugging Face CDN sometimes resets the connection."""
    for attempt in range(1, tries + 1):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "codeinsight-dataset"}), timeout=120) as r:
                return r.read()
        except OSError as error:
            if attempt == tries:
                raise
            print(f"  retry {attempt} after: {error}")
            time.sleep(3 * attempt)


def submissions():
    csv_path = OUT / "submissions.csv"
    if csv_path.exists():
        print(f"{csv_path.name} already there")
        return
    zip_path = OUT / "submissions.zip"
    if not zip_path.exists() or zip_path.stat().st_size != ZIP_SIZE:
        print("downloading submissions (135 MB)...")
        zip_path.write_bytes(fetch(ZIP_URL))
    if zip_path.stat().st_size != ZIP_SIZE:
        raise SystemExit(f"download is {zip_path.stat().st_size} bytes, expected {ZIP_SIZE}: run again")
    print("unzipping (869 MB)...")
    with zipfile.ZipFile(zip_path) as z:
        with z.open("usersCodeforcesSubmissionsEnd2024.csv") as src, open(csv_path, "wb") as dst:
            while chunk := src.read(1 << 20):
                dst.write(chunk)
    zip_path.unlink()


def problems():
    path = OUT / "problems.csv"
    if path.exists():
        print(f"{path.name} already there")
        return
    data = json.loads(fetch(PROBLEMS_URL))
    if data.get("status") != "OK":
        raise SystemExit(f"Codeforces API error: {data.get('comment')}")
    rows = data["result"]["problems"]
    with open(path, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["problem_id", "name", "rating", "tags"])
        for p in rows:
            w.writerow([f"{p['contestId']}{p['index']}", p["name"], p.get("rating", ""), "|".join(p["tags"])])
    print(f"{len(rows)} problems with tags")


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    submissions()
    problems()
    print(f"done: {OUT}")
