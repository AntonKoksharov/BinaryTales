from datetime import date
from decimal import Decimal

from pydantic import BaseModel

from app.schemas.transaction import TransactionResponse


class DashboardDay(BaseModel):
    date: date
    income: Decimal = Decimal("0.00")
    expense: Decimal = Decimal("0.00")


class DashboardCategory(BaseModel):
    category_id: int | None
    category: str
    color: str
    amount: Decimal = Decimal("0.00")
    percentage: float = 0.0


class DashboardResponse(BaseModel):
    month: str
    daily_totals: list[DashboardDay]
    expenses_by_category: list[DashboardCategory]
    recent_transactions: list[TransactionResponse]
