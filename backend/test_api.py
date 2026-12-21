import asyncio
from datetime import date, timedelta
from decimal import Decimal
from uuid import uuid4
from httpx import AsyncClient, ASGITransport
from main import app
from app.db.session import engine, init_db
from test_features import fund_test_user


async def check_dashboard(client: AsyncClient, headers: dict[str, str], other_headers: dict[str, str]):
    path = "/api/v1/analytics/dashboard"
    resp = await client.get(path)
    assert resp.status_code == 401, resp.text
    for invalid_month in ("2024-13", "0000-02", "2024-2"):
        resp = await client.get(path, params={"month": invalid_month}, headers=headers)
        assert resp.status_code == 422, resp.text

    resp = await client.get(path, params={"month": "2024-02"}, headers=headers)
    assert resp.status_code == 200, resp.text
    empty = resp.json()
    assert empty["expenses_by_category"] == [] and empty["recent_transactions"] == [], empty
    assert len(empty["daily_totals"]) == 29, empty
    assert all(Decimal(day["income"]) == Decimal(day["expense"]) == 0 for day in empty["daily_totals"]), empty

    resp = await client.get("/api/v1/categories", headers=headers)
    assert resp.status_code == 200, resp.text
    category_ids = {category["name"]: category["id"] for category in resp.json()}
    operations = (
        ("2024-01-31", "300.00", "expense", None),
        ("2024-02-01", "75.15", "expense", category_ids["Продукты"]),
        ("2024-02-01", "24.85", "expense", category_ids["Продукты"]),
        ("2024-02-01", "300.00", "income", None),
        ("2024-02-02", "50.00", "expense", None),
        ("2024-02-29", "25.00", "expense", category_ids["Транспорт"]),
        ("2024-03-01", "30.00", "expense", None),
        ("2024-03-01", "40.00", "expense", None),
    )
    ids = []
    for day, amount, tx_type, category_id in operations:
        resp = await client.post("/api/v1/transactions", headers=headers, json={
            "date": day, "amount": amount, "type": tx_type, "category_id": category_id,
        })
        assert resp.status_code == 201, resp.text
        ids.append(resp.json()["id"])

    resp = await client.post("/api/v1/transactions", headers=other_headers, json={
        "date": "2024-02-01", "amount": "999.00", "type": "expense", "category_id": None,
    })
    assert resp.status_code == 201, resp.text

    resp = await client.get(path, params={"month": "2024-02"}, headers=headers)
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["month"] == "2024-02", data
    days = data["daily_totals"]
    assert len(days) == 29 and days[-1]["date"] == "2024-02-29", days
    assert days[0]["date"] == "2024-02-01", days
    assert Decimal(days[0]["income"]) == 300 and Decimal(days[0]["expense"]) == 100, days[0]
    assert Decimal(days[1]["expense"]) == 50 and Decimal(days[2]["expense"]) == 0, days[:3]
    assert Decimal(days[-1]["expense"]) == 25, days[-1]
    categories = data["expenses_by_category"]
    assert [item["category"] for item in categories] == ["Продукты", "Без категории", "Транспорт"], categories
    assert [Decimal(item["amount"]) for item in categories] == [100, 50, 25], categories
    assert [item["percentage"] for item in categories] == [57.1, 28.6, 14.3], categories
    assert categories[1]["category_id"] is None, categories
    assert [tx["id"] for tx in data["recent_transactions"]] == list(reversed(ids[-5:])), data

    resp = await client.get(path, headers=headers)
    assert resp.status_code == 200 and resp.json()["month"] == date.today().isoformat()[:7], resp.text


