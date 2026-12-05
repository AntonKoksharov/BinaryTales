from decimal import Decimal
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from app.models.user import User
from app.models.user_preferences import UserPreferences
from app.schemas.user import UserPreferencesFields, UserRegister

class UserRepository:
    async def get_by_id(self, db: AsyncSession, user_id: int) -> User | None:
        result = await db.execute(select(User).where(User.id == user_id))
        return result.scalar_one_or_none()

    async def get_by_username(self, db: AsyncSession, username: str) -> User | None:
        result = await db.execute(select(User).where(User.username == username))
        return result.scalar_one_or_none()

    async def create(self, db: AsyncSession, user_in: UserRegister, password_hash: str) -> User:
        user = User(
            username=user_in.username,
            password_hash=password_hash,
            full_name=user_in.full_name,
            balance=Decimal("125450.00"),
            monthly_income=Decimal("80000.00")
        )
        db.add(user)
        await db.flush()
        await db.refresh(user)
        return user

    async def update_balance(self, db: AsyncSession, user_id: int, delta: Decimal) -> None:
        user = await self.get_by_id(db, user_id)
        if user:
            user.balance = user.balance + delta
            await db.flush()

    async def get_preferences(self, db: AsyncSession, user_id: int) -> UserPreferences | None:
        return await db.get(UserPreferences, user_id)

    async def save_preferences(
        self, db: AsyncSession, user_id: int, values: UserPreferencesFields
    ) -> None:
        preferences = await self.get_preferences(db, user_id)
        fields = values.model_dump()
        if preferences is None:
            db.add(UserPreferences(user_id=user_id, **fields))
        else:
            for name, value in fields.items():
                setattr(preferences, name, value)

        await db.flush()

user_repo = UserRepository()
