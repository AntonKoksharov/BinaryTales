from typing import Literal

from pydantic import BaseModel, ConfigDict


AchievementState = Literal["received", "active", "locked"]


class AchievementResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
    description: str
    state: AchievementState
    done: int
    total: int
    medal: Literal["bronze", "silver", "gold", "blue"]
    icon: str
    xp: int


class AchievementsResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    level: int
    score: int
    max: int
    xp_to_next_level: int
    achievements: list[AchievementResponse]
