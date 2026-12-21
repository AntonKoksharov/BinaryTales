import asyncio
from datetime import date, datetime, timedelta
from decimal import Decimal

from httpx import ASGITransport, AsyncClient
from sqlalchemy import select, update

from app.db.session import AsyncSessionLocal, engine, init_db
from app.models.goal import GoalContribution
from app.models.user import User
from main import app
from test_features import register


async def balance(client: AsyncClient) -> Decimal:
    return Decimal((await client.get("auth/me")).json()["balance"])


async def check_goals(client: AsyncClient, other: AsyncClient):
    start = await balance(client)
    today = date.today()
    deadline = today.replace(year=today.year + 1, day=min(today.day, 28))
    data = {"title": "Авто", "target_amount": "140.01", "icon": "car", "deadline": str(deadline)}
    response = await client.post("goals", json={**data, "current_amount": 20})
    assert response.status_code == 201, response.text
    goal = response.json()
    assert goal["deadline"] == (await client.get("goals")).json()[0]["deadline"] == str(deadline)
    path = f"goals/{goal['id']}"
    assert goal["icon"] == "car" and Decimal(goal["recommended_monthly_payment"]) == Decimal("10.01")
    assert not goal["is_achieved"] and not goal["is_overdue"]
    assert (await other.put(path, json=data)).status_code == 404
    edited = (await client.put(path, json={"title": "Авто", "target_amount": "140.01"})).json()
    assert edited["deadline"] == str(deadline) and edited["icon"] == "car"
    assert (await client.put(path, json={**data, "deadline": None})).json()["deadline"] is None
    assert (await other.delete(path)).status_code == 404
    assert (await other.post(path + "/deposit", json={"amount": 10})).status_code == 404
    assert (await client.put(path, json={**data, "current_amount": 500})).status_code == 422
    assert (await client.post(path + "/deposit", json={"amount": "0.001"})).status_code == 422
    assert (await client.post(path + "/deposit", json={"amount": "999999"})).status_code == 409
    assert await balance(client) == start
    assert Decimal((await client.get("goals")).json()[0]["current_amount"]) == 20

    data.update(title="Жильё", icon="home", deadline=str(today - timedelta(days=1)))
    goal = (await client.put(path, json=data)).json()
    assert goal["is_overdue"] and goal["recommended_monthly_payment"] is None
    data["deadline"] = str(today)
    goal = (await client.put(path, json=data)).json()
    assert goal["icon"] == "home" and not goal["is_overdue"]
    assert Decimal(goal["recommended_monthly_payment"]) == Decimal("120.01")
    for amount in ("100.01", "20.00"):
        response = await client.post(path + "/deposit", json={"amount": amount})
        assert response.status_code == 200, response.text
    goal = response.json()
    assert goal["is_achieved"] and goal["progress_percent"] == 100
    assert Decimal(goal["remaining_amount"]) == Decimal(goal["recommended_monthly_payment"]) == 0
    assert await balance(client) == start - Decimal("120.01")
    assert (await client.delete(path)).status_code == 204
    assert (await client.delete(path)).status_code == 404
    assert (await client.post(path + "/deposit", json={"amount": 5})).status_code == 404
    assert (await client.get("goals")).json() == []
    assert await balance(client) == start
    async with AsyncSessionLocal() as db:
        history = await db.scalars(select(GoalContribution.amount).order_by(GoalContribution.id))
        assert list(history) == [Decimal("100.01"), Decimal("20.00")]


async def check_awards(client: AsyncClient, other: AsyncClient):
    progress = (await client.get("achievements")).json()
    assert progress["score"] == 60 and progress["level"] == 1
    assert (await other.get("achievements")).json()["score"] == 0
    await client.post("goals", json={"title": "Дом", "target_amount": 2000000, "current_amount": 50000})
    result = (await client.get("achievements")).json()
    assert result["level"] == 2 and result["score"] == 0 and result["xp_to_next_level"] == result["max"] == 100
    user_id = (await client.get("auth/me")).json()["id"]
    async with AsyncSessionLocal.begin() as db:
        await db.execute(update(User).where(User.id == user_id).values(created_at=datetime.now() - timedelta(days=40)))
    day = str(date.today().replace(day=1) - timedelta(days=10))
    for kind, amount in [("expense", 10), ("income", "10010.01")]:
        await client.post("transactions", json={"amount": amount, "type": kind, "date": day})
    for i in range(5):
        await client.post("categories", json={"name": f"Своя {i}", "monthly_limit": 50})
    for category in (await client.get("categories")).json():
        if category["type"] == "expense":
            await client.patch(f"categories/{category['id']}", json={"monthly_limit": 200})
    result = (await client.get("achievements")).json()
    awards = {a["title"]: a for a in result["achievements"]}
    assert awards["Финансовый контроль"]["done"] == 2 and awards["Финансовый контроль"]["state"] == "active"
    for title in ("Суперэконом", "Планировщик", "Организатор", "Отказ от лишнего", "Цель достигнута"):
        assert awards[title]["state"] == "received", awards[title]
    assert (await client.get("achievements")).json() == result
    titles = [item["title"] for item in (await client.get("notifications")).json() if item["type"] == "achievement"]
    assert len(set(titles)) == len(titles) == 8, titles
    assert (await other.get("notifications")).json() == []


async def main():
    if engine.url.database != ":memory:":
        raise RuntimeError("Для тестов задайте DATABASE_URL=sqlite+aiosqlite:///:memory:")
    await init_db()
    url = "http://test/api/v1/"
    async with (
        AsyncClient(transport=ASGITransport(app=app), base_url=url) as client,
        AsyncClient(transport=ASGITransport(app=app), base_url=url) as other
    ):
        assert (await client.get("achievements")).status_code == 401
        await register(client, funded=True)
        await register(other)
        await check_goals(client, other)
        await check_awards(client, other)
    print("Цели, история взносов, возврат, награды и уровни проверены.")


if __name__ == "__main__":
    asyncio.run(main())
