import datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class StatementRow(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    line: int
    date: datetime.date
    description: str
    amount: Decimal
    type: Literal["income", "expense"]
    category_id: int | None = None
    skip_reason: Literal["duplicate", "transfer"] | None = None


class StatementResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    status: Literal["preview", "confirmed", "cancelled"]
    format: str
    created_at: datetime.datetime
    count: int
    income: Decimal
    expense: Decimal


class StatementPreview(StatementResponse):
    rows: list[StatementRow]


class ConfirmStatement(BaseModel):
    model_config = ConfigDict(extra="forbid")

    exclude_lines: set[int] = Field(default_factory=set, max_length=1000)
