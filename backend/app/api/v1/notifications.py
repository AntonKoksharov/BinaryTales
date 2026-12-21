from calendar import monthrange
from datetime import date, timedelta

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.db.session import get_db
from app.models.notification import Notification
from app.models.user import User
from app.schemas.notification import NotificationResponse, NotificationTarget
from app.services.achievement_service import AWARDS

router = APIRouter(prefix="/notifications", tags=["Уведомления"])


def notification_response(item: Notification) -> NotificationResponse:
    response = NotificationResponse.model_validate(item)
    # Старые уведомления уже содержат привязку к событию в event_key.
    key = item.event_key or ""
    if item.type == "transaction" and key.startswith("income:"):
        response.target = NotificationTarget(page="operations", id=int(key.split(":")[1]))
    elif item.type == "achievement":
        code = "goal_reached" if key.startswith("goal:") else key
        award = AWARDS.get(code)
        response.target = NotificationTarget(page="achievements", id=award.id if award else None)
    elif item.type == "limit":
        response.target = NotificationTarget(page="categories")
        if key.startswith("limit:"):
            _, category_id, month = key.split(":")
            first = date.fromisoformat(month)
            last = first.replace(day=monthrange(first.year, first.month)[1])
            response.target = NotificationTarget(page="categories", id=int(category_id), date_from=first, date_to=last)
    elif item.type == "report" and key.startswith("report:"):
        first = date.fromisoformat(key.split(":")[1])
        response.target = NotificationTarget(
            page="analytics", id=item.id, date_from=first, date_to=first + timedelta(days=6)
        )
    return response


@router.get("", summary="Получить уведомления", status_code=200, response_model=list[NotificationResponse])
async def get_notifications(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
) -> list[NotificationResponse]:
    items = await db.scalars(select(Notification).where(Notification.user_id == user.id)
                             .order_by(Notification.created_at.desc(), Notification.id.desc()))
    return [notification_response(item) for item in items]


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
    return notification_response(item)
