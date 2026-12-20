from datetime import datetime, timezone
from decimal import Decimal
from fastapi import HTTPException
from sqlalchemy import select, update, func
from sqlalchemy.ext.asyncio import AsyncSession
from app.models.goal import Goal, GoalContribution
from app.models.user import User
from app.schemas.goal import GoalCreate

class GoalRepository:
    async def get_all(self, db: AsyncSession, user_id: int) -> list[Goal]:
        result = await db.execute(select(Goal).where(Goal.user_id == user_id, Goal.deleted_at.is_(None)))
        return list(result.scalars().all())

    async def get_by_id(self, db: AsyncSession, goal_id: int, user_id: int) -> Goal | None:
        result = await db.execute(select(Goal).where(
            Goal.id == goal_id, Goal.user_id == user_id, Goal.deleted_at.is_(None)
        ).with_for_update())
        return result.scalar_one_or_none()

    async def create(self, db: AsyncSession, user_id: int, goal_in: GoalCreate) -> Goal:
        goal = Goal(
            user_id=user_id,
            title=goal_in.title,
            icon=goal_in.icon,
            target_amount=goal_in.target_amount,
            current_amount=goal_in.current_amount,
            deadline=goal_in.deadline,
            monthly_payment=goal_in.monthly_payment
        )
        db.add(goal)
        await db.flush()
        await db.refresh(goal)
        return goal

    async def deposit(self, db: AsyncSession, goal: Goal, amount: Decimal) -> Goal:
        result = await db.execute(update(Goal).where(
            Goal.id == goal.id, Goal.user_id == goal.user_id, Goal.deleted_at.is_(None),
            Goal.current_amount <= Decimal("9999999999.99") - amount
        ).values(current_amount=func.round(Goal.current_amount + amount, 2)))
        if not result.rowcount:
            raise HTTPException(409, "Цель удалена или превышена допустимая сумма.")

        debit = await db.execute(update(User).where(
            User.id == goal.user_id, User.balance >= amount
        ).values(balance=func.round(User.balance - amount, 2)))
        if not debit.rowcount:
            raise HTTPException(409, "Недостаточно денег на балансе.")
        db.add(GoalContribution(goal_id=goal.id, amount=amount))
        await db.flush()
        await db.refresh(goal)
        return goal

    async def delete(self, db: AsyncSession, goal: Goal) -> None:
        result = await db.execute(update(Goal).where(
            Goal.id == goal.id, Goal.user_id == goal.user_id, Goal.deleted_at.is_(None)
        ).values(deleted_at=datetime.now(timezone.utc).replace(tzinfo=None)))
        if not result.rowcount:
            raise HTTPException(404, "Цель не найдена.")

        # Начальная сумма и старые вклады без истории не подтверждают списание с баланса.
        refund = await db.scalar(select(func.sum(GoalContribution.amount)).where(
            GoalContribution.goal_id == goal.id
        ))
        if refund:
            credit = await db.execute(update(User).where(
                User.id == goal.user_id, User.balance <= Decimal("9999999999.99") - refund
            ).values(balance=func.round(User.balance + refund, 2)))
            if not credit.rowcount:
                raise HTTPException(409, "После возврата будет превышен допустимый баланс.")


goal_repo = GoalRepository()
