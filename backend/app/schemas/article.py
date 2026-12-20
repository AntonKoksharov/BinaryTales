from pydantic import BaseModel, ConfigDict


class ArticleCard(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
    summary: str
    topic: str
    tag: str
    meta: str
    glyph: str
    tint: str
    cover: str | None = None
    is_read: bool = False
    is_saved: bool = False


class ArticleSection(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    heading: str
    text: str


class ArticleDetail(ArticleCard):
    sections: list[ArticleSection]
    source_title: str
    source_url: str
