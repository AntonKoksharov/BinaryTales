from typing import AsyncGenerator
from sqlalchemy import Connection, event, inspect, update
from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker, AsyncSession
from app.core.config import settings
from app.models import Base, Category
from app.repositories.article_repo import seed_articles
from app.repositories.category_repo import DEFAULT_CATEGORIES, category_repo

# Асинхронный движок (работает с SQLite через aiosqlite и легко переключается на asyncpg для PostgreSQL)
engine = create_async_engine(
    settings.DATABASE_URL,
    echo=False,
    future=True
)

if engine.dialect.name == "sqlite":
    @event.listens_for(engine.sync_engine, "connect")
    def enable_foreign_keys(connection, _):
        connection.execute("PRAGMA foreign_keys=ON")


AsyncSessionLocal = async_sessionmaker(
    bind=engine,
    class_=AsyncSession,
    expire_on_commit=False,
    autocommit=False,
    autoflush=False
)

async def get_db() -> AsyncGenerator[AsyncSession, None]:
    """Dependency Injection генератор асинхронной сессии БД"""
    async with AsyncSessionLocal() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise


def update_tables(conn: Connection) -> None:
    # create_all создаёт новые таблицы, но не добавляет столбцы в существующие.
    schema = inspect(conn)
    if "session_id" not in {column["name"] for column in schema.get_columns("users")}:
        conn.exec_driver_sql("ALTER TABLE users ADD COLUMN session_id VARCHAR(32)")

    goals = {column["name"] for column in schema.get_columns("goals")}
    if "icon" not in goals:
        conn.exec_driver_sql("ALTER TABLE goals ADD COLUMN icon VARCHAR(30) NOT NULL DEFAULT 'target'")
    if "deleted_at" not in goals:
        conn.exec_driver_sql("ALTER TABLE goals ADD COLUMN deleted_at TIMESTAMP")

    categories = {column["name"] for column in schema.get_columns("categories")}
    if "limit_set" not in categories:
        conn.exec_driver_sql("ALTER TABLE categories ADD COLUMN limit_set BOOLEAN NOT NULL DEFAULT FALSE")
    if "default_name" not in categories:
        conn.exec_driver_sql("ALTER TABLE categories ADD COLUMN default_name VARCHAR(50)")
        for item in DEFAULT_CATEGORIES:
            conn.execute(update(Category).where(
                Category.name == item["name"], Category.type == item["type"]
            ).values(default_name=item["name"]))


async def init_db() -> None:
    """Создание всех таблиц в базе данных"""
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        await conn.run_sync(update_tables)
    async with AsyncSessionLocal.begin() as db:
        await category_repo.setup_existing_users(db)
        await seed_articles(db)
