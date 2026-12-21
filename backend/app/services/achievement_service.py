from datetime import date
from typing import NamedTuple

from sqlalchemy import case, extract, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.achievement import UserAchievement
from app.models.article import ArticleState
from app.models.category import Category
from app.models.goal import Goal
from app.models.transaction import Transaction
from app.models.statement import Statement
from app.models.user import User
from app.schemas.achievement import AchievementResponse, AchievementsResponse
from app.services.notification_service import notify


class Award(NamedTuple):
    id: int
    title: str
    description: str
    medal: str
    icon: str


XP = {"bronze": 20, "silver": 40, "gold": 60, "blue": 80}
LEVEL_SIZE = 100
AWARDS = {
    "reader": Award(12, "Мудрый инвестор", "Прочитать 5 разных статей", "silver", "book-open"),
    "first_goal": Award(1, "Первая копилка", "Создать первую финансовую цель", "bronze", "target"),
    "goal_reached": Award(2, "Цель достигнута", "Накопить всю сумму на одну цель", "silver", "check"),
    "savings": Award(3, "Копилка растёт", "Накопить 50 000 ₽ в целях", "silver", "trending-up"),
    "million": Award(4, "Миллионер", "Накопить 1 000 000 ₽ в целях", "gold", "dollar-sign"),
    "first_tx": Award(5, "Первый шаг", "Добавить первую операцию", "bronze", "check"),
    "control": Award(6, "Финансовый контроль", "Добавить 50 операций", "silver", "calendar"),
    "economy": Award(7, "Суперэконом", "Сберечь более 10 000 ₽ за завершённый месяц", "gold", "dollar-sign"),
    "cafe": Award(8, "Отказ от лишнего", "Неделя без трат в категории «Кафе и рестораны»", "blue", "ban"),
    "planner": Award(9, "Планировщик", "Задать свои лимиты для всех категорий расходов", "silver", "sliders"),
    "import": Award(11, "Импортёр", "Загрузить первую банковскую выписку", "silver", "check"),
    "organizer": Award(10, "Организатор", "Создать 5 своих категорий", "bronze", "tag"),
}

Progress = dict[str, tuple[int, int]]


async def award_completed(db: AsyncSession, user_id: int, progress: Progress) -> None:
    received = set(await db.scalars(select(UserAchievement.code).where(UserAchievement.user_id == user_id)))
    for code, (done, total) in progress.items():
        if done < total or code in received:
            continue
        award = AWARDS[code]
        try:
            async with db.begin_nested():
                db.add(UserAchievement(user_id=user_id, code=code, xp=XP[award.medal]))
        except IntegrityError:
            if await db.get(UserAchievement, (user_id, code)):
                continue
            raise
        if code != "goal_reached":
            await notify(db, user_id, code, "achievement", award.title, f"Получено достижение «{award.title}».")


async def check_goals(db: AsyncSession, user_id: int, changed: Goal | None = None) -> Progress:
    goals = (await db.scalars(select(Goal).where(Goal.user_id == user_id, Goal.deleted_at.is_(None)))).all()
    saved = int(sum(goal.current_amount for goal in goals))
    completed = [goal for goal in goals if goal.current_amount >= goal.target_amount]
    progress = {
        "first_goal": (len(goals), 1),
        "goal_reached": (len(completed), 1),
        "savings": (saved, 50000),
        "million": (saved, 1000000),
    }
    await award_completed(db, user_id, progress)
    # Опыт выдаём один раз, уведомление сохраняем для каждой завершённой цели.
    if changed is not None and changed.current_amount >= changed.target_amount:
        await notify(db, user_id, f"goal:{changed.id}", "achievement", "Цель достигнута",
                     f"Вы накопили {changed.target_amount:.2f} ₽ на цель «{changed.title}».")
    return progress


async def check_categories(db: AsyncSession, user_id: int) -> Progress:
    rows = (await db.execute(select(
        Category.type, Category.default_name, Category.limit_set, Category.monthly_limit
    ).where(Category.user_id == user_id))).all()
    expenses = [row for row in rows if row.type == "expense"]
    limits = sum(row.limit_set and row.monthly_limit > 0 for row in expenses)
    custom = sum(row.default_name is None for row in rows)
    progress = {"planner": (limits, max(1, len(expenses))), "organizer": (custom, 5)}
    await award_completed(db, user_id, progress)
    return progress


async def check_transactions(db: AsyncSession, user_id: int) -> Progress:
    today = date.today()
    own = Transaction.user_id == user_id
    count = await db.scalar(select(func.count(Transaction.id)).where(own))
    net = case((Transaction.type == "income", Transaction.amount), else_=-Transaction.amount)
    successful_month = await db.scalar(select(func.sum(net)).where(
        own, Transaction.date < today.replace(day=1)
    ).group_by(extract("year", Transaction.date), extract("month", Transaction.date))
      .having(func.round(func.sum(net), 2) > 10000).limit(1))

    cafe_ids = list(await db.scalars(select(Category.id).where(
        Category.user_id == user_id, Category.default_name == "Кафе и рестораны"
    )))
    days = 0
    if cafe_ids:
        # Отсчёт начинается с первого расхода или со дня после последнего посещения кафе.
        expenses = [own, Transaction.type == "expense", Transaction.date <= today]
        first = await db.scalar(select(func.min(Transaction.date)).where(*expenses))
        last_visit = await db.scalar(select(func.max(Transaction.date)).where(
            *expenses, Transaction.category_id.in_(cafe_ids)
        ))
        if first:
            registered = await db.scalar(select(User.created_at).where(User.id == user_id))
            days = (today - max(first, registered.date())).days
            if last_visit:
                days = min(days, (today - last_visit).days - 1)
            days = max(0, days)

    progress = {
        "first_tx": (count, 1), "control": (count, 50),
        "economy": (int(successful_month is not None), 1), "cafe": (days, 7)
    }
    await award_completed(db, user_id, progress)
    return progress


async def check_reading(db: AsyncSession, user_id: int) -> Progress:
    count = await db.scalar(select(func.count()).select_from(ArticleState).where(
        ArticleState.user_id == user_id, ArticleState.is_read.is_(True)
    ))
    progress = {"reader": (count, 5)}
    await award_completed(db, user_id, progress)
    return progress


async def get_achievements(db: AsyncSession, user_id: int) -> AchievementsResponse:
    progress = await check_reading(db, user_id)
    progress.update(await check_goals(db, user_id))
    progress.update(await check_transactions(db, user_id))
    progress.update(await check_categories(db, user_id))
    imported = await db.scalar(select(Statement.id).where(
        Statement.user_id == user_id, Statement.status == "confirmed"
    ).limit(1))
    progress["import"] = (int(imported is not None), 1)
    rows = await db.execute(select(UserAchievement.code, UserAchievement.xp).where(UserAchievement.user_id == user_id))
    received = dict(rows.all())
    items = []
    for code, award in AWARDS.items():
        done, total = progress[code]
        state = "active" if done else "locked"
        if code in received:
            done = total
            state = "received"
        items.append(AchievementResponse(
            id=award.id, title=award.title, description=award.description, state=state,
            done=done, total=total, medal=award.medal, icon=award.icon, xp=XP[award.medal]
        ))
    levels, score = divmod(sum(received.values()), LEVEL_SIZE)
    return AchievementsResponse(level=levels + 1, score=score, max=LEVEL_SIZE,
                                xp_to_next_level=LEVEL_SIZE - score, achievements=items)