async def run_tests():
    if engine.url.database != ":memory:":
        raise RuntimeError("Для тестов задайте DATABASE_URL=sqlite+aiosqlite:///:memory:")
    print("Инициализация таблиц БД...", flush=True)
    await init_db()

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        print("1. Тест ping...", flush=True)
        resp = await client.get("/api/v1/ping")
        assert resp.status_code == 200, f"Ping failed: {resp.text}"
        print("-> OK:", resp.json(), flush=True)

        print("2. Тест регистрации пользователя...", flush=True)
        register_payload = {
            "username": f"test_{uuid4().hex}@test.ru",
            "password": "secret_password_123",
            "full_name": "Александр"
        }
        resp = await client.post("/api/v1/auth/register", json=register_payload)
        assert resp.status_code == 201, f"Register failed: {resp.text}"
        await fund_test_user(resp.json()["user"]["id"])
        print("-> Register OK:", resp.status_code, flush=True)
        resp = await client.post("/api/v1/auth/register", json=register_payload)
        assert resp.status_code == 409, f"Duplicate registration: {resp.text}"

        print("3. Тест авторизации (login)...", flush=True)
        login_payload = {
            "username": register_payload["username"],
            "password": register_payload["password"]
        }
        resp = await client.post("/api/v1/auth/login", json={**login_payload, "password": "wrong_password"})
        assert resp.status_code == 401, f"Wrong password: {resp.text}"
        resp = await client.post("/api/v1/auth/login", json=login_payload)
        assert resp.status_code == 200, f"Login failed: {resp.text}"
        data = resp.json()
        token = data["access_token"]
        assert token, "Token not found"
        print("-> Login OK! Получен JWT токен.", flush=True)

        headers = {"Authorization": f"Bearer {token}"}

        print("4. Тест получения профиля /api/v1/auth/me...", flush=True)
        resp = await client.get("/api/v1/auth/me")
        assert resp.status_code == 401, f"Unauthenticated profile: {resp.text}"
        resp = await client.get("/api/v1/auth/me", headers=headers)
        assert resp.status_code == 200
        user_info = resp.json()
        assert user_info["full_name"] == register_payload["full_name"]
        print(f"-> Профиль: {user_info['username']} | Баланс: {user_info['balance']}", flush=True)

        print("5. Тест получения категорий...", flush=True)
        resp = await client.get("/api/v1/categories", headers=headers)
        assert resp.status_code == 200
        cats = resp.json()
        assert len(cats) >= 8
        print(f"-> Категории: успешно получено {len(cats)} категорий", flush=True)

        cat_id = cats[0]["id"]

        print("6. Тест добавления транзакции...", flush=True)
        tx_payload = {
            "amount": 1540.0,
            "type": "expense",
            "category_id": cat_id,
            "description": "Супермаркет Перекресток"
        }
        resp = await client.post("/api/v1/transactions", json={**tx_payload, "amount": "12.345"}, headers=headers)
        assert resp.status_code == 422, resp.text
        resp = await client.post("/api/v1/transactions", json={**tx_payload, "type": "income"}, headers=headers)
        assert resp.status_code == 400, resp.text
        resp = await client.post("/api/v1/transactions", json=tx_payload, headers=headers)
        assert resp.status_code == 201
        tx_data = resp.json()
        resp = await client.get("/api/v1/transactions?limit=1", headers=headers)
        assert resp.status_code == 200, resp.text
        assert resp.json()[0]["id"] == tx_data["id"], resp.text
        print(f"-> Транзакция создана: {tx_data['description']} - {tx_data['amount']} ₽", flush=True)

        print("7. Тест сводки дашборда...", flush=True)
        first_day = date.today().replace(day=1)
        for day, amount, tx_type in (
            (first_day - timedelta(days=1), "500.00", "expense"),
            (first_day, "2000.00", "income"),
        ):
            resp = await client.post(
                "/api/v1/transactions", json={"date": day.isoformat(), "amount": amount, "type": tx_type}, headers=headers
            )
            assert resp.status_code == 201, resp.text

        resp = await client.get("/api/v1/transactions/summary", headers=headers)
        assert resp.status_code == 200
        summary = resp.json()
        assert Decimal(summary["total_balance"]) == Decimal(user_info["balance"]) - Decimal("40.00"), summary
        assert Decimal(summary["total_income"]) == Decimal("2000.00"), summary
        assert Decimal(summary["total_expense"]) == Decimal("1540.00"), summary
        assert Decimal(summary["saved_amount"]) == Decimal("460.00"), summary
        print("-> Сводка дашборда:", summary, flush=True)

        print("8. Тест создания цели (копилки)...", flush=True)
        goal_payload = {
            "title": "На новый ноутбук",
            "target_amount": 150000.0,
            "current_amount": 60000.0,
            "monthly_payment": 12500.0
        }
        resp = await client.post("/api/v1/goals", json=goal_payload, headers=headers)
        assert resp.status_code == 201
        goal_data = resp.json()
        print(f"-> Цель создана: {goal_data['title']}, прогресс: {goal_data['progress_percent']}%", flush=True)

        print("9. Тест сохранения настроек...", flush=True)
        assert user_info["theme"] == "light"
        assert user_info["push_notifications"] is False
        settings_payload = {
            "username": register_payload["username"],
            "full_name": "Новое имя",
            "phone": "+7 (900) 123-45-67",
            "currency": "RUB",
            "language": "ru",
            "theme": "dark",
            "weekly_report": False,
            "limit_alerts": False,
            "ai_tips": False,
            "push_notifications": True,
        }
        resp = await client.put("/api/v1/auth/me", json=settings_payload)
        assert resp.status_code == 401, resp.text
        resp = await client.put("/api/v1/auth/me", json=settings_payload, headers=headers)
        assert resp.status_code == 200, resp.text
        resp = await client.get("/api/v1/auth/me", headers=headers)
        saved = resp.json()
        assert all(saved[key] == value for key, value in settings_payload.items()), saved
        assert "current_password" not in saved and "password_hash" not in saved

        other_account = {**register_payload, "username": f"test_{uuid4().hex}@test.ru"}
        resp = await client.post("/api/v1/auth/register", json=other_account)
        assert resp.status_code == 201, resp.text
        await fund_test_user(resp.json()["user"]["id"])
        other_headers = {"Authorization": f"Bearer {resp.json()['access_token']}"}
        resp = await client.get("/api/v1/auth/me", headers=other_headers)
        assert resp.json()["theme"] == "light", resp.text

        changed_email = f"test_{uuid4().hex}@test.ru"
        changed_settings = {**settings_payload, "username": changed_email, "theme": "system"}
        resp = await client.put("/api/v1/auth/me", json=changed_settings, headers=headers)
        assert resp.status_code == 403, resp.text
        changed_settings["current_password"] = register_payload["password"]
        resp = await client.put(
            "/api/v1/auth/me", json={**changed_settings, "username": other_account["username"]}, headers=headers
        )
        assert resp.status_code == 409, resp.text
        resp = await client.get("/api/v1/auth/me", headers=headers)
        assert resp.json()["theme"] == "dark", resp.text
        resp = await client.put("/api/v1/auth/me", json=changed_settings, headers=headers)
        assert resp.status_code == 200 and resp.json()["username"] == changed_email, resp.text
        resp = await client.post("/api/v1/auth/login", json=login_payload)
        assert resp.status_code == 401, resp.text
        resp = await client.post("/api/v1/auth/login", json={**login_payload, "username": changed_email})
        assert resp.status_code == 200, resp.text
        new_headers = {"Authorization": f"Bearer {resp.json()['access_token']}"}
        resp = await client.get("/api/v1/auth/me", headers=new_headers)
        assert resp.json()["theme"] == "system", resp.text

        print("10. Тест автоматической и ручной категоризации...", flush=True)
        expense = {"amount": "50.00", "type": "expense", "description": "Покупка в ПЯТЁРОЧКЕ"}
        resp = await client.post("/api/v1/transactions", json=expense, headers=new_headers)
        assert resp.status_code == 201, resp.text
        assert resp.json()["category"]["name"] == "Продукты", resp.text
        transaction_id = resp.json()["id"]
        category_url = f"/api/v1/transactions/{transaction_id}/category"

        transport_id = next(category["id"] for category in cats if category["name"] == "Транспорт")
        salary_id = next(category["id"] for category in cats if category["name"] == "Зарплата")
        resp = await client.get("/api/v1/categories", headers=other_headers)
        other_category = resp.json()[0]["id"]
        for category_id, edit_headers, expected_status in (
            (transport_id, other_headers, 404),
            (other_category, new_headers, 400),
            (salary_id, new_headers, 400),
        ):
            resp = await client.patch(category_url, json={"category_id": category_id}, headers=edit_headers)
            assert resp.status_code == expected_status, resp.text

        resp = await client.get("/api/v1/transactions/summary", headers=new_headers)
        before_edit = resp.json()
        resp = await client.patch(category_url, json={"category_id": transport_id}, headers=new_headers)
        assert resp.status_code == 200 and resp.json()["category"]["name"] == "Транспорт", resp.text
        resp = await client.get(f"/api/v1/transactions?category_id={transport_id}", headers=new_headers)
        assert resp.status_code == 200 and len(resp.json()) == 1, resp.text
        assert resp.json()[0]["id"] == transaction_id, resp.text
        resp = await client.patch(category_url, json={"category_id": None}, headers=new_headers)
        assert resp.status_code == 200 and resp.json()["category"] is None, resp.text
        resp = await client.get("/api/v1/transactions/summary", headers=new_headers)
        assert resp.json() == before_edit, resp.text

        for overrides, expected_category in (
            ({"category_id": None}, None),
            ({"category_id": transport_id}, transport_id),
            ({"description": "Такси и кофе"}, None),
            ({"type": "income"}, None),
        ):
            resp = await client.post("/api/v1/transactions", json={**expense, **overrides}, headers=new_headers)
            assert resp.status_code == 201 and resp.json()["category_id"] == expected_category, resp.text

        print("11. Тест данных дашборда...", flush=True)
        await check_dashboard(client, other_headers, new_headers)

        print("\n ВСЕ ТЕСТЫ БЭКЕНДА УСПЕШНО ПРОЙДЕНЫ! ", flush=True)

if __name__ == "__main__":
    asyncio.run(run_tests())
