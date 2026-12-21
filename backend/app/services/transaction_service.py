from datetime import date
from decimal import Decimal
from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from app.models.category import Category, CategoryKeyword
from app.models.user import User
from app.models.transaction import Transaction
from app.repositories.category_repo import category_repo
from app.repositories.transaction_repo import transaction_repo
from app.repositories.user_repo import user_repo
from app.schemas.transaction import TransactionCreate, TransactionSummary
from app.services.notification_service import notify, check_limit
from app.services.achievement_service import check_transactions
from app.services.category_rules import find_keywords

class TransactionService:
    async def create_transaction(
        self,
        db: AsyncSession,
        user: User,
        tx_in: TransactionCreate
    ) -> Transaction:
        if "category_id" not in tx_in.model_fields_set:
            category_id = await self.guess_category_id(db, user.id, tx_in.type, tx_in.description)
            tx_in = tx_in.model_copy(update={"category_id": category_id})
        else:
            await self.check_category(db, user.id, tx_in.type, tx_in.category_id)

        delta = tx_in.amount if tx_in.type == "income" else -tx_in.amount
        await user_repo.update_balance(db, user.id, delta)
        tx = await transaction_repo.create(db, user.id, tx_in)

        if tx.type == "income":
            await notify(db, user.id, f"income:{tx.id}", "transaction", "Поступление средств",
                         f"Зачислено {tx.amount:.2f} ₽. {tx.description}".strip())
        elif tx.category:
            await check_limit(db, user.id, tx.category, tx.date)
        await check_transactions(db, user.id)
        return tx

    async def guess_category_id(
        self, db: AsyncSession, user_id: int, tx_type: str, description: str
    ) -> int | None:
        if not description.strip():
            return None
        rows = await db.execute(
            select(CategoryKeyword.word, CategoryKeyword.category_id).join(Category).where(
                CategoryKeyword.user_id == user_id, Category.user_id == user_id, Category.type == tx_type
            )
        )
        keywords = dict(rows.all())
        matches = {keywords[word] for word in find_keywords(description, set(keywords))}
        return next(iter(matches)) if len(matches) == 1 else None

    async def check_category(
        self, db: AsyncSession, user_id: int, tx_type: str, category_id: int | None
    ) -> None:
        if category_id is None:
            return
        category = await category_repo.get_by_id(db, category_id)
        if not category or category.user_id not in (None, user_id) or category.type != tx_type:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Выбери доступную категорию для этого типа операции."
            )

    async def update_category(
        self, db: AsyncSession, user: User, transaction_id: int, category_id: int | None
    ) -> Transaction:
        tx = await transaction_repo.get_by_id(db, user.id, transaction_id)
        if not tx:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Операция не найдена.")

        await self.check_category(db, user.id, tx.type, category_id)
        tx = await transaction_repo.update_category(db, tx, category_id)
        if tx.category:
            await check_limit(db, user.id, tx.category, tx.date)
        await check_transactions(db, user.id)
        return tx

    async def get_summary(self, db: AsyncSession, user: User, month: date) -> TransactionSummary:
        totals = await transaction_repo.get_totals(db, user.id, month=month)

        return TransactionSummary(
            total_balance=user.balance,
            total_income=totals["total_income"],
            total_expense=totals["total_expense"],
            saved_amount=totals["net_savings"] if totals["net_savings"] > 0 else Decimal("0.00")
        )

transaction_service = TransactionService()
