import asyncio
import json
from pathlib import Path

from httpx import ASGITransport, AsyncClient

from app.db.session import engine, init_db
from main import app
from test_features import register


async def progress(client: AsyncClient) -> dict:
    response = await client.get("achievements")
    return next(item for item in response.json()["achievements"] if item["title"] == "Мудрый инвестор")


async def check(client: AsyncClient, other: AsyncClient):
    assert (await client.get("articles")).status_code == 401
    await register(client)
    await register(other)
    source = Path(__file__).parent / "app" / "data" / "articles.json"
    items = json.loads(source.read_text(encoding="utf-8"))
    cards = (await client.get("articles")).json()
    assert len(cards) == len(items) >= 5
    for card, item in zip(cards, items):
        assert card["title"] == item["title"] and "sections" not in card
        detail = (await client.get(f"articles/{card['id']}")).json()
        assert detail["sections"] == item["sections"] and len(detail["sections"]) == 3
        assert detail["source_url"] == item["source_url"] and detail["source_title"] == item["source_title"]
        assert not detail["is_read"] and not detail["is_saved"]
    assert (await client.get("articles?category=budget")).json() == cards
    assert (await client.get("articles?category=invest")).json() == []
    assert (await client.get("articles", params={"q": "ПОДУШКА"})).json() == [cards[2]]
    assert (await client.get("articles/99999")).status_code == 404
    assert (await client.post("articles/99999/read")).status_code == 404
    assert (await client.put("articles/99999/bookmark")).status_code == 404
    assert (await progress(client))["done"] == 0

    path = f"articles/{cards[0]['id']}"
    for _ in range(2):
        assert (await client.put(path + "/bookmark")).json()["is_saved"]
        assert (await client.post(path + "/read")).json()["is_read"]
    await init_db()
    assert len((await client.get("articles")).json()) == len(cards)
    assert len((await client.get("articles?saved=true")).json()) == 1
    assert (await other.get("articles?saved=true")).json() == []
    assert not (await other.get(path)).json()["is_read"]
    assert (await progress(client))["done"] == 1
    for _ in range(2):
        response = await client.delete(path + "/bookmark")
        assert not response.json()["is_saved"] and response.json()["is_read"]
    for card in cards[1:3]:
        await client.post(f"articles/{card['id']}/read")
    award = await progress(client)
    assert award["done"] == 3 and award["state"] == "active"
    assert (await client.get("achievements?state=received")).json()["achievements"] == []
    assert award in (await client.get("achievements?state=active")).json()["achievements"]
    await client.post(f"articles/{cards[3]['id']}/read")
    award = await progress(client)
    assert award["done"] == 4 and award["total"] == 5 and award["state"] == "active"

    for _ in range(2):
        await client.post(f"articles/{cards[4]['id']}/read")
    assert (await client.get("achievements?state=received")).json()["achievements"] == [await progress(client)]
    assert (await progress(client))["state"] == "received"
    assert (await client.get("achievements")).json()["score"] == 40
    alerts = (await client.get("notifications")).json()
    assert [a["title"] for a in alerts] == ["Мудрый инвестор"]
    assert (await progress(other))["done"] == 0


async def main():
    if engine.url.database != ":memory:":
        raise RuntimeError("Для тестов задайте DATABASE_URL=sqlite+aiosqlite:///:memory:")
    await init_db()
    url = "http://test/api/v1/"
    async with (
        AsyncClient(transport=ASGITransport(app=app), base_url=url) as client,
        AsyncClient(transport=ASGITransport(app=app), base_url=url) as other
    ):
        await check(client, other)
    print("Статьи, поиск, закладки, чтение и достижение проверены.")


if __name__ == "__main__":
    asyncio.run(main())
