import asyncio
from datetime import date, timedelta
from decimal import Decimal
from uuid import uuid4

from httpx import ASGITransport, AsyncClient

from app.db.session import AsyncSessionLocal, engine, init_db
from app.models.category import Category
from app.models.user import User
from app.services.notification_service import weekly_reports
from main import app


async def fund_test_user(user_id: int) -> None:
    if engine.url.database != ":memory:":
        raise RuntimeError("Тестовый баланс доступен только в памяти.")
    async with AsyncSessionLocal.begin() as db:
        user = await db.get(User, user_id)
        user.balance = Decimal("30000.00")


async def register(client: AsyncClient, *, funded: bool = False) -> str:
    name = f"{uuid4().hex}@test.ru"
    response = await client.post("auth/register", json={"username": name, "password": "test1234"})
    assert response.status_code == 201, response.text
    assert Decimal(response.json()["user"]["balance"]) == 0
    if funded:
        await fund_test_user(response.json()["user"]["id"])
    client.headers["Authorization"] = "Bearer " + response.json()["access_token"]
    return name


async def check_categories(client: AsyncClient, other: AsyncClient):
    categories = (await client.get("categories")).json()
    food = next(c for c in categories if c["name"] == "Продукты")
    assert "молоко" in food["keywords"]
    path = f"categories/{food['id']}/keywords"
    assert (await client.delete(path, params={"word": "молоко"})).status_code == 200
    await init_db()
    categories = (await client.get("categories")).json()
    assert "молоко" not in next(c for c in categories if c["id"] == food["id"])["keywords"]

    response = await client.post("categories", json={"name": "Покупки"})
    assert response.status_code == 201, response.text
    category_id = response.json()["id"]
    path = f"categories/{category_id}"
    keywords = path + "/keywords"
    data = {"word": "Мой-Ларёк"}
    assert (await other.patch(path, json={"name": "test"})).status_code == 404
    assert (await other.put(path, json={"name": "test"})).status_code == 404
    assert (await other.delete(path)).status_code == 404
    assert (await other.post(keywords, json=data)).status_code == 404
    assert (await client.post(keywords, json=data)).json()["keywords"] == ["мой ларек"]
    assert (await client.post(keywords, json={"word": "мой ларек"})).status_code == 409
    assert (await client.post(keywords, json={"word": "!!"})).status_code == 422
    for changes in ({"monthly_limit": -1}, {"name": "  "}, {"name": None}, {"type": "income"}):
        assert (await client.patch(path, json=changes)).status_code == 422
    response = await client.patch(path, json={
        "name": "Киоск", "color": "#223344", "icon": "tag", "monthly_limit": 100
    })
    assert response.json()["name"] == "Киоск", response.text
    edited = (await client.put(path, json={"color": "#112233"})).json()
    assert edited == {**response.json(), "color": "#112233"}

    expense = {"description": "покупка МОЙ ЛАРЕК", "type": "expense", "amount": 100, "date": "2024-02-29"}
    assert (await other.post("transactions", json=expense)).json()["category_id"] is None
    for count in range(3):
        response = await client.post("transactions", json=expense)
        assert response.json()["category_id"] == category_id, response.text
        notifications = (await client.get("notifications")).json()
        assert [n["title"] for n in notifications if n["type"] == "achievement"] == ["Первый шаг"]
        assert sum(n["type"] == "limit" for n in notifications) == min(count, 1), notifications
        if count:
            target = next(n["target"] for n in notifications if n["type"] == "limit")
            assert target["page"] == "categories" and target["id"] == category_id
            assert target["date_from"] == "2024-02-01" and target["date_to"] == "2024-02-29"
    assert (await client.delete(keywords, params=data)).json()["keywords"] == []
    assert (await client.post("transactions", json=expense)).json()["category_id"] is None
    await client.post("transactions", json={"type": "income", "amount": 600, "date": "2024-02-01"})
    await client.post("transactions", json={"type": "income", "amount": 40, "date": "2024-03-01"})
    summary = "transactions/summary?month=2024-02"
    totals = (await client.get(summary)).json()
    assert Decimal(totals["total_expense"]) == 400
    assert Decimal(totals["total_income"]) == 600
    assert Decimal(totals["saved_amount"]) == 200
    assert (await client.get("transactions/summary?month=0000-01")).status_code == 422
    assert (await client.delete(path)).status_code == 204
    assert (await client.get(summary)).json() == totals
    rows = (await client.get("transactions")).json()
    assert len(rows) == 6 and all(row["category_id"] is None for row in rows)


