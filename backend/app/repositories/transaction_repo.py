from calendar import monthrange
from datetime import date
from decimal import Decimal
from sqlalchemy import select, func
from sqlalchemy.orm import selectinload
from sqlalchemy.ext.asyncio import AsyncSession
from app.models.category import Category
from app.models.transaction import Transaction
from app.schemas.transaction import TransactionCreate

class TransactionRepository:
    async def get_all(
        self,
        db: AsyncSession,
        user_id: int,
        category_id: int | None = None,
        tx_type: str | None = None,
        limit: int = 50,
        offset: int = 0
    ) -> list[Transaction]:
        stmt = (
            select(Transaction)
            .options(selectinload(Transaction.category))
            .where(Transaction.user_id == user_id)
            .order_by(Transaction.date.desc(), Transaction.id.desc())
        )
        if category_id:
            stmt = stmt.where(Transaction.category_id == category_id)
        if tx_type:
            stmt = stmt.where(Transaction.type == tx_type)
        
        stmt = stmt.limit(limit).offset(offset)
        result = await db.execute(stmt)
        return list(result.scalars().all())

    async def get_by_id(self, db: AsyncSession, user_id: int, transaction_id: int) -> Transaction | None:
        result = await db.execute(select(Transaction).where(
            Transaction.id == transaction_id, Transaction.user_id == user_id
        ))
        return result.scalar_one_or_none()

    async def create(self, db: AsyncSession, user_id: int, tx_in: TransactionCreate) -> Transaction:
        tx = Transaction(
            user_id=user_id,
            category_id=tx_in.category_id,
            amount=tx_in.amount,
            type=tx_in.type,
            description=tx_in.description,
            date=tx_in.date or date.today()
        )
        db.add(tx)
        await db.flush()
        await db.refresh(tx, attribute_names=["category"])
        return tx

    async def update_category(self, db: AsyncSession, tx: Transaction, category_id: int | None) -> Transaction:
        tx.category_id = category_id
        await db.flush()
        await db.refresh(tx, attribute_names=["category"])
        return tx

    async def get_totals(
        self, db: AsyncSession, user_id: int, *, month: date | None = None
    ) -> dict[str, Decimal]:
        filters = [Transaction.user_id == user_id]
        if month is not None:
            last_day = monthrange(month.year, month.month)[1]
            filters.append(Transaction.date.between(month.replace(day=1), month.replace(day=last_day)))

        income_stmt = select(func.coalesce(func.sum(Transaction.amount), 0)).where(
            *filters,
            Transaction.type == "income"
        )
        expense_stmt = select(func.coalesce(func.sum(Transaction.amount), 0)).where(
            *filters,
            Transaction.type == "expense"
        )
        
        income_res = await db.execute(income_stmt)
        expense_res = await db.execute(expense_stmt)
        
        total_income = Decimal(str(income_res.scalar() or 0))
        total_expense = Decimal(str(expense_res.scalar() or 0))
        
        return {
            "total_income": total_income,
            "total_expense": total_expense,
            "net_savings": total_income - total_expense
        }

    async def get_monthly_breakdown(
        self, db: AsyncSession, user_id: int, first_day: date, last_day: date
    ) -> list[tuple[date, str, int | None, str | None, str | None, Decimal]]:
        stmt = (
            select(
                Transaction.date, Transaction.type, Category.id, Category.name, Category.color,
                func.sum(Transaction.amount)
            )
            .outerjoin(Category, (Transaction.category_id == Category.id) & (
                (Category.user_id == user_id) | Category.user_id.is_(None)
            ))
            .where(Transaction.user_id == user_id, Transaction.date.between(first_day, last_day))
            .where(Transaction.type.in_(("income", "expense")))
            .group_by(Transaction.date, Transaction.type, Category.id, Category.name, Category.color)
        )
        result = await db.execute(stmt)
        return [
            (day, tx_type, category_id, name, color, Decimal(str(amount)))
            for day, tx_type, category_id, name, color, amount in result.tuples().all()
        ]

    async def get_expenses_by_category(self, db: AsyncSession, user_id: int) -> list[dict]:
        """Агрегация расходов по категориям для круговой диаграммы"""
        stmt = (
            select(
                Category.name,
                Category.color,
                func.coalesce(func.sum(Transaction.amount), 0).label("total")
            )
            .join(Category, Transaction.category_id == Category.id)
            .where(Transaction.user_id == user_id, Transaction.type == "expense")
            .group_by(Category.name, Category.color)
        )
        result = await db.execute(stmt)
        return [{"category": row[0], "color": row[1], "amount": Decimal(str(row[2]))} for row in result.all()]

transaction_repo = TransactionRepository()
