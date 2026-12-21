import asyncio
from decimal import Decimal

from httpx import ASGITransport, AsyncClient

from app.core.security import hash_password
from app.db.session import AsyncSessionLocal, engine, init_db
from app.models.user import User
from main import app


async def check_registration(client: AsyncClient):
    data = {"username": "name@test.ru", "full_name": "  Мария Иванова  ", "password": "test1234"}
    for password in ("1", "1234567", "я" * 37):
        response = await client.post("auth/register", json={**data, "password": password})
        assert response.status_code == 422
        assert isinstance(response.json()["detail"], str) and "Пароль" in response.json()["detail"]
        assert "input" not in response.text

    response = await client.post("auth/register", json={**data, "username": "alias@test.ru", "full_name": "alias@test.ru"})
    assert response.json()["user"]["full_name"] == ""
    response = await client.post("auth/register", json=data)
    assert response.status_code == 201 and response.json()["user"]["full_name"] == "Мария Иванова"
    assert Decimal(response.json()["user"]["balance"]) == 0
    response = await client.post("auth/login", json={"username": data["username"], "password": "я" * 37})
    assert response.status_code == 401

    async with AsyncSessionLocal.begin() as db:
        db.add(User(username="old@test.ru", password_hash=hash_password("1234"), balance=Decimal("-5.00")))
    old = await client.post("auth/login", json={"username": "old@test.ru", "password": "1234"})
    assert old.status_code == 200 and Decimal(old.json()["user"]["balance"]) == -5
    client.headers["Authorization"] = "Bearer " + old.json()["access_token"]
    assert (await client.post("transactions", json={"amount": "1.00", "type": "income"})).status_code == 201
    assert Decimal((await client.get("auth/me")).json()["balance"]) == -4

    login = await client.post("auth/login", json={"username": data["username"], "password": data["password"]})
    assert login.json()["user"]["full_name"] == "Мария Иванова"
    client.headers["Authorization"] = "Bearer " + login.json()["access_token"]
    assert (await client.get("auth/me")).json()["full_name"] == "Мария Иванова"


async def check_balance(client: AsyncClient):
    expense = {"type": "expense", "amount": "0.01"}
    response = await client.post("transactions", json=expense)
    assert response.status_code == 409 and "Недостаточно средств" in response.json()["detail"]
    assert (await client.get("transactions")).json() == []
    assert (await client.get("notifications")).json() == []
    income = await client.post("transactions", json={"type": "income", "amount": "10.11"})
    items = (await client.get("notifications")).json()
    item = next(n for n in items if n["type"] == "transaction")
    assert item["target"]["page"] == "operations" and item["target"]["id"] == income.json()["id"]
    read = (await client.post(f"notifications/{item['id']}/read")).json()
    assert read["target"] == item["target"] and read["is_read"]
    for amount in ("10.10", "0.01"):
        assert (await client.post("transactions", json={**expense, "amount": amount})).status_code == 201
    assert (await client.post("transactions", json=expense)).status_code == 409
    assert Decimal((await client.get("auth/me")).json()["balance"]) == 0
    assert len((await client.get("transactions")).json()) == 3

    for amount in ("-10.00", "+10.00"):
        data = f"Дата;Описание;Сумма\n01.03.2026;Выписка;{amount}"
        batch = await client.post("imports/preview", files={"file": ("sample.csv", data.encode())})
        path = "imports/" + batch.json()["id"]
        response = await client.post(path + "/confirm")
        if amount.startswith("-"):
            assert response.status_code == 409 and (await client.get("imports")).json() == []
            assert len((await client.get("transactions")).json()) == 3
        else:
            assert response.status_code == 200
            assert (await client.post("transactions", json=expense)).status_code == 201
            assert (await client.delete(path)).status_code == 409
            assert (await client.get("imports")).json()[0]["status"] == "confirmed"
            assert Decimal((await client.get("auth/me")).json()["balance"]) == Decimal("9.99")
            assert len((await client.get("transactions")).json()) == 5


async def check_settings(client: AsyncClient):
    profile = {"username": "name@test.ru", "full_name": "Мария"}
    response = await client.put("auth/me", json={**profile, "theme": "dark", "weekly_report": False})
    assert response.status_code == 200
    await client.put("auth/me", json={**profile, "phone": "+7 (999) 123-45-67"})
    saved = (await client.get("auth/me")).json()
    assert saved["theme"] == "dark" and not saved["weekly_report"] and saved["phone"].startswith("+7")

    data = {"current_password": "test1234", "new_password": "changed123"}
    for password in ("test1234", "1", "я" * 37):
        response = await client.put("auth/password", json={**data, "new_password": password})
        assert response.status_code == 422 and isinstance(response.json()["detail"], str)
        assert "test1234" not in response.text
    wrong = {"current_password": "wrong"}
    assert (await client.put("auth/password", json={**data, **wrong})).status_code == 403
    changed = await client.put("auth/password", json=data)
    assert changed.status_code == 200
    assert (await client.get("auth/me")).status_code == 401
    login = {"username": profile["username"], "password": data["current_password"]}
    assert (await client.post("auth/login", json=login)).status_code == 401
    login["password"] = data["new_password"]
    assert (await client.post("auth/login", json=login)).status_code == 200
    client.headers["Authorization"] = "Bearer " + changed.json()["access_token"]
    assert (await client.request("DELETE", "auth/me", json=wrong)).status_code == 403
    assert (await client.get("auth/me")).json() == saved
    confirm = {"current_password": data["new_password"]}
    assert (await client.request("DELETE", "auth/me", json=confirm)).status_code == 204
    assert (await client.post("auth/login", json=login)).status_code == 401
    new = await client.post("auth/register", json=login)
    assert new.status_code == 201
    assert (await client.get("auth/me")).status_code == 401
    client.headers["Authorization"] = "Bearer " + new.json()["access_token"]
    assert (await client.get("auth/me")).json()["theme"] == "light"
    for path in ("transactions", "notifications", "goals", "imports"):
        assert (await client.get(path)).json() == []
    assert (await client.get("achievements")).json()["score"] == 0


async def main():
    if engine.url.database != ":memory:":
        raise RuntimeError("Для тестов задайте DATABASE_URL=sqlite+aiosqlite:///:memory:")
    await init_db()
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test/api/v1/") as client:
        await check_registration(client)
        await check_balance(client)
        await check_settings(client)
    print("Регистрация, имя, баланс и переходы по уведомлениям проверены.")


if __name__ == "__main__":
    asyncio.run(main())
