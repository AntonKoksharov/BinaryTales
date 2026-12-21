import csv
import re
from datetime import date, datetime
from decimal import Decimal
from io import BytesIO, StringIO
from zipfile import ZipFile

from openpyxl import load_workbook
from pypdf import PdfReader

from app.schemas.statement import StatementRow

MAX_ROWS = 1000
COLUMNS = {
    "date": ("дата", "дата операции", "дата и время операции", "дата платежа", "date"),
    "description": ("описание", "описание операции", "назначение платежа", "наименование", "description"),
    "amount": ("сумма", "сумма операции", "сумма платежа", "сумма в валюте счета", "amount"),
    "expense": ("списание", "расход", "дебет", "сумма списания", "debit"),
    "income": ("поступление", "зачисление", "доход", "кредит", "сумма зачисления", "credit"),
    "type": ("тип", "тип операции", "направление", "type"),
    "currency": ("валюта", "валюта операции", "валюта платежа", "currency"),
    "status": ("статус", "статус операции", "status"),
}


class StatementError(ValueError):
    """Сообщение для пользователя без содержимого выписки."""


def parse_date(value: object) -> date:
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    text = str(value).strip()
    if not re.fullmatch(r"(\d{2}\.\d{2}\.\d{4}|\d{4}-\d{2}-\d{2})([ T]\d{2}:\d{2}(:\d{2})?)?", text):
        raise StatementError("Ожидается дата ДД.ММ.ГГГГ или ГГГГ-ММ-ДД.")
    try:
        return datetime.strptime(text[:10], "%d.%m.%Y" if "." in text else "%Y-%m-%d").date()
    except ValueError as exc:
        raise StatementError("Некорректная дата.") from exc


def money(value: str) -> Decimal:
    value = re.sub(r"\s*(₽|руб\.?|RUB|RUR)$", "", value.strip(), flags=re.I)
    value = value.replace("−", "-").replace("\u00a0", " ").replace("\u202f", " ")
    if not re.fullmatch(r"[+-]?\s*(?:\d{1,10}|\d{1,3}(?: \d{3}){1,3})(?:[,.]\d{1,2})?", value):
        raise StatementError("Проверьте сумму в рублях и разделитель копеек.")
    amount = Decimal("".join(value.split()).replace(",", "."))
    if abs(amount) > Decimal("9999999999.99"):
        raise StatementError("Слишком большая сумма.")
    return amount.quantize(Decimal("0.01"))


def operation(line: int, day: object, description: str, amount: Decimal) -> StatementRow:
    description = " ".join(description.split())
    if not description or len(description) > 255 or "\x00" in description:
        raise StatementError("Описание должно содержать от 1 до 255 символов.")
    if not amount:
        raise StatementError("Сумма операции равна нулю.")
    row = StatementRow(line=line, date=parse_date(day), amount=abs(amount),
                       type="income" if amount > 0 else "expense", description=description)
    if re.search(r"между (?:своими|собственными) (?:счетами|картами)|перевод (?:самому )?себе|"
                 r"перевод на (?:свою карту|свой счет)", description.casefold().replace("ё", "е")):
        row.skip_reason = "transfer"
    return row


def table_operation(line: int, cells: list, columns: dict[str, int], unsigned_as_expense: bool) -> StatementRow:
    def get(key: str) -> str:
        if key not in columns or cells[columns[key]] is None:
            return ""
        return str(cells[columns[key]]).strip()

    if get("currency").upper() not in ("", "RUB", "RUR", "₽", "643", "РУБ", "РУБ."):
        raise StatementError("Поддерживаются только рубли.")
    if get("status").casefold() not in ("", "ok", "успешно", "проведена", "исполнено", "выполнена", "success"):
        raise StatementError("Уберите неподтверждённую операцию или проверьте её статус.")
    if "expense" in columns or "income" in columns:
        debit = money(get("expense") or "0")
        credit = money(get("income") or "0")
        if (debit and credit) or credit < 0:
            raise StatementError("Проверьте столбцы списания и зачисления.")
        amount = credit - abs(debit)
    else:
        amount = money(get("amount"))
        kind = get("type").casefold()
        if kind in ("расход", "списание", "дебет", "expense", "debit", "покупка"):
            amount = -abs(amount)
        elif kind in ("доход", "поступление", "зачисление", "кредит", "income", "credit"):
            if amount < 0:
                raise StatementError("Отрицательная сумма для дохода.")
        elif kind:
            raise StatementError("Неизвестный тип операции.")
        elif unsigned_as_expense and not get("amount").startswith("+"):
            amount = -abs(amount)
    return operation(line, cells[columns["date"]], get("description"), amount)


def table_rows(records, unsigned_as_expense: bool) -> list[StatementRow]:
    columns = {}
    result = []
    for line, cells in enumerate(records, 1):
        if line > MAX_ROWS + 50 or len(cells) > 100:
            raise StatementError("Слишком большая таблица. Разделите выписку на части.")
        if not any(v is not None and str(v).strip() for v in cells):
            continue
        if not columns:
            headers = [" ".join(str(v).casefold().replace("ё", "е").split()) for v in cells]
            headers = [re.sub(r"[, ]*\(?(руб\.?|rub|₽)\)?$", "", v) for v in headers]
            matches = {key: i for i, label in enumerate(headers) for key, names in COLUMNS.items() if label in names}
            if {"date", "description"} <= matches.keys() and matches.keys() & {"amount", "income", "expense"}:
                columns = matches
            continue
        try:
            if len(cells) <= max(columns.values()):
                raise StatementError("Недостаточно столбцов.")
            if any(isinstance(v, str) and len(v) > 2000 for v in cells):
                raise StatementError("Слишком длинное значение в таблице.")
            result.append(table_operation(line, cells, columns, unsigned_as_expense))
        except StatementError as exc:
            raise StatementError(f"Строка {line}. {exc}") from exc
    if not columns:
        raise StatementError("Нужны столбцы Дата, Описание и Сумма либо Списание/Зачисление.")
    return result


