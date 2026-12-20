from calendar import monthrange
from datetime import date, datetime, time, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.category import Category
from app.models.notification import Notification
from app.models.transaction import Transaction
from app.models.user import User
from app.models.user_preferences import UserPreferences


async def notify(db: AsyncSession, user_id: int, key: str, kind: str, title: str, text: str) -> None:
    existing = select(Notification.id).where(Notification.user_id == user_id, Notification.event_key == key)
    if await db.scalar(existing):
        return
    try:
        async with db.begin_nested():
            db.add(Notification(user_id=user_id, event_key=key, type=kind, title=title, text=text))
    except IntegrityError:
        # Другой процесс мог успеть отправить то же уведомление.
        if not await db.scalar(existing):
            raise


async def check_limit(db: AsyncSession, user_id: int, category: Category, day: date) -> None:
    if category.type != "expense" or category.monthly_limit <= 0:
        return
    preferences = await db.get(UserPreferences, user_id)
    if preferences and not preferences.limit_alerts:
        return

    first = day.replace(day=1)
    last = day.replace(day=monthrange(day.year, day.month)[1])
    spent = await db.scalar(select(func.sum(Transaction.amount)).where(
        Transaction.user_id == user_id, Transaction.category_id == category.id,
        Transaction.type == "expense", Transaction.date.between(first, last)
    ))
    if spent and spent > category.monthly_limit:
        await notify(db, user_id, f"limit:{category.id}:{first}", "limit", "Превышен лимит",
                     f"«{category.name}» за {day:%m.%Y}: потрачено {spent:.2f} ₽ при лимите {category.monthly_limit:.2f} ₽.")


async def weekly_reports(db: AsyncSession, today: date) -> None:
    monday = today - timedelta(days=today.weekday())
    start = monday - timedelta(days=7)
    end = monday - timedelta(days=1)
    key = f"report:{start}"
    sent = select(Notification.user_id).where(Notification.event_key == key)
    users = await db.scalars(select(User.id).outerjoin(UserPreferences).where(
        User.created_at < datetime.combine(monday, time.min, tzinfo=timezone.utc),
        UserPreferences.weekly_report.is_not(False), User.id.not_in(sent)
    ))
    for user_id in users:
        rows = await db.execute(select(Transaction.type, func.sum(Transaction.amount)).where(
            Transaction.user_id == user_id, Transaction.date.between(start, end)
        ).group_by(Transaction.type))
        totals = dict(rows.all())
        income = totals.get("income", 0)
        expense = totals.get("expense", 0)
        await notify(db, user_id, key, "report", f"Отчёт за {start:%d.%m.%Y} – {end:%d.%m.%Y}",
                     f"Доходы: {income:.2f} ₽. Расходы: {expense:.2f} ₽. Разница: {income - expense:.2f} ₽.")
