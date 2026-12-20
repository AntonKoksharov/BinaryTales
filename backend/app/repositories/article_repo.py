import asyncio
import json
from pathlib import Path

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import defer

from app.models.article import Article, ArticleState
from app.schemas.article import ArticleCard, ArticleDetail


async def seed_articles(db: AsyncSession) -> None:
    path = Path(__file__).resolve().parents[1] / "data" / "articles.json"
    items = json.loads(await asyncio.to_thread(path.read_text, encoding="utf-8"))
    existing = set(await db.scalars(select(Article.slug)))
    for item in items:
        if item["slug"] not in existing:
            db.add(Article(**item))
    await db.flush()


async def list_articles(
    db: AsyncSession, user_id: int, category: str, q: str, saved: bool
) -> list[ArticleCard]:
    stmt = select(Article, ArticleState).outerjoin(ArticleState, (
        (ArticleState.article_id == Article.id) & (ArticleState.user_id == user_id)
    )).options(defer(Article.sections)).order_by(Article.id)
    if category != "all":
        stmt = stmt.where(Article.topic == category)
    if saved:
        stmt = stmt.where(ArticleState.is_saved.is_(True))

    # SQLite не учитывает регистр кириллицы в LIKE так же, как Python.
    query = q.strip().casefold().replace("ё", "е")
    cards = []
    for article, state in await db.execute(stmt):
        text = f"{article.title} {article.summary}".casefold().replace("ё", "е")
        if query and query not in text:
            continue
        card = ArticleCard.model_validate(article)
        if state:
            card.is_read = state.is_read
            card.is_saved = state.is_saved
        cards.append(card)
    return cards


async def get_article(db: AsyncSession, article_id: int) -> Article:
    article = await db.get(Article, article_id)
    if not article:
        raise HTTPException(404, "Статья не найдена.")
    return article


async def get_detail(db: AsyncSession, user_id: int, article_id: int) -> ArticleDetail:
    article = await get_article(db, article_id)
    detail = ArticleDetail.model_validate(article)
    state = await db.get(ArticleState, (user_id, article_id))
    if state:
        detail.is_read = state.is_read
        detail.is_saved = state.is_saved
    return detail


async def set_state(
    db: AsyncSession, user_id: int, article_id: int, *, read: bool = False, saved: bool | None = None
) -> ArticleCard:
    article = await get_article(db, article_id)
    state = await db.get(ArticleState, (user_id, article_id))
    if state is None:
        try:
            async with db.begin_nested():
                state = ArticleState(user_id=user_id, article_id=article_id)
                db.add(state)
        except IntegrityError:
            state = await db.get(ArticleState, (user_id, article_id))
            if state is None:
                raise
    if read:
        state.is_read = True
    if saved is not None:
        state.is_saved = saved
    await db.flush()
    card = ArticleCard.model_validate(article)
    card.is_saved = state.is_saved
    card.is_read = state.is_read
    return card