def read_csv(data: bytes, unsigned_as_expense: bool) -> list[StatementRow]:
    try:
        text = data.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = data.decode("cp1251")
    header = next((s for s in text.splitlines() if re.search(r"дата|date", s, re.I)
                   and re.search(r"описание|назначение|наименование|description", s, re.I)), "")
    delimiter = max(";\t,", key=header.count)
    return table_rows(csv.reader(StringIO(text), delimiter=delimiter, strict=True), unsigned_as_expense)


def read_excel(data: bytes, unsigned_as_expense: bool) -> list[StatementRow]:
    with ZipFile(BytesIO(data)) as archive:
        if len(archive.filelist) > 500 or sum(f.file_size for f in archive.filelist) > 25_000_000:
            raise StatementError("Слишком большой файл XLSX.")
    book = load_workbook(BytesIO(data), read_only=True, data_only=True, keep_links=False)
    try:
        sheet = book.active
        if (sheet.max_column or 0) > 100 or (sheet.max_row or 0) > MAX_ROWS + 50:
            raise StatementError("Разделите таблицу на части.")
        return table_rows(sheet.iter_rows(values_only=True, max_col=100), unsigned_as_expense)
    finally:
        book.close()


PDF_AMOUNT = r"(?:\d{1,3}(?: \d{3})+|\d+)[,.]\d{2}"
PDF_LINE = re.compile(
    r"(?P<day>\d{2}\.\d{2}\.\d{4}|\d{4}-\d{2}-\d{2})\s+"
    r"(?:(?P<time>\d\d:\d\d(?::\d\d)?)\s+)?(?:\d{6}\s+)?"
    rf"(?P<description>.+?)\s+(?P<amount>[+−-]?\s*{PDF_AMOUNT})(?:\s*(?:₽|RUB|руб\.?))?"
    rf"(?:\s+(?P<balance>[−-]?{PDF_AMOUNT})(?:\s*₽)?)?", re.I
)


def read_pdf(data: bytes, unsigned_as_expense: bool) -> list[StatementRow]:
    if not data.startswith(b"%PDF-"):
        raise StatementError("Некорректный заголовок PDF.")
    pdf = PdfReader(BytesIO(data))
    if pdf.is_encrypted or len(pdf.pages) > 50:
        raise StatementError("Нужен PDF без пароля, не более 50 страниц.")
    result = []
    number = 0
    for page in pdf.pages:
        text = page.extract_text(extraction_mode="layout")
        if not text.strip():
            raise StatementError("В PDF нет текста. Загрузите выписку без сканов.")
        if re.search(r"\b(?:USD|EUR|CNY)\b|[$€]", text, re.I):
            raise StatementError("Выберите выписку только в рублях.")
        previous_timed = False
        if len(text) > 250000:
            raise StatementError("Слишком много текста на странице PDF.")
        for line in text.splitlines():
            number += 1
            line = " ".join(line.split())
            if not re.match(r"^(?:\d{2}\.\d{2}\.\d{4}|\d{4}-\d{2}-\d{2})\b", line):
                continue
            if len(line) > 600:
                raise StatementError(f"Строка PDF {number} слишком длинная.")
            match = PDF_LINE.fullmatch(line)
            # В двухстрочной выписке за временем покупки следует дата обработки и название магазина.
            if previous_timed and not match and not re.search(r"\d\d:\d\d|\d[.,]\d\d\b", line[10:]):
                detail = line[10:].strip()
                last = result[-1]
                result[-1] = operation(last.line, last.date, (last.description + " " + detail).strip(),
                                       last.amount if last.type == "income" else -last.amount)
                previous_timed = False
                continue
            if not match:
                raise StatementError(f"Строка PDF {number} не распознана. Проверьте формат или используйте CSV.")
            value = match["amount"].strip()
            amount = money(value)
            if value[0].isdigit():
                if not unsigned_as_expense and not (match["balance"] and match["time"]):
                    raise StatementError(f"Строка PDF {number}. Неясно, доход это или расход.")
                amount = -amount
            result.append(operation(number, match["day"], match["description"], amount))
            previous_timed = bool(match["time"])
    return result


def parse_statement(data: bytes, extension: str, unsigned_as_expense: bool = False) -> list[StatementRow]:
    readers = {"csv": read_csv, "xlsx": read_excel, "pdf": read_pdf}
    try:
        rows = readers[extension](data, unsigned_as_expense)
    except StatementError:
        raise
    except Exception as exc:
        raise StatementError("Не удалось прочитать выписку. Проверьте формат и содержимое файла.") from exc
    if not rows or len(rows) > MAX_ROWS:
        raise StatementError(f"Выписка должна содержать от 1 до {MAX_ROWS} операций.")
    return rows
