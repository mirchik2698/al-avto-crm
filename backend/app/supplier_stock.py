"""Остатки поставщиков: разбор Excel (.xls/.xlsx/.xlsm), нормализация и применение.

Каждый поставщик присылает прайс в своём формате, поэтому колонки ищутся по
псевдонимам заголовков, а размер и сезон дополнительно вытаскиваются из
наименования. Применение атомарно: товары поставщика деактивируются, затем
создаются/обновляются по строкам прайса.
"""
import hashlib
import re
import secrets
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
from io import BytesIO

from openpyxl import load_workbook
from sqlalchemy import select

from app.models import Product, ProductType, StockList, TireSpec, WheelSpec

FIELD_ALIASES = {
    "brand": ("бренд", "производитель", "brand", "марка", "бренд/производитель"),
    "model": ("номенклатура", "наименование", "название", "модель", "товар", "model", "description", "наименование товара"),
    "price": ("цена", "price", "стоимость", "цена розница", "цена розн", "опт"),
    "stock": ("в ед. хранения", "свободный остаток", "остаток", "наличие", "количество", "кол-во", "кол", "шт", "stock"),
    "season": ("сезон", "сезонность", "season"),
    "bolt_pattern": ("разболтовка", "pcd", "bolt", "крепёж", "крепление"),
}
SIZE_RE = re.compile(r"(\d{3})\s*/\s*(\d{2,3})\s*[RР]\s*(\d{2}(?:\.\d)?)(?!\d)")
# Выгрузки 1С пишут типоразмер через два слэша: 155/65/13, 215/75/16C
IMPORT_SIZE_RE = re.compile(r"(\d{3})\s*/\s*(\d{2,3})\s*/\s*(\d{2})([CQ])?(?![\d])")
SEASON_HINTS = (("зим", "Зима"), ("лет", "Лето"), ("всесезон", "Всесезон"), ("all season", "Всесезон"))
SEASON_ALIASES = {"зим": "Зима", "лето": "Лето", "лет": "Лето", "всесезон": "Всесезон", "всес": "Всесезон"}
TRANSLIT = str.maketrans({
    "а": "a", "б": "b", "в": "v", "г": "g", "д": "d", "е": "e", "ё": "e", "ж": "zh", "з": "z",
    "и": "i", "й": "y", "к": "k", "л": "l", "м": "m", "н": "n", "о": "o", "п": "p", "р": "r",
    "с": "s", "т": "t", "у": "u", "ф": "f", "х": "h", "ц": "c", "ч": "ch", "ш": "sh", "щ": "sch",
    "ъ": "", "ы": "y", "ь": "", "э": "e", "ю": "yu", "я": "ya",
})


