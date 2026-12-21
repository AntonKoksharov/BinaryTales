from datetime import date
from decimal import Decimal, ROUND_CEILING

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession
from app.db.session import get_db
from app.api.deps import get_current_user
from app.models.goal import Goal
from app.models.user import User
from app.repositories.goal_repo import goal_repo
from app.schemas.goal import GoalCreate, GoalDeposit, GoalResponse, GoalUpdate
from app.services.achievement_service import check_goals

router = APIRouter(prefix="/goals", tags=["Цели и копилки"])


def goal_response(goal: Goal) -> GoalResponse:
    today = date.today()
    remaining = max(Decimal("0.00"), goal.target_amount - goal.current_amount)
    achieved = remaining == 0
    overdue = not achieved and goal.deadline is not None and goal.deadline < today
    recommended = None
    if achieved:
        recommended = Decimal("0.00")
    elif goal.deadline and not overdue:
        months = (goal.deadline.year - today.year) * 12 + goal.deadline.month - today.month
        if goal.deadline.day > today.day:
            months += 1
        recommended = (remaining / max(1, months)).quantize(Decimal("0.01"), rounding=ROUND_CEILING)
    percent = 100.0 if achieved else min(99.9, round(float(goal.current_amount * 100 / goal.target_amount), 1))
    return GoalResponse(
        id=goal.id, user_id=goal.user_id, title=goal.title, icon=goal.icon,
        target_amount=goal.target_amount, current_amount=goal.current_amount,
        deadline=goal.deadline, monthly_payment=goal.monthly_payment, progress_percent=percent,
        remaining_amount=remaining, recommended_monthly_payment=recommended,
        is_achieved=achieved, is_overdue=overdue
    )


async def own_goal(
    goal_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
) -> Goal:
    goal = await goal_repo.get_by_id(db, goal_id, current_user.id)
    if not goal:
        raise HTTPException(404, "Цель не найдена.")
    return goal


@router.get(
    "",
    summary="Список финансовых целей",
    status_code=status.HTTP_200_OK,
    response_model=list[GoalResponse]
)
async def get_goals(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
) -> list[GoalResponse]:
    goals = await goal_repo.get_all(db, current_user.id)
    return [goal_response(goal) for goal in goals]


@router.post(
    "",
    summary="Создание новой финансовой цели",
    status_code=status.HTTP_201_CREATED,
    response_model=GoalResponse
)
async def create_goal(
    goal_in: GoalCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
) -> GoalResponse:
    goal = await goal_repo.create(db, current_user.id, goal_in)
    await check_goals(db, current_user.id, goal)
    return goal_response(goal)


@router.put("/{goal_id}", summary="Изменить параметры цели", status_code=200, response_model=GoalResponse)
async def update_goal(
    changes: GoalUpdate,
    goal: Goal = Depends(own_goal),
    db: AsyncSession = Depends(get_db)
) -> GoalResponse:
    if goal.current_amount >= goal.target_amount:
        await check_goals(db, goal.user_id)
    for name, value in changes.model_dump(exclude_unset=True).items():
        setattr(goal, name, value)
    await db.flush()
    await check_goals(db, goal.user_id, goal)
    return goal_response(goal)


@router.delete("/{goal_id}", summary="Удалить цель и вернуть подтверждённые взносы",
               status_code=204, response_model=None)
async def delete_goal(
    goal: Goal = Depends(own_goal),
    db: AsyncSession = Depends(get_db)
) -> None:
    """Начальная сумма и пополнения до появления истории на баланс не зачисляются."""
    await check_goals(db, goal.user_id)
    await goal_repo.delete(db, goal)


@router.post(
    "/{goal_id}/deposit",
    summary="Пополнение финансовой цели",
    status_code=status.HTTP_200_OK,
    response_model=GoalResponse,
    description="Увеличивает накопленную сумму цели и списывает средства с баланса пользователя."
)
async def deposit_to_goal(
    deposit_in: GoalDeposit,
    goal: Goal = Depends(own_goal),
    db: AsyncSession = Depends(get_db)
) -> GoalResponse:
    await goal_repo.deposit(db, goal, deposit_in.amount)
    await check_goals(db, goal.user_id, goal)
    return goal_response(goal)
