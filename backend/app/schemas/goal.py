import datetime
from decimal import Decimal
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field

Amount = Annotated[Decimal, Field(ge=0, max_digits=12, decimal_places=2)]
PositiveAmount = Annotated[Decimal, Field(gt=0, max_digits=12, decimal_places=2)]


class GoalUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    title: str = Field(min_length=1, max_length=100)
    icon: str = Field("target", max_length=30, pattern="^[a-z0-9-]+$")
    target_amount: PositiveAmount
    deadline: datetime.date | None = None
    monthly_payment: Amount = Decimal("0.00")


class GoalCreate(GoalUpdate):
    current_amount: Amount = Decimal("0.00")


class GoalDeposit(BaseModel):
    amount: PositiveAmount


class GoalResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    title: str
    icon: str
    target_amount: Decimal
    current_amount: Decimal
    deadline: datetime.date | None
    monthly_payment: Decimal
    progress_percent: float
    remaining_amount: Decimal
    recommended_monthly_payment: Decimal | None
    is_achieved: bool
    is_overdue: bool
