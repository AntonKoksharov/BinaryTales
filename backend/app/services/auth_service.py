import re

from fastapi import HTTPException, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from app.core.security import hash_password, verify_password, create_access_token
from app.models.user import User
from app.repositories.user_repo import user_repo
from app.repositories.category_repo import category_repo
from app.schemas.user import (
    TokenResponse, UserLogin, UserPreferencesFields, UserRegister, UserResponse,
    UserSettingsResponse, UserSettingsUpdate,
)

class AuthService:
    async def get_settings(self, db: AsyncSession, user: User) -> UserSettingsResponse:
        preferences = await user_repo.get_preferences(db, user.id)
        values = UserPreferencesFields.model_validate(preferences) if preferences else UserPreferencesFields()
        return UserSettingsResponse(**UserResponse.model_validate(user).model_dump(), **values.model_dump())

    async def update_settings(
        self, db: AsyncSession, user: User, settings_in: UserSettingsUpdate
    ) -> UserSettingsResponse:
        if settings_in.username != user.username:
            if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", settings_in.username):
                raise HTTPException(status_code=422, detail="Укажите корректный email")

            password = settings_in.current_password or ""
            if not password or len(password.encode("utf-8")) > 72 or not verify_password(password, user.password_hash):
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Укажите верный текущий пароль")

            if await user_repo.get_by_username(db, settings_in.username):
                raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Этот email уже используется")
            user.username = settings_in.username

        user.full_name = settings_in.full_name.strip()
        values = UserPreferencesFields.model_validate(
            settings_in.model_dump(exclude={"username", "full_name", "current_password"})
        )
        try:
            await user_repo.save_preferences(db, user.id, values)
        except IntegrityError as exc:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT, detail="Не удалось сохранить настройки из-за конфликта данных"
            ) from exc

        return UserSettingsResponse(**UserResponse.model_validate(user).model_dump(), **values.model_dump())

    async def register(self, db: AsyncSession, user_in: UserRegister) -> TokenResponse:
        if len(user_in.password.encode("utf-8")) > 72:
            raise HTTPException(422, "Пароль слишком длинный. Допустимо до 72 байт в UTF-8.")
        existing = await user_repo.get_by_username(db, user_in.username)
        if existing:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Пользователь с таким логином уже зарегистрирован"
            )

        pwd_hash = hash_password(user_in.password)
        user = await user_repo.create(db, user_in, pwd_hash)
        
        # Создаем базовые категории расходов для нового пользователя
        await category_repo.create_default_categories(db, user.id)

        token = create_access_token(user.id, user.username)
        return TokenResponse(
            access_token=token,
            token_type="bearer",
            user=UserResponse.model_validate(user)
        )

    async def authenticate(self, db: AsyncSession, login_in: UserLogin) -> TokenResponse:
        user = await user_repo.get_by_username(db, login_in.username)
        if (not user or len(login_in.password.encode("utf-8")) > 72
                or not verify_password(login_in.password, user.password_hash)):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Неверный логин или пароль"
            )

        token = create_access_token(user.id, user.username)
        return TokenResponse(
            access_token=token,
            token_type="bearer",
            user=UserResponse.model_validate(user)
        )

auth_service = AuthService()
