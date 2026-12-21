import asyncio
import logging
from datetime import date
from contextlib import asynccontextmanager, suppress
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.core.config import settings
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
