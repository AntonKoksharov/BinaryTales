import asyncio
import logging
from datetime import date
from contextlib import asynccontextmanager, suppress
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.exception_handlers import request_validation_exception_handler
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from app.core.config import settings
from app.schemas.user import MIN_PASSWORD_LENGTH
from app.db.session import init_db, AsyncSessionLocal
from app.services.import_service import clear_previews
from app.services.notification_service import weekly_reports
from app.api.v1.router import api_v1_router


async def report_loop():
    while True:
        try:
            async with AsyncSessionLocal.begin() as db:
                await clear_previews(db)
                await weekly_reports(db, date.today())
        except Exception:
            logging.exception("Ошибка очистки предпросмотров или создания еженедельных отчётов")
        await asyncio.sleep(3600)


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Автоматически создаем таблицы в БД при старте приложения
    await init_db()
    reports = asyncio.create_task(report_loop())
    try:
        yield
    finally:
        reports.cancel()
        with suppress(asyncio.CancelledError):
            await reports

app = FastAPI(
    title=settings.PROJECT_NAME,
    version="1.0.0",
    description="Бэкенд REST API интеллектуальной платформы личных финансов «ФинСмарт».",
    lifespan=lifespan
)

@app.exception_handler(RequestValidationError)
async def auth_validation_error(request: Request, exc: RequestValidationError):
    if not request.url.path.startswith(f"{settings.API_V1_PREFIX}/auth/"):
        return await request_validation_exception_handler(request, exc)

    error = exc.errors()[0]
    field = error["loc"][-1]
    if field == "current_password":
        message = "Укажите текущий пароль."
    elif field == "phone":
        message = "Проверьте номер телефона. Допустимы цифры, пробелы, скобки, дефис и плюс в начале."
    elif field in ("password", "new_password"):
        if error["type"] == "string_too_short":
            message = f"Пароль должен содержать не менее {MIN_PASSWORD_LENGTH} символов."
        elif error["type"] == "string_too_long":
            message = "Пароль слишком длинный. Допустимо до 72 байт в UTF-8."
        else:
            message = "Введите пароль."
    elif field == "username":
        message = "Введите логин длиной от 3 до 50 символов."
    elif field == "full_name":
        message = "Имя должно быть строкой длиной до 100 символов."
    else:
        message = "Проверьте данные формы."
    return JSONResponse(status_code=422, content={"detail": message})


# Разрешаем CORS, чтобы запросы от фронтенда (HTML/JS) не блокировались браузером
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Подключаем роуты версии 1
app.include_router(api_v1_router, prefix=settings.API_V1_PREFIX)

@app.get("/", tags=["Системные"])
async def root():
    return {
        "project": settings.PROJECT_NAME,
        "docs_url": "/docs",
        "api_v1": settings.API_V1_PREFIX
    }

@app.get("/api/v1/ping", tags=["Системные"])
async def ping():
    return {"status": "ok", "message": "Бэкенд ФинСмарт работает исправно"}
