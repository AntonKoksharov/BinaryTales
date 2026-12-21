from collections import Counter
from datetime import datetime, timedelta, timezone
from decimal import Decimal

from fastapi import HTTPException
from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.category import Category, CategoryKeyword
from app.models.statement import Statement, StatementTransaction
from app.models.transaction import Transaction
from app.models.user import User
from app.schemas.statement import StatementRow
from app.services.achievement_service import award_completed, check_transactions
from app.services.category_rules import find_keywords
from app.services.notification_service import check_limit

PREVIEW_TTL = timedelta(hours=1)


async def clear_previews(db: AsyncSession) -> None:
    await db.execute(delete(Statement).where(
        Statement.status == "preview", Statement.created_at < datetime.now(timezone.utc) - PREVIEW_TTL
    ))


def operation_key(row: StatementRow | Transaction) -> tuple:
    return row.date, row.amount, row.type, " ".join(row.description.casefold().split())


async def mark_duplicates(db: AsyncSession, user_id: int, rows: list[StatementRow]) -> set[int]:
    dates = [row.date for row in rows]
    existing = await db.scalars(select(Transaction).where(
        Transaction.user_id == user_id, Transaction.date.between(min(dates), max(dates))
    ))
    # Две одинаковые покупки в один день могут быть реальными. Сравниваем число совпадений.
    counts = Counter(operation_key(tx) for tx in existing)
    duplicates = set()
    for row in rows:
        key = operation_key(row)
        if counts[key] > 0 and row.skip_reason != "transfer":
            duplicates.add(row.line)
            counts[key] -= 1
    return duplicates


def set_totals(batch: Statement, rows: list[StatementRow]) -> None:
    batch.count = len(rows)
    batch.income = sum((r.amount for r in rows if r.type == "income"), Decimal("0.00"))
    batch.expense = sum((r.amount for r in rows if r.type == "expense"), Decimal("0.00"))


async def preview(db: AsyncSession, user_id: int, extension: str, rows: list[StatementRow]) -> Statement:
    await clear_previews(db)
    duplicates = await mark_duplicates(db, user_id, rows)
    keywords = {"income": {}, "expense": {}}
    records = await db.execute(select(Category.type, CategoryKeyword.word, Category.id).join(
        CategoryKeyword, CategoryKeyword.category_id == Category.id
    ).where(Category.user_id == user_id, CategoryKeyword.user_id == user_id))
    for kind, word, category_id in records:
        keywords[kind][word] = category_id
    search_words = {kind: set(words) for kind, words in keywords.items()}
    for row in rows:
        if row.line in duplicates:
            row.skip_reason = "duplicate"
        words = keywords[row.type]
        matches = {words[word] for word in find_keywords(row.description, search_words[row.type])}
        if len(matches) == 1:
            row.category_id = matches.pop()

    batch = Statement(user_id=user_id, format=extension, rows=[row.model_dump(mode="json") for row in rows])
    set_totals(batch, [row for row in rows if not row.skip_reason])
    db.add(batch)
    await db.flush()
    return batch


async def claim(db: AsyncSession, user_id: int, batch_id: str, action: str) -> Statement:
    # Сначала берём блокировку на запись, затем проверяем дубли и баланс для этого пользователя.
    await db.execute(update(User).where(User.id == user_id).values(balance=User.balance))
    batch = await db.scalar(select(Statement).where(Statement.id == batch_id, Statement.user_id == user_id))
    if not batch:
        raise HTTPException(404, "Импорт не найден.")
    if batch.status == "cancelled" or (action == "confirm" and batch.status != "preview"):
        raise HTTPException(409, "Импорт уже обработан.")
    return batch


async def change_balance(db: AsyncSession, user_id: int, delta: Decimal) -> None:
    limit = Decimal("9999999999.99")
    value = func.round(User.balance + delta, 2)
    result = await db.execute(update(User).where(
        User.id == user_id, value.between(-limit, limit)
    ).values(balance=value))
    if not result.rowcount:
        raise HTTPException(409, "Сумма выходит за допустимые границы баланса.")


async def confirm(db: AsyncSession, user_id: int, batch_id: str, excluded: set[int]) -> Statement:
    batch = await claim(db, user_id, batch_id, "confirm")
    if batch.created_at.replace(tzinfo=timezone.utc) < datetime.now(timezone.utc) - PREVIEW_TTL:
        raise HTTPException(410, "Предпросмотр устарел. Загрузите файл заново.")
    rows = [StatementRow.model_validate(item) for item in batch.rows]
    if excluded - {row.line for row in rows}:
        raise HTTPException(422, "Неизвестный номер строки.")
    duplicates = await mark_duplicates(db, user_id, rows)
    if duplicates != {row.line for row in rows if row.skip_reason == "duplicate"}:
        raise HTTPException(409, "Список операций изменился. Загрузите выписку заново.")
    selected = [r for r in rows if not r.skip_reason and r.line not in excluded]
    if not selected:
        raise HTTPException(409, "Нет новых операций для импорта.")

    categories = await db.scalars(select(Category).where(Category.user_id == user_id))
    by_id = {category.id: category for category in categories}
    operations = []
    limits = set()
    for row in selected:
        if row.category_id is not None:
            category = by_id.get(row.category_id)
            if not category or category.type != row.type:
                raise HTTPException(409, "Категории изменились. Загрузите выписку заново.")
            if row.type == "expense":
                limits.add((category.id, row.date.replace(day=1)))
        operations.append(Transaction(
            user_id=user_id, category_id=row.category_id, date=row.date,
            description=row.description, amount=row.amount, type=row.type
        ))

    set_totals(batch, selected)
    await change_balance(db, user_id, batch.income - batch.expense)
    batch.status = "confirmed"
    batch.rows = []
    db.add_all(operations)
    await db.flush()
    db.add_all([StatementTransaction(transaction_id=tx.id, statement_id=batch.id) for tx in operations])
    await db.flush()
    for category_id, month in limits:
        await check_limit(db, user_id, by_id[category_id], month)
    await check_transactions(db, user_id)
    await award_completed(db, user_id, {"import": (1, 1)})
    return batch


async def cancel(db: AsyncSession, user_id: int, batch_id: str) -> None:
    batch = await claim(db, user_id, batch_id, "cancel")
    if batch.status == "preview":
        await db.delete(batch)
    else:
        ids = list(await db.scalars(select(StatementTransaction.transaction_id).where(
            StatementTransaction.statement_id == batch.id
        )))
        if len(ids) != batch.count:
            raise HTTPException(409, "Состав импорта изменился. Автоматическая отмена невозможна.")
        await db.execute(delete(StatementTransaction).where(StatementTransaction.statement_id == batch.id))
        removed = await db.execute(delete(Transaction).where(
            Transaction.user_id == user_id, Transaction.id.in_(ids)
        ))
        if removed.rowcount != batch.count:
            raise HTTPException(409, "Не удалось отменить импорт полностью.")
        await change_balance(db, user_id, batch.expense - batch.income)
        batch.status = "cancelled"
    await db.flush()
