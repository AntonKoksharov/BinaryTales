from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.db.session import get_db
from app.models.notification import Notification
from app.models.user import User
from app.schemas.notification import NotificationResponse

router = APIRouter(prefix="/notifications", tags=["Уведомления"])


@router.get("", summary="Получить уведомления", status_code=200, response_model=list[NotificationResponse])
async def get_notifications(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
) -> list[NotificationResponse]:
    items = await db.scalars(select(Notification).where(Notification.user_id == user.id)
                             .order_by(Notification.created_at.desc(), Notification.id.desc()))
    return [NotificationResponse.model_validate(item) for item in items]


@router.post("/read-all", summary="Прочитать все уведомления", status_code=204, response_model=None)
async def read_all(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
) -> None:
    await db.execute(update(Notification).where(Notification.user_id == user.id).values(is_read=True))


@router.post("/{notification_id}/read", summary="Прочитать уведомление", status_code=200,
             response_model=NotificationResponse)
async def read_notification(
    notification_id: int,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
) -> NotificationResponse:
    item = await db.scalar(select(Notification).where(
        Notification.id == notification_id, Notification.user_id == user.id
    ))
    if not item:
        raise HTTPException(404, "Уведомление не найдено.")
    item.is_read = True
    await db.flush()
    return NotificationResponse.model_validate(item)
