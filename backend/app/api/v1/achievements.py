from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.db.session import get_db
from app.models.user import User
from app.schemas.achievement import AchievementState, AchievementsResponse
from app.services.achievement_service import get_achievements

router = APIRouter(prefix="/achievements", tags=["Достижения"])


@router.get("", summary="Достижения, прогресс и уровень пользователя", status_code=200,
            response_model=AchievementsResponse)
async def achievements(
    state: AchievementState | None = None,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
) -> AchievementsResponse:
    result = await get_achievements(db, user.id)
    if state:
        result.achievements = [item for item in result.achievements if item.state == state]
    return result
