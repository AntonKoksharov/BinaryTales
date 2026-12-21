from datetime import date
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from app.db.session import get_db
from app.api.deps import get_current_user
from app.models.notification import Notification
from app.models.user import User
from app.repositories.category_repo import category_repo
from app.schemas.category import CategoryCreate, CategoryResponse, CategoryUpdate, KeywordCreate
from app.models.category import Category, CategoryKeyword
from app.services.achievement_service import check_categories
from app.services.category_rules import normalize
from app.services.notification_service import check_limit

router = APIRouter(prefix="/categories", tags=["Категории"])

@router.get(
    "",
    summary="Список категорий пользователя",
    status_code=status.HTTP_200_OK,
    response_model=list[CategoryResponse],
    description="Возвращает системные и персональные категории пользователя с их лимитами и цветами."
)
async def get_categories(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
) -> list[CategoryResponse]:
    categories = await category_repo.get_all_by_user(db, current_user.id)
    return [CategoryResponse.model_validate(c) for c in categories]

@router.post(
    "",
    summary="Создание новой категории",
    status_code=status.HTTP_201_CREATED,
    response_model=CategoryResponse
)
async def create_category(
    cat_in: CategoryCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
) -> CategoryResponse:
    category = await category_repo.create(db, current_user.id, cat_in)
    await check_categories(db, current_user.id)
    return CategoryResponse.model_validate(category)


async def own_category(
    category_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
) -> Category:
    category = await category_repo.get_by_id(db, category_id)
    if not category or category.user_id != current_user.id:
        raise HTTPException(404, "Личная категория не найдена.")
    await db.refresh(category, attribute_names=["keyword_rows"])
    return category


@router.put("/{category_id}", summary="Сохранить изменения категории", status_code=200, response_model=CategoryResponse)
@router.patch("/{category_id}", summary="Изменить категорию", status_code=200, response_model=CategoryResponse)
async def update_category(
    changes: CategoryUpdate,
    category: Category = Depends(own_category),
    db: AsyncSession = Depends(get_db)
) -> CategoryResponse:
    for field, value in changes.model_dump(exclude_unset=True).items():
        setattr(category, field, value)
    if changes.monthly_limit is not None:
        category.limit_set = changes.monthly_limit > 0
    await db.flush()
    if changes.monthly_limit is not None:
        await db.refresh(category, attribute_names=["monthly_limit"])
        await check_categories(db, category.user_id)
        await check_limit(db, category.user_id, category, date.today())
    return CategoryResponse.model_validate(category)


@router.delete("/{category_id}", summary="Удалить категорию и сохранить операции", status_code=204, response_model=None)
async def delete_category(
    category: Category = Depends(own_category),
    db: AsyncSession = Depends(get_db)
) -> None:
    # SQLite может повторно выдать этот id новой категории.
    await db.execute(update(Notification).where(
        Notification.user_id == category.user_id,
        Notification.event_key.startswith(f"limit:{category.id}:")
    ).values(event_key=None))
    await db.delete(category)
    await db.flush()
    await check_categories(db, category.user_id)


@router.post("/{category_id}/keywords", summary="Добавить ключевое слово", status_code=201,
             response_model=CategoryResponse)
async def add_keyword(
    data: KeywordCreate,
    category: Category = Depends(own_category),
    db: AsyncSession = Depends(get_db)
) -> CategoryResponse:
    word = normalize(data.word)
    if not word:
        raise HTTPException(422, "Введите слово или фразу.")
    if await db.get(CategoryKeyword, (category.user_id, word)):
        raise HTTPException(409, "Это слово уже используется в одной из ваших категорий.")
    category.keyword_rows.append(CategoryKeyword(user_id=category.user_id, word=word))
    try:
        await db.flush()
    except IntegrityError as exc:
        raise HTTPException(409, "Не удалось добавить слово. Обновите список категорий.") from exc
    return CategoryResponse.model_validate(category)


@router.delete("/{category_id}/keywords", summary="Удалить ключевое слово", status_code=200,
               response_model=CategoryResponse)
async def delete_keyword(
    word: str = Query(min_length=1, max_length=80),
    category: Category = Depends(own_category),
    db: AsyncSession = Depends(get_db)
) -> CategoryResponse:
    keyword = await db.get(CategoryKeyword, (category.user_id, normalize(word)))
    if not keyword or keyword.category_id != category.id:
        raise HTTPException(404, "Слово не найдено в категории.")
    category.keyword_rows.remove(keyword)
    await db.flush()
    return CategoryResponse.model_validate(category)
