import asyncio
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Query, UploadFile
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.db.session import get_db
from app.models.statement import Statement
from app.models.user import User
from app.schemas.statement import ConfirmStatement, StatementPreview, StatementResponse
from app.services import import_service
from app.services.statement_parser import StatementError, parse_statement

router = APIRouter(prefix="/imports", tags=["Импорт выписок"])
MAX_SIZE = 5 * 1024 * 1024


@router.post("/preview", summary="Проверить выписку без изменения баланса",
             status_code=201, response_model=StatementPreview)
async def preview_statement(
    file: UploadFile,
    unsigned_as_expense: bool = Query(False, description="Считать суммы без знака и типа расходами"),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
) -> StatementPreview:
    """Рубли, до 5 МБ и 1000 операций. Предпросмотр действует один час."""
    extension = Path(file.filename or "").suffix.lower().lstrip(".")
    try:
        if extension not in {"pdf", "xlsx", "csv"}:
            raise HTTPException(415, "Выберите CSV, XLSX или текстовый PDF.")
        data = await file.read(MAX_SIZE + 1)
    finally:
        await file.close()
    if len(data) > MAX_SIZE:
        raise HTTPException(413, "Файл больше 5 МБ.")
    if not data:
        raise HTTPException(422, "Файл пуст.")
    try:
        rows = await asyncio.to_thread(parse_statement, data, extension, unsigned_as_expense)
    except StatementError as exc:
        raise HTTPException(422, str(exc)) from exc
    batch = await import_service.preview(db, user.id, extension, rows)
    return StatementPreview.model_validate(batch)


@router.post("/{import_id}/confirm", summary="Добавить операции из выписки",
             status_code=200, response_model=StatementResponse)
async def confirm_statement(
    import_id: str,
    options: ConfirmStatement | None = None,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
) -> StatementResponse:
    """Дубли, переводы между своими счетами и строки из exclude_lines пропускаются."""
    excluded = options.exclude_lines if options else set()
    batch = await import_service.confirm(db, user.id, import_id, excluded)
    return StatementResponse.model_validate(batch)


@router.get("", summary="История подтверждённых и отменённых импортов",
            status_code=200, response_model=list[StatementResponse])
async def history(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
) -> list[StatementResponse]:
    batches = await db.scalars(select(Statement).where(
        Statement.user_id == user.id, Statement.status != "preview"
    ).order_by(Statement.created_at.desc()))
    return [StatementResponse.model_validate(batch) for batch in batches]


@router.delete("/{import_id}", summary="Сбросить предпросмотр или отменить импорт",
               status_code=204, response_model=None)
async def cancel_statement(
    import_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
) -> None:
    """Для подтверждённого импорта удаляет связанные операции и восстанавливает баланс."""
    await import_service.cancel(db, user.id, import_id)
