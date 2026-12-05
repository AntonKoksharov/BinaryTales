from sqlalchemy import ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class UserPreferences(Base):
    __tablename__ = "user_preferences"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    phone: Mapped[str] = mapped_column(String(30))
    currency: Mapped[str] = mapped_column(String(3))
    language: Mapped[str] = mapped_column(String(2))
    theme: Mapped[str] = mapped_column(String(10))
    weekly_report: Mapped[bool]
    limit_alerts: Mapped[bool]
    ai_tips: Mapped[bool]
    push_notifications: Mapped[bool]
