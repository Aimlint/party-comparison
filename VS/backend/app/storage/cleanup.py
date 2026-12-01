"""Deleting a person's/party's stored data from disk.

Used both by "delete the whole profile" (profiles router) and by "delete
only the scraped data, keep the profile" (data-sources router).
"""

from __future__ import annotations

import shutil
from pathlib import Path

import pandas as pd

from app.config import get_settings
from app.storage.paths import comments_parquet_path, content_parquet_path, profiles_parquet_path


def remove_dir(root: Path, *parts: str) -> bool:
    """rmtree root/parts..., refusing anything that resolves outside root."""
    root = root.resolve()
    target = root.joinpath(*parts).resolve()
    if root not in target.parents or not target.is_dir():
        return False
    shutil.rmtree(target)
    return True


def drop_rows(path: Path, person_id: str, platform: str | None = None) -> int:
    """Rewrite one processed Parquet file without this person's rows (only
    for one platform, if given)."""
    if not path.exists():
        return 0
    df = pd.read_parquet(path)
    if "person_id" not in df.columns:
        return 0
    mask = df["person_id"] == person_id
    if platform is not None and "platform" in df.columns:
        mask &= df["platform"] == platform
    removed = int(mask.sum())
    if removed:
        df[~mask].to_parquet(path, index=False)
    return removed


def delete_person_data(person_id: str, platform: str | None = None) -> dict:
    """Remove scraped raw files and processed/analysed rows for one person
    (one platform, or all of them). The profile config itself is kept."""
    s = get_settings()
    if platform:
        raw_removed = remove_dir(s.raw_dir, person_id, platform)
        # Drop the now-empty person folder too, so nothing is left behind.
        person_raw = s.raw_dir / person_id
        if person_raw.is_dir() and not any(person_raw.iterdir()):
            person_raw.rmdir()
        analysis_removed = False
    else:
        raw_removed = remove_dir(s.raw_dir, person_id)
        analysis_removed = remove_dir(s.analysis_dir, person_id)
    return {
        "raw_files": raw_removed,
        "analysis_files": analysis_removed,
        "content_rows": drop_rows(content_parquet_path(), person_id, platform),
        "comment_rows": drop_rows(comments_parquet_path(), person_id, platform),
        "profile_rows": drop_rows(profiles_parquet_path(), person_id, platform),
    }
