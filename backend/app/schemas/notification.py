from datetime import date, datetime, timezone
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator


class NotificationTarget(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    page: Literal["operations", "categories", "achievements", "analytics"]
    id: int | None = Field(None, description="ID объекта. Для недельного отчёта это ID уведомления.")
    date_from: date | None = None
    date_to: date | None = None


class NotificationResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    type: Literal["transaction", "achievement", "limit", "report"]
    title: str
    text: str
    created_at: datetime
    is_read: bool
    target: NotificationTarget | None = None

    @field_validator("created_at")
    @classmethod
    def utc_time(cls, value: datetime) -> datetime:
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
