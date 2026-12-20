from decimal import Decimal
from sqlalchemy import Integer, String, Numeric, ForeignKey
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.db.base import Base

class Category(Base):
    __tablename__ = "categories"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=True)
    default_name: Mapped[str | None] = mapped_column(String(50))
    limit_set: Mapped[bool] = mapped_column(default=False)
    name: Mapped[str] = mapped_column(String(50), nullable=False)
    type: Mapped[str] = mapped_column(String(20), default="expense") # expense | income
    icon: Mapped[str] = mapped_column(String(30), default="tag")
    color: Mapped[str] = mapped_column(String(20), default="#194E9F")
    monthly_limit: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=Decimal("0.00"))

    user = relationship("User", back_populates="categories")
    transactions = relationship("Transaction", back_populates="category")

    keyword_rows = relationship("CategoryKeyword", cascade="all, delete-orphan",
                                order_by="CategoryKeyword.word")

    @property
    def keywords(self) -> list[str]:
        return [row.word for row in self.keyword_rows]


class CategoryKeyword(Base):
    __tablename__ = "category_keywords"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    word: Mapped[str] = mapped_column(String(80), primary_key=True)
    category_id: Mapped[int] = mapped_column(ForeignKey("categories.id", ondelete="CASCADE"), index=True)


class KeywordSetup(Base):
    __tablename__ = "keyword_setup"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
