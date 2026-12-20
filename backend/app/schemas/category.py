from decimal import Decimal
from pydantic import BaseModel, ConfigDict, Field, model_validator

class CategoryCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    name: str = Field(..., min_length=1, max_length=50)
    type: str = Field("expense", pattern="^(expense|income)$")
    icon: str = Field("tag", min_length=1, max_length=30)
    color: str = Field("#194E9F", min_length=1, max_length=20)
    monthly_limit: Decimal = Field(Decimal("0.00"), ge=0, max_digits=12, decimal_places=2)

class CategoryUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    name: str | None = Field(None, min_length=1, max_length=50)
    icon: str | None = Field(None, min_length=1, max_length=30)
    color: str | None = Field(None, min_length=1, max_length=20)
    monthly_limit: Decimal | None = Field(None, ge=0, max_digits=12, decimal_places=2)

    @model_validator(mode="after")
    def check_fields(self):
        if not self.model_fields_set or None in self.model_dump(exclude_unset=True).values():
            raise ValueError("Укажите хотя бы одно поле и не передавайте null.")
        return self


class KeywordCreate(BaseModel):
    word: str = Field(min_length=1, max_length=80)


class CategoryInfo(BaseModel):
    id: int
    name: str
    type: str
    icon: str
    color: str
    monthly_limit: Decimal

    model_config = ConfigDict(from_attributes=True)


class CategoryResponse(CategoryInfo):
    keywords: list[str]