async def check_notifications(client: AsyncClient, other: AsyncClient, other_name: str):
    goal = {"title": "Велосипед", "target_amount": 200}
    goal_id = (await client.post("goals", json=goal)).json()["id"]
    await client.post("goals", json=goal)
    for _ in range(3):
        await client.post(f"goals/{goal_id}/deposit", json={"amount": 100})
    settings = {"username": other_name, "full_name": "", "weekly_report": False, "limit_alerts": False}
    assert (await other.put("auth/me", json=settings)).status_code == 200
    await other.post("transactions", json={"type": "expense", "amount": 20000, "description": "такси"})
    monday = date.today() + timedelta(days=7 - date.today().weekday())
    await client.post("transactions", json={"type": "income", "amount": 75, "date": str(monday - timedelta(days=1))})
    await client.post("transactions", json={"type": "income", "amount": 50, "date": str(monday)})
    for _ in range(2):
        async with AsyncSessionLocal.begin() as db:
            await weekly_reports(db, monday)
    other_items = (await other.get("notifications")).json()
    assert [item["title"] for item in other_items] == ["Первый шаг"], other_items
    items = (await client.get("notifications")).json()
    kinds = [item["type"] for item in items]
    targets = {item["type"]: item["target"] for item in items}
    assert targets["limit"]["id"] is None
    assert targets["report"]["page"] == "analytics"
    assert targets["report"]["date_from"] == str(monday - timedelta(days=7))
    assert targets["report"]["date_to"] == str(monday - timedelta(days=1))
    assert targets["achievement"]["page"] == "achievements"
    assert kinds.count("transaction") == 4, items
    assert sorted(item["title"] for item in items if item["type"] == "achievement") == [
        "Первая копилка", "Первый шаг", "Цель достигнута"
    ]
    assert kinds.count("report") == 1 and "75.00" in items[0]["text"], items
    path = f"notifications/{items[0]['id']}/read"
    assert (await other.post(path)).status_code == 404
    assert (await client.post(path)).json()["is_read"]
    assert (await other.post("notifications/read-all")).status_code == 204
    assert not (await client.get("notifications")).json()[1]["is_read"]
    assert (await client.post("notifications/read-all")).status_code == 204
    assert all(item["is_read"] for item in (await client.get("notifications")).json())


async def main():
    if engine.url.database != ":memory:":
        raise RuntimeError("Для тестов задайте DATABASE_URL=sqlite+aiosqlite:///:memory:")
    await init_db()
    async with AsyncSessionLocal.begin() as db:
        user = User(username=uuid4().hex, password_hash="disabled")
        db.add(user)
        await db.flush()
        category = Category(name="Транспорт", user_id=user.id)
        db.add(category)
    await init_db()
    async with AsyncSessionLocal() as db:
        existing = await db.get(Category, category.id)
        await db.refresh(existing, attribute_names=["keyword_rows"])
        assert "такси" in existing.keywords
    url = "http://test/api/v1/"
    async with (
        AsyncClient(transport=ASGITransport(app=app), base_url=url) as client,
        AsyncClient(transport=ASGITransport(app=app), base_url=url) as other
    ):
        assert (await client.get("notifications")).status_code == 401
        await register(client, funded=True)
        other_name = await register(other, funded=True)
        await check_categories(client, other)
        await check_notifications(client, other, other_name)
    print("Сводка, категории, ключевые слова и уведомления проверены.")


if __name__ == "__main__":
    asyncio.run(main())
