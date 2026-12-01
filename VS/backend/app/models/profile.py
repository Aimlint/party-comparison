"""A saved person configuration -- what the UI's Person Setup screen persists.

Stored locally as one JSON file per person under data/configs/people/<id>.json.
Nothing here is scraped data; it's just "who to scrape and from where".
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

# "person" = an individual politician; "party" = a political party account.
# Both are scraped, ingested and compared identically -- the type only decides
# which Data Sources section and which comparison mode (People / Parties)
# an entry belongs to. Configs written before this field existed are people.
EntityType = Literal["person", "party"]


class PersonConfig(BaseModel):
    id: str
    name: str
    entity_type: EntityType = "person"
    instagram_url: str | None = None
    facebook_url: str | None = None
    instagram_profile_key: str | None = None  # slug used as the raw-data folder name
    facebook_profile_key: str | None = None
    created_at: str
    updated_at: str
    notes: str | None = None


class PersonConfigCreate(BaseModel):
    name: str
    entity_type: EntityType = "person"
    instagram_url: str | None = None
    facebook_url: str | None = None
    notes: str | None = None


class PersonConfigUpdate(BaseModel):
    name: str | None = None
    instagram_url: str | None = None
    facebook_url: str | None = None
    notes: str | None = None