def slugify_code(name: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", str(name).lower().translate(TRANSLIT)).strip("-")
    return slug or "supplier"


def generate_api_key() -> str:
    return "sk-" + secrets.token_urlsafe(24)


def hash_api_key(key: str) -> str:
    return hashlib.sha256(key.encode("utf-8")).hexdigest()


def read_table(content: bytes, filename: str) -> list[list]:
    name = (filename or "").lower()
    if name.endswith(".xls"):
        import xlrd
        book = xlrd.open_workbook(file_contents=content)
        sheet = book.sheet_by_index(0)
        return [[sheet.cell_value(row, column) for column in range(sheet.ncols)] for row in range(sheet.nrows)]
    workbook = load_workbook(BytesIO(content), read_only=True, data_only=True)
    sheet = workbook.active
    return [list(row) for row in sheet.iter_rows(values_only=True)]


def detect_columns(rows: list[list]) -> tuple[int, dict[str, int]] | None:
    """Заголовок может быть разложен по нескольким строкам (выгрузки 1С), а
    наименования — без заголовка вовсе: тогда колонку ищем по содержимому."""
    for index in range(min(len(rows), 14)):
        window: dict[str, int] = {}
        used: set[int] = set()
        for shift in range(3):
            row_index = index + shift
            if row_index >= len(rows):
                break
            headers = [str(value).strip().lower() if value is not None else "" for value in rows[row_index]]
            for field, aliases in FIELD_ALIASES.items():
                if field in window or field == "model":
                    continue
                chosen = None
                for column, header in enumerate(headers):
                    if column in used or not header:
                        continue
                    if any(header == alias or header.startswith(alias) for alias in aliases):
                        chosen = column
                        if any(header == alias for alias in aliases):
                            break
                if chosen is not None:
                    window[field] = chosen
                    used.add(chosen)
        if "season" in window and not looks_like_season_values(rows, index, window["season"]):
            del window["season"]
        max_column = max((len(row) for row in rows[index:index + 3]), default=0)
        model_column = next((column for field, column in window.items() if field == "model"), None)
        if model_column is not None and not has_size_content(rows, index, model_column):
            del window["model"]
            used.discard(model_column)
        if "model" not in window:
            for column in range(max_column):
                if column in used:
                    continue
                if has_size_content(rows, index, column):
                    window["model"] = column
                    break
        if "model" in window and len(window) >= 2:
            return index, window
    return None


def has_size_content(rows: list[list], start: int, column: int) -> bool:
    hits = 0
    for values in rows[start + 1:start + 80]:
        text = str(values[column]).strip() if column < len(values) and values[column] is not None else ""
        if SIZE_RE.search(text) or IMPORT_SIZE_RE.search(text) or WHEEL_SIZE_RE.search(text):
            hits += 1
            if hits >= 3:
                return True
    return False


def looks_like_season_values(rows: list[list], header_end: int, column: int) -> bool:
    seen = 0
    for values in rows[header_end + 1:header_end + 60]:
        if column >= len(values) or values[column] is None:
            continue
        text = str(values[column]).strip().lower()
        if not text:
            continue
        seen += 1
        if any(hint in text for hint in ("зим", "лет", "всесезон", "all season")):
            return True
        if seen >= 30:
            break
    return False


def clean_price(value) -> Decimal | None:
    text = re.sub(r"[^\d,.]", "", str(value or "")).replace(",", ".")
    if not text:
        return None
    try:
        price = Decimal(text)
    except InvalidOperation:
        return None
    return price if price > 0 else None


def clean_stock(value) -> int:
    text = str(value or "").strip().lower()
    if text in ("много", "мн.", "много.", ">10"):
        return 99
    match = re.search(r">?\s*(\d+)", text.replace(" ", ""))
    if not match:
        return 0
    number = int(match.group(1))
    return number + 1 if text.startswith(">") else number


GROUP_ROW_RE = re.compile(r"^\.\S|\d{1,2}\"$|^итог$|^зим[а-я]*$|^лет[а-я]*$|^всесезон", re.IGNORECASE)


def parse_season(text: str) -> str | None:
    low = str(text or "").lower()
    for hint, season in SEASON_HINTS:
        if hint in low:
            return season
    for alias, season in SEASON_ALIASES.items():
        if low.strip().startswith(alias):
            return season
    return None


def parse_model(model: str) -> tuple[int | None, int | None, int | None, str | None]:
    text = str(model or "")
    size = SIZE_RE.search(text) or IMPORT_SIZE_RE.search(text)
    width, profile, diameter = (None, None, None)
    if size:
        width, profile = int(size.group(1)), int(size.group(2))
        diameter = int(float(size.group(3))) if size.group(3) else None
    return width, profile, diameter, parse_season(text)


def extract_brand(model: str) -> str | None:
    """Бренд в 1С-выгрузках идёт сразу после типоразмера: '205/55 R16 MICHELIN X-Ice…'."""
    match = re.match(r"\s*\d{3}\s*/\s*\d{2,3}\s*[/Rr]\s*\d{2}[A-Za-z]?\s+([A-Za-zА-Яа-я][^\d\s]{1,18})(?=\s+\S|\s*$)",
                     str(model or ""))
    return match.group(1).strip() if match else None


def preview_supplier_stock(content: bytes, filename: str) -> dict:
    rows = read_table(content, filename)
    detected = detect_columns(rows)
    if not detected:
        return {"columns": {}, "valid_rows": [], "errors": [
            {"row": 1, "message": "Не найдены заголовки (наименование/цена/остаток). Проверьте формат файла."}]}
    header_index, mapping = detected
    valid, errors = [], []
    for index, values in enumerate(rows[header_index + 1:], start=header_index + 2):
        if not any(value is not None and str(value).strip() for value in values):
            continue
        def cell(field):
            column = mapping.get(field)
            return values[column] if column is not None and column < len(values) else None
        brand = str(cell("brand") or "").strip()
        model = str(cell("model") or "").strip()
        if GROUP_ROW_RE.match(model.lower().strip()):
            continue
        price = clean_price(cell("price"))
        stock = clean_stock(cell("stock"))
        if not model or price is None:
            continue
        kind = detect_row_kind(model, str(cell("bolt_pattern") or ""))
        brand = brand or extract_brand(model) or (model.split()[0] if not model[0].isdigit() else "—")
        if kind == "wheel":
            specs = parse_wheel_model(model, str(cell("bolt_pattern") or ""))
            valid.append({"row": index, "kind": "wheel", "brand": brand, "model": model,
                          "price": str(price), "stock": stock, **specs})
            continue
        width, profile, diameter, season = parse_model(model)
        season = parse_season(str(cell("season") or "")) or season
        if width is None or profile is None or diameter is None:
            continue
        valid.append({"row": index, "kind": "tire", "brand": brand, "model": model,
                      "price": str(price), "stock": stock, "season": season or "Всесезон",
                      "width": width, "profile": profile, "diameter": diameter})
    return {"columns": {field: column + 1 for field, column in mapping.items()},
            "valid_rows": valid, "errors": errors}


WHEEL_SIZE_RE = re.compile(r"(?<![0-9.])([0-9]{1,2}(?:\.[0-9])?)\s*(?:J)?\s*[RrPхx*/]\s*([0-9]{2})(?![0-9])", re.IGNORECASE)
BOLT_RE = re.compile(r"(?<![0-9A-Za-z])([4-6])\s*(?:[/xх*]\s*([0-9]{2,3}(?:[.,][0-9]{1,2})?)|(\s+[0-9]{2}(?:\.[0-9])?(?![0-9])))", re.IGNORECASE)


def detect_row_kind(model: str, extra_bolt: str | None = None) -> str:
    text = str(model or "")
    if SIZE_RE.search(text) or IMPORT_SIZE_RE.search(text):
        return "tire"
    if BOLT_RE.search(text) or WHEEL_SIZE_RE.search(text):
        return "wheel"
    if extra_bolt and parse_bolt_pattern(extra_bolt):
        return "wheel"
    return "unknown"


def parse_bolt_pattern(text: str) -> str | None:
    bolt = BOLT_RE.search(str(text or ""))
    if not bolt:
        return None
    pcd = (bolt.group(2) or bolt.group(3) or "").strip()
    return f"{int(bolt.group(1))}x{pcd.replace(',', '.')}" if pcd else None


def parse_wheel_model(model: str, extra_bolt: str | None = None) -> dict | None:
    text = str(model or "")
    size = WHEEL_SIZE_RE.search(text)
    bolt = parse_bolt_pattern(text) or parse_bolt_pattern(extra_bolt)
    if not size and not bolt:
        return None
    diameter, width = (int(size.group(2)), float(size.group(1))) if size else (0, 0.0)
    return {"diameter": diameter, "width": width, "bolt_pattern": bolt or "—"}


def normalize_ingest_item(item: dict, index: int) -> dict:
    model = str(item.get("model") or "").strip()
    price = clean_price(item.get("price"))
    if not model or price is None:
        raise ValueError(f"Строка {index + 1}: нет наименования или цены")
    brand = str(item.get("brand") or "").strip() or extract_brand(model) or (model.split()[0] if not model[0].isdigit() else "—")
    kind = detect_row_kind(model)
    if kind == "wheel":
        specs = parse_wheel_model(model, item.get("bolt_pattern"))
        return {"row": index + 1, "kind": "wheel", "brand": brand, "model": model, "price": str(price),
                "stock": clean_stock(item.get("stock")), **specs}
    width, profile, diameter, season = parse_model(model)
    season = item.get("season") or season
    if width is None or profile is None or diameter is None:
        raise ValueError(f"Строка {index + 1}: не распознан размер (шина 225/50 R18 или диск 7.5 R18 5x112)")
    return {"row": index + 1, "kind": "tire", "brand": brand, "model": model, "price": str(price),
            "stock": clean_stock(item.get("stock")), "season": season or "Всесезон",
            "width": width, "profile": profile, "diameter": diameter}


def apply_stock(db, supplier, rows: list[dict], source: str, filename: str | None) -> dict:
    current = db.scalars(select(Product).where(Product.supplier == supplier.name)).all()
    index = {}
    for product in current:
        key = (product.type.value, (product.brand or "").strip().lower(), (product.model or "").strip().lower())
        index.setdefault(key, product)
    factor = Decimal(1) + (supplier.markup_percent or Decimal(0)) / Decimal(100)
    seen, created, updated = set(), 0, 0
    for row in rows:
        kind = row.get("kind", "tire")
        key = (kind, str(row["brand"]).strip().lower(), str(row["model"]).strip().lower())
        seen.add(key)
        price = (Decimal(str(row["price"])) * factor).quantize(Decimal("0.01"))
        product = index.get(key)
        if product and product.type == ProductType.tire and kind == "tire":
            product.price, product.stock, product.active = price, row["stock"], True
            if product.tire and row.get("season"):
                product.tire.season = row["season"]
            updated += 1
        elif product and product.type == ProductType.wheel and kind == "wheel":
            product.price, product.stock, product.active = price, row["stock"], True
            if product.wheel:
                product.wheel.diameter = product.wheel.diameter or row["diameter"] or 10
                product.wheel.width = product.wheel.width or Decimal(str(row["width"])) or Decimal("5.0")
                product.wheel.center_bore = product.wheel.center_bore or Decimal("58.6")
                product.wheel.bolt_pattern = product.wheel.bolt_pattern or row["bolt_pattern"]
            updated += 1
        elif kind == "wheel":
            product = Product(type=ProductType.wheel, brand=row["brand"], model=row["model"],
                              price=price, stock=row["stock"], active=True, supplier=supplier.name,
                              wheel=WheelSpec(diameter=row["diameter"] or 10, bolt_pattern=row["bolt_pattern"],
                                              width=Decimal(str(row["width"])) or Decimal("5.0"), center_bore=Decimal("58.6"),
                                              et=Decimal("0.0"), color="—"))
            db.add(product)
            created += 1
        else:
            product = Product(type=ProductType.tire, brand=row["brand"], model=row["model"],
                              price=price, stock=row["stock"], active=True, supplier=supplier.name,
                              tire=TireSpec(width=row["width"], profile=row["profile"], diameter=row["diameter"],
                                            season=row["season"], load_index="—"))
            db.add(product)
            created += 1
        index[key] = product
    deactivated = 0
    for key, product in index.items():
        if key not in seen and product.supplier == supplier.name and product.active:
            product.active = False
            deactivated += 1
    supplier.last_sync_at = datetime.now(timezone.utc)
    db.add(StockList(supplier_id=supplier.id, source=source, filename=filename,
                     rows_total=len(rows), rows_ok=len(rows), rows_failed=0))
    db.flush()
    return {"created": created, "updated": updated, "deactivated": deactivated}
