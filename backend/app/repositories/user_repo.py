from decimal import Decimal
from fastapi import HTTPException
from sqlalchemy import func, select, update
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
        name = user_in.full_name.strip()
        if "@" in user_in.username and name.casefold() == user_in.username.casefold():
            name = ""
        user = User(
            username=user_in.username,
            password_hash=password_hash,
            full_name=name
        )
        db.add(user)
        await db.flush()
        await db.refresh(user)
        return user

    async def update_balance(self, db: AsyncSession, user_id: int, delta: Decimal) -> None:
        # Проверяем остаток в самом UPDATE, чтобы два одновременных расхода не ушли в минус.
        balance = func.round(User.balance + delta, 2)
        condition = balance >= 0 if delta < 0 else balance <= Decimal("9999999999.99")
        result = await db.execute(update(User).where(User.id == user_id, condition).values(balance=balance))
        if not result.rowcount:
            if delta < 0:
                raise HTTPException(409, "Недостаточно средств на балансе.")
            raise HTTPException(409, "Превышен допустимый баланс.")

    async def get_preferences(self, db: AsyncSession, user_id: int) -> UserPreferences | None:
        return await db.get(UserPreferences, user_id)

    async def save_preferences(
        self, db: AsyncSession, user_id: int, values: UserPreferencesFields
    ) -> UserPreferences:
        preferences = await self.get_preferences(db, user_id)
        fields = values.model_dump(
            include=set(UserPreferencesFields.model_fields), exclude_unset=preferences is not None
        )
        if preferences is None:
            preferences = UserPreferences(user_id=user_id, **fields)
            db.add(preferences)
        else:
            for name, value in fields.items():
                setattr(preferences, name, value)

        await db.flush()
        return preferences

user_repo = UserRepository()
