from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession
from app.db.session import get_db
from app.api.deps import get_current_user
from app.models.user import User
from app.schemas.user import (
    AccountConfirmation, AuthError, PasswordChange, TokenResponse, UserLogin, UserRegister,
    UserSettingsResponse, UserSettingsUpdate,
)
from app.services.auth_service import auth_service

router = APIRouter(prefix="/auth", tags=["Аутентификация"])

@router.post(
    "/register",
    summary="Регистрация нового пользователя",
    status_code=status.HTTP_201_CREATED,
    response_model=TokenResponse,
    responses={422: {"model": AuthError, "description": "Ошибка заполнения формы"}},
    description="Создает пользователя с хэшированием пароля через bcrypt и выдает JWT-токен на 7 дней."
)
async def register(
    user_in: UserRegister,
    db: AsyncSession = Depends(get_db)
) -> TokenResponse:
    return await auth_service.register(db, user_in)

@router.post(
    "/login",
    summary="Вход в систему",
    status_code=status.HTTP_200_OK,
    response_model=TokenResponse,
    responses={422: {"model": AuthError, "description": "Ошибка заполнения формы"}},
    description="Проверяет логин и пароль, возвращает токен доступа и данные пользователя."
)
async def login(
    login_in: UserLogin,
    db: AsyncSession = Depends(get_db)
) -> TokenResponse:
    return await auth_service.authenticate(db, login_in)

@router.get(
    "/me",
    summary="Профиль текущего пользователя",
    status_code=status.HTTP_200_OK,
    response_model=UserSettingsResponse,
    description="Возвращает профиль и настройки авторизованного пользователя."
)
async def get_me(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
) -> UserSettingsResponse:
    return await auth_service.get_settings(db, current_user)


@router.put(
    "/me",
    summary="Сохранение настроек текущего пользователя",
    status_code=status.HTTP_200_OK,
    response_model=UserSettingsResponse,
    description="Сохраняет профиль и предпочтения. Для смены email требуется текущий пароль."
)
async def update_me(
    settings_in: UserSettingsUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
) -> UserSettingsResponse:
    return await auth_service.update_settings(db, current_user, settings_in)


@router.put("/password", summary="Сменить пароль и заменить токен", status_code=200,
            response_model=TokenResponse, responses={422: {"model": AuthError}})
async def change_password(
    data: PasswordChange,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
) -> TokenResponse:
    """После смены пароля старые токены перестают действовать."""
    return await auth_service.change_password(db, current_user, data)


@router.delete("/me", summary="Удалить свой аккаунт и все его данные", status_code=204,
               response_model=None, responses={422: {"model": AuthError}})
async def delete_account(
    data: AccountConfirmation,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
) -> None:
    await auth_service.delete_account(db, current_user, data.current_password)
