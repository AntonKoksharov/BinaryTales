from calendar import monthrange
from datetime import date
from decimal import Decimal

from sqlalchemy.ext.asyncio import AsyncSession

from app.repositories.transaction_repo import transaction_repo
from app.schemas.analytics import DashboardCategory, DashboardDay, DashboardResponse
from app.schemas.transaction import TransactionResponse


async def get_dashboard(db: AsyncSession, user_id: int, month: date) -> DashboardResponse:
    first_day = month.replace(day=1)
    days_in_month = monthrange(month.year, month.month)[1]
    last_day = month.replace(day=days_in_month)
    dates = [first_day.replace(day=number) for number in range(1, days_in_month + 1)]
    daily_totals = {day: DashboardDay(date=day) for day in dates}
    expenses: dict[int | None, DashboardCategory] = {}

    breakdown = await transaction_repo.get_monthly_breakdown(db, user_id, first_day, last_day)
    for day, tx_type, category_id, name, color, amount in breakdown:
        if tx_type == "income":
            daily_totals[day].income += amount
            continue

        daily_totals[day].expense += amount
        if category_id not in expenses:
            expenses[category_id] = DashboardCategory(
                category_id=category_id, category=name or "Без категории", color=color or "#94A3B8"
            )
        expenses[category_id].amount += amount

    total_expense = sum((item.amount for item in expenses.values()), Decimal("0.00"))
    if total_expense > 0:
        for item in expenses.values():
            item.percentage = float(round(item.amount * 100 / total_expense, 1))

    recent = await transaction_repo.get_all(db, user_id, limit=5)
    return DashboardResponse(
        month=first_day.isoformat()[:7],
        daily_totals=list(daily_totals.values()),
        expenses_by_category=sorted(
            expenses.values(), key=lambda item: (-item.amount, item.category, item.category_id or 0)
        ),
        recent_transactions=[TransactionResponse.model_validate(tx) for tx in recent],
    )
