from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.db.session import get_db
from app.models.user import User
from app.repositories import article_repo
from app.schemas.article import ArticleCard, ArticleDetail
from app.services.achievement_service import check_reading

router = APIRouter(prefix="/articles", tags=["База знаний"])


@router.get("", summary="Карточки статей", status_code=200, response_model=list[ArticleCard])
async def articles(
    category: str = Query("all", max_length=40, description="all, budget, invest, debts или passive"),
    q: str = Query("", max_length=100, description="Поиск по названию и краткому описанию"),
    saved: bool = Query(False, description="Только сохранённые статьи"),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
) -> list[ArticleCard]:
    return await article_repo.list_articles(db, user.id, category, q, saved)


@router.get("/{article_id}", summary="Полный текст и источник статьи", status_code=200, response_model=ArticleDetail)
async def article_detail(
    article_id: int,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
) -> ArticleDetail:
    return await article_repo.get_detail(db, user.id, article_id)


@router.post("/{article_id}/read", summary="Отметить статью прочитанной", status_code=200, response_model=ArticleCard)
async def mark_as_read(
    article_id: int,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
) -> ArticleCard:
    card = await article_repo.set_state(db, user.id, article_id, read=True)
    await check_reading(db, user.id)
    return card


@router.put("/{article_id}/bookmark", summary="Добавить закладку", status_code=200, response_model=ArticleCard)
async def add_bookmark(
    article_id: int,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
) -> ArticleCard:
    return await article_repo.set_state(db, user.id, article_id, saved=True)


@router.delete("/{article_id}/bookmark", summary="Убрать закладку", status_code=200, response_model=ArticleCard)
async def remove_bookmark(
    article_id: int,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
) -> ArticleCard:
    return await article_repo.set_state(db, user.id, article_id, saved=False)
