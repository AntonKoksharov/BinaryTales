import asyncio
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from io import BytesIO

from httpx import ASGITransport, AsyncClient
from openpyxl import Workbook
from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject

from app.db.session import AsyncSessionLocal, engine, init_db
from app.models.statement import Statement
from main import app
from test_features import register


CSV = """Дата;Описание;Сумма
01.03.2026;Такси;-120,50
01.03.2026;Такси;-120,50
02.03.2026;Зарплата;+5 000,00
03.03.2026;Перевод между своими счетами;-300
04.03.2026;Кино;-190
"""


def excel() -> bytes:
    book = Workbook()
    sheet = book.active
    sheet.append(["Дата операции", "Описание операции", "Списание", "Зачисление"])
    sheet.append([date(2026, 3, 1), "Такси", 120.5, None])
    sheet.append([date(2026, 3, 7), "Премия", None, 10])
    output = BytesIO()
    book.save(output)
    return output.getvalue()


def pdf() -> bytes:
    writer = PdfWriter()
    page = writer.add_blank_page(width=600, height=800)
    font = DictionaryObject({NameObject("/Type"): NameObject("/Font"), NameObject("/Subtype"): NameObject("/Type1"),
                             NameObject("/BaseFont"): NameObject("/Courier")})
    page["/Resources"][NameObject("/Font")] = DictionaryObject({NameObject("/F1"): font})
    stream = DecodedStreamObject()
    stream.set_data(b"BT /F1 10 Tf 30 740 Td (01.03.2026 10:00 123456 Market 1 270,55 2 000,00) Tj "
                    b"0 -20 Td (02.03.2026 Shop) Tj 0 -20 Td (03.03.2026 Salary +5000.00) Tj ET")
    page[NameObject("/Contents")] = stream
    output = BytesIO()
    writer.write(output)
    return output.getvalue()


async def upload(client: AsyncClient, name="test.csv", data=CSV.encode(), expected=201):
    response = await client.post("imports/preview", files={"file": (name, data)})
    assert response.status_code == expected, response.text
    return response.json()


async def balance(client: AsyncClient):
    return Decimal((await client.get("auth/me")).json()["balance"])


async def check(client: AsyncClient, other: AsyncClient):
    await upload(client, expected=401)
    await register(client)
    await register(other)
    start = await balance(client)
    await upload(client, "x.exe", b"wrong", 415)
    await upload(client, "x.pdf", b"broken", 422)
    await upload(client, "x.xlsx", b"broken", 422)
    await upload(client, data=b"x" * (5 * 1024 * 1024 + 1), expected=413)
    await upload(client, data=CSV.replace("01.03", "31.02").encode(), expected=422)
    await upload(client, data=CSV.replace("-190", "-1.235").encode(), expected=422)
    await upload(client, data=CSV.replace("Сумма", "Сумма;Валюта").replace("-120,50", "-120,50;USD").encode(), expected=422)
    unsigned = "Дата;Описание;Сумма\n01.04.2026;Хлеб;100\n02.04.2026;Премия;+200"
    response = await client.post("imports/preview?unsigned_as_expense=true",
                                 files={"file": ("sample.csv", unsigned.encode())})
    assert Decimal(response.json()["expense"]) == 100 and Decimal(response.json()["income"]) == 200
    parsed = await upload(client, "test.pdf", pdf())
    assert parsed["count"] == 2 and Decimal(parsed["expense"]) == Decimal("1270.55"), parsed
    assert parsed["rows"][0]["description"] == "Market Shop"
    assert (await client.delete("imports/" + parsed["id"])).status_code == 204

    draft = await upload(client, data=CSV.encode("cp1251"))
    path = "imports/" + draft["id"]
    assert draft["count"] == 4 and draft["rows"][3]["skip_reason"] == "transfer"
    assert Decimal(draft["expense"]) == 431 and Decimal(draft["income"]) == 5000
    categories = (await client.get("categories")).json()
    transport = next(c["id"] for c in categories if c["name"] == "Транспорт")
    assert draft["rows"][0]["category_id"] == transport
    assert await balance(client) == start and (await client.get("transactions")).json() == []
    assert (await other.post(path + "/confirm")).status_code == 404
    assert (await other.delete(path)).status_code == 404
    assert (await client.post(path + "/confirm", json={"exclude_lines": [123]})).status_code == 422
    second = await upload(client)
    response = await client.post(path + "/confirm", json={"exclude_lines": [6]})
    assert response.status_code == 200 and response.json()["count"] == 3, response.text
    assert await balance(client) == start + 4759
    assert (await client.post(path + "/confirm")).status_code == 409
    assert (await client.post(f"imports/{second['id']}/confirm")).status_code == 409
    assert (await other.get("imports")).json() == []
    assert (await upload(other))["count"] == 4
    assert (await upload(client))["count"] == 1
    summary = (await client.get("transactions/summary?month=2026-03")).json()
    assert Decimal(summary["total_expense"]) == 241 and Decimal(summary["total_income"]) == 5000
    partial = await upload(client, "test.xlsx", excel())
    assert partial["rows"][0]["skip_reason"] == "duplicate" and partial["count"] == 1
    assert (await client.post(f"imports/{partial['id']}/confirm")).status_code == 200
    assert len((await client.get("imports")).json()) == 2
    assert (await client.delete(path)).status_code == 204
    assert (await client.delete(path)).status_code == 409
    assert await balance(client) == start + 10
    operations = (await client.get("transactions")).json()
    assert len(operations) == 1 and operations[0]["description"] == "Премия"
    assert (await upload(client))["count"] == 4
    alerts = (await client.get("notifications")).json()
    assert sum(a["title"] == "Импортёр" for a in alerts) == 1
    achievements = (await client.get("achievements")).json()["achievements"]
    assert any(a["title"] == "Импортёр" and a["state"] == "received" for a in achievements)
    async with AsyncSessionLocal.begin() as db:
        expired = await db.get(Statement, second["id"])
        expired.created_at = datetime.now(timezone.utc) - timedelta(hours=2)
    assert (await client.post(f"imports/{second['id']}/confirm")).status_code == 410


async def main():
    if engine.url.database != ":memory:":
        raise RuntimeError("Используйте DATABASE_URL=sqlite+aiosqlite:///:memory:")
    await init_db()
    url = "http://test/api/v1/"
    async with (
        AsyncClient(transport=ASGITransport(app=app), base_url=url) as client,
        AsyncClient(transport=ASGITransport(app=app), base_url=url) as other
    ):
        await check(client, other)
    print("Импорт CSV, PDF и XLSX проверен.")


if __name__ == "__main__":
    asyncio.run(main())
