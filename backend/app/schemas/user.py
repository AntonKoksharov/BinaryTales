from datetime import datetime
from decimal import Decimal
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field

MIN_PASSWORD_LENGTH = 8


class AuthError(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    detail: str


class UserRegister(BaseModel):
    username: str = Field(..., min_length=3, max_length=50, description="Логин пользователя")
    password: str = Field(..., min_length=MIN_PASSWORD_LENGTH, max_length=72, description="Не менее 8 символов, до 72 байт в UTF-8")
    full_name: str = Field("", max_length=100, description="Имя пользователя")

class AccountConfirmation(BaseModel):
    current_password: str = Field(min_length=1, max_length=72)


class PasswordChange(AccountConfirmation):
    new_password: str = Field(min_length=MIN_PASSWORD_LENGTH, max_length=72)


class UserLogin(BaseModel):
    username: str = Field(..., description="Логин")
    password: str = Field(..., description="Пароль")

class UserResponse(BaseModel):
    id: int
    username: str
    full_name: str
    role: str
    balance: Decimal
    monthly_income: Decimal
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)

class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserResponse


class UserPreferencesFields(BaseModel):
    phone: str = Field("", max_length=30, pattern=r"^\+?[0-9 ()-]*$")
    currency: Literal["RUB"] = "RUB"
    language: Literal["ru"] = "ru"
    theme: Literal["light", "dark", "system"] = "light"
    weekly_report: bool = True
    limit_alerts: bool = True
    ai_tips: bool = True
    push_notifications: bool = False

    model_config = ConfigDict(from_attributes=True)


class UserSettingsUpdate(UserPreferencesFields):
    username: str = Field(min_length=3, max_length=50, description="Email, используемый для входа")
    full_name: str = Field(max_length=100)
    current_password: str | None = Field(None, max_length=100, description="Нужен при смене email")


class UserSettingsResponse(UserResponse, UserPreferencesFields):
    model_config = ConfigDict(from_attributes=True)
