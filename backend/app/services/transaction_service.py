from datetime import date
from decimal import Decimal
from fastapi import HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession
from app.models.user import User
from app.models.transaction import Transaction
from app.repositories.category_repo import category_repo
from app.repositories.transaction_repo import transaction_repo
from app.repositories.user_repo import user_repo
from app.schemas.transaction import TransactionCreate, TransactionSummary

class TransactionService:
    async def create_transaction(
        self,
        db: AsyncSession,
        user: User,
        tx_in: TransactionCreate
    ) -> Transaction:
        if tx_in.category_id is not None:
            category = await category_repo.get_by_id(db, tx_in.category_id)
            if not category or category.user_id not in (None, user.id) or category.type != tx_in.type:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Выбери доступную категорию для этого типа операции."
                )

        tx = await transaction_repo.create(db, user.id, tx_in)
        delta = tx_in.amount if tx_in.type == "income" else -tx_in.amount
        await user_repo.update_balance(db, user.id, delta)

        return tx

    async def get_summary(self, db: AsyncSession, user: User) -> TransactionSummary:
        totals = await transaction_repo.get_totals(db, user.id, month=date.today())

        return TransactionSummary(
            total_balance=user.balance,
            total_income=totals["total_income"],
            total_expense=totals["total_expense"],
            saved_amount=totals["net_savings"] if totals["net_savings"] > 0 else Decimal("0.00")
        )

transaction_service = TransactionService()
