import asyncio
import logging
import shutil
from contextlib import asynccontextmanager, suppress
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path
from uuid import uuid4
from fastapi import Depends, FastAPI, File, Header, HTTPException, Query, UploadFile, status
from pydantic import BaseModel, Field
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload
from app.cleanup import clean_completed_orders
from app.config import settings
from app.database import get_db
from app.importing import preview_excel
from app.models import Branch, Client, Mailing, Order, OrderItem, OrderStatus, Product, ProductType, StockList, StorageStatus, Supplier, TireSpec, TireStorage, TireStoragePhoto, User, UserRole, WheelSpec
from app.schemas import (ClientIn, ClientOut, EmployeeIn, EmployeeOut, ImportConfirm, ImportPreview, IngestIn, MailingIn, MailingOut, OrderCreate, OrderOut,
                         OrderPhoneFlagIn, OrderStatusIn, ProductIn, ProductOut, StockConfirmIn, StorageStatusIn, SupplierIn, TokenOut, TireStorageIn, TireStorageOut, TireStoragePhotoOut, UserOut)
from app.security import create_access_token, current_user, hash_password, require_roles, verify_password
from app.supplier_stock import (apply_stock, generate_api_key, hash_api_key, normalize_ingest_item,
                                preview_supplier_stock, slugify_code)

logger = logging.getLogger(__name__)

STORAGE_PHOTO_MAX_BYTES = 10 * 1024 * 1024
STORAGE_PHOTO_MAX_COUNT = 12


def storage_photo_directory(record_id: int) -> Path:
    return Path(settings.storage_photo_dir) / str(record_id)


def tire_storage_or_404(db: Session, record_id: int) -> TireStorage:
    record = db.get(TireStorage, record_id)
    if not record:
        raise HTTPException(404, "Запись не найдена")
    return record


def tire_storage_photo_or_404(db: Session, record_id: int, photo_id: int) -> TireStoragePhoto:
    photo = db.get(TireStoragePhoto, photo_id)
    if not photo or photo.storage_id != record_id:
        raise HTTPException(404, "Фотография не найдена")
    return photo


def storage_photo_format(content: bytes) -> tuple[str, str]:
    if content.startswith(b"\xff\xd8\xff"):
        return "image/jpeg", ".jpg"
    if content.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png", ".png"
    if len(content) >= 12 and content[:4] == b"RIFF" and content[8:12] == b"WEBP":
        return "image/webp", ".webp"
    raise HTTPException(422, "Поддерживаются только фотографии JPG, PNG или WebP")


async def periodically_clean_orders():
    while True:
        try:
            count = await asyncio.to_thread(clean_completed_orders)
            if count:
                logger.info("Удалено завершённых заказов старше 30 дней: %s", count)
        except Exception:
            logger.exception("Не удалось удалить просроченные заказы")
        await asyncio.sleep(3600)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    cleanup = asyncio.create_task(periodically_clean_orders())
    try:
        yield
    finally:
        cleanup.cancel()
        with suppress(asyncio.CancelledError):
            await cleanup


app = FastAPI(title="АлАвто API", version="0.2.0", description="API шинного центра. Отправка рассылок пока не реализована.", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=[item.strip() for item in settings.cors_origins.split(",")], allow_credentials=True, allow_methods=["*"], allow_headers=["*"])

CATALOG_SOURCES = {1: ("discovery",), 2: ("asia tyres", "asia tires", "asia")}

def source_supplier_names(db: Session, source: int) -> list[str]:
    names = list(CATALOG_SOURCES.get(source, ()))
    for supplier in db.scalars(select(Supplier).where(Supplier.wheel_sources == source)).all():
        low = supplier.name.lower().strip()
        if low not in names:
            names.append(low)
    return names

def filter_catalog_source(query, source, db: Session):
    if source is None:
        return query
    return query.where(func.lower(func.trim(Product.supplier)).in_(source_supplier_names(db, source)))

def product_query():
    return select(Product).options(selectinload(Product.tire), selectinload(Product.wheel))

def product_or_404(db: Session, product_id: int) -> Product:
    product = db.scalar(product_query().where(Product.id == product_id))
    if not product:
        raise HTTPException(404, "Товар не найден")
    return product

def assign_product(product: Product, payload: ProductIn) -> Product:
    product.type, product.brand, product.model = payload.type, payload.brand, payload.model
    product.price, product.stock, product.active = payload.price, payload.stock, payload.active
    product.image_url, product.supplier = payload.image_url, payload.supplier
    if payload.type == ProductType.tire:
        product.wheel = None
        product.tire = TireSpec(**payload.tire.model_dump())
    else:
        product.tire = None
        product.wheel = WheelSpec(**payload.wheel.model_dump())
    return product

def create_product(db: Session, payload: ProductIn) -> Product:
    product = assign_product(Product(), payload)
    db.add(product)
    return product

def order_or_404(db: Session, order_id: int, *, lock: bool = False) -> Order:
    query = select(Order).options(selectinload(Order.items)).where(Order.id == order_id)
    order = db.scalar(query.with_for_update() if lock else query)
    if not order:
        raise HTTPException(404, "Заказ не найден")
    return order

def branch_or_404(db: Session, branch_id: int | None) -> Branch:
    branch = db.get(Branch, branch_id)
    if not branch:
        raise HTTPException(404, "Филиал не найден")
    return branch

def employee_branch_id(user: User) -> int | None:
    """Филиал сотрудника; у администратора None — доступ ко всем филиалам."""
    if user.role == UserRole.employee and user.branch_id is None:
        raise HTTPException(403, "Сотруднику не назначен филиал")
    return user.branch_id if user.role == UserRole.employee else None

def require_order_edit(user: User | None, order: Order) -> None:
    if user is None:
        return
    branch = employee_branch_id(user)
    if branch is not None and order.branch_id != branch:
        raise HTTPException(403, "Этот заказ создан в другом филиале — редактировать может только его филиал или Администратор")

def require_client_edit(user: User, client: Client) -> None:
    branch = employee_branch_id(user)
    if branch is not None and client.branch_id != branch:
        raise HTTPException(403, "Клиент из другой базы — доступ только у Администратора")

# Клиентская база общая для обоих филиалов: сотрудники видят и правят всех клиентов,
# независимо от того, каким филиалом клиент был заведён.

# Автораспределение заказов по филиалу создавшего сотрудника (2026-11-28).
# Логин → (варианты кода филиала, варианты названия): nikolay → «АлАвто», sergey-admin → «Дискотека».
# Название сравнивается точным совпадением и по коду: в PostgreSQL с локалью C
# lower()/ILIKE не работают для кириллицы, а код филиала «АлАвто» на сервере — alavto.
CREATOR_BRANCH = {
    "nikolay": ("alavto", "al-avto", "АлАвто"),
    "sergey-admin": ("diskoteka", "Дискотека"),
}

def creator_branch_id(db: Session, user: User | None) -> int | None:
    """Филиал для нового заказа: по логину создателя, иначе — филиал сотрудника."""
    if user is None:
        return None
    target = CREATOR_BRANCH.get((user.login or "").lower())
    if target:
        conditions = []
        for value in target:
            if value.isascii():
                conditions.append(func.lower(Branch.code) == value.lower())
            else:
                conditions.append(Branch.name == value)
        branch = db.scalar(select(Branch).where(or_(*conditions)))
        if branch:
            return branch.id
    return employee_branch_id(user)

def apply_order_status(order: Order, status: OrderStatus) -> None:
    if status == OrderStatus.completed and order.status != OrderStatus.completed.value:
        order.completed_at = datetime.now(timezone.utc)
    elif status != OrderStatus.completed:
        order.completed_at = None
    order.status = status.value


def assign_order(db: Session, order: Order, payload: OrderCreate, creator: User | None = None) -> Order:
    if payload.new_client is not None:
        branch = employee_branch_id(creator) if creator else None
        client = Client(**payload.new_client.model_dump(), branch_id=branch or 1)
        db.add(client)
        db.flush()
        client_id: int | None = client.id
    else:
        client_id = payload.client_id
    if not client_id:
        raise HTTPException(422, "Клиент не найден")
    client = db.get(Client, client_id)
    if not client:
        raise HTTPException(422, "Клиент не найден")
    if creator is not None:
        require_client_edit(creator, client)
    for item in payload.items:
        if item.product_id is not None:
            product_or_404(db, item.product_id)
    if order.branch_id is None:
        # Филиал проставляется при создании заказа (nikolay → «АлАвто»,
        # sergey-admin → «Дискотека») и не меняется при последующих правках.
        order.branch_id = creator_branch_id(db, creator) or client.branch_id
    order.client_id = client_id
    # Поставщик заказа — сводка по позициям: заказы делаются не из нашей номенклатуры.
    order.supplier = payload.supplier or (payload.items[0].supplier if payload.items else None)
    order.comment, order.total_amount, order.deposit = payload.comment, payload.total_amount, payload.deposit
    order.expected_receive_date = payload.expected_receive_date
    order.remainder = max(payload.total_amount - payload.deposit, Decimal("0"))
    apply_order_status(order, payload.status)
    order.items = [OrderItem(name=item.name, supplier=item.supplier, product_id=item.product_id,
                             quantity=item.quantity, unit_price=item.unit_price) for item in payload.items]
    return order

def supplier_or_404(db: Session, supplier_id: int) -> Supplier:
    supplier = db.get(Supplier, supplier_id)
    if not supplier:
        raise HTTPException(404, "Поставщик не найден")
    return supplier

def supplier_by_code(db: Session, code: str) -> Supplier | None:
    return db.scalar(select(Supplier).where(Supplier.code == code))

def unique_supplier_code(db: Session, name: str) -> str:
    base = slugify_code(name)
    code, suffix = base, 1
    while db.scalar(select(Supplier.id).where(Supplier.code == code)):
        suffix += 1
        code = f"{base}-{suffix}"
    return code

def supplier_tire_variant(supplier: Supplier) -> int | None:
    low = supplier.name.strip().lower().replace("-", " ")
    for number, names in CATALOG_SOURCES.items():
        if low.split()[0] in names or low in names:
            return number
    return None

def supplier_variant(supplier: Supplier) -> str | None:
    tire_number = supplier_tire_variant(supplier)
    if tire_number:
        return f"Шины: вариант {tire_number}"
    if supplier.wheel_sources:
        return f"Диски: вариант {supplier.wheel_sources}"
    return None

def supplier_payload(db: Session, supplier: Supplier) -> dict:
    lists = db.scalars(select(StockList).where(StockList.supplier_id == supplier.id).order_by(StockList.id.desc())).all()
    last = lists[0] if lists else None
    return {"id": supplier.id, "name": supplier.name, "code": supplier.code,
            "markup_percent": str(supplier.markup_percent), "active": supplier.active,
            "has_key": bool(supplier.api_key_hash), "last_sync_at": supplier.last_sync_at,
            "lists": len(lists), "last_rows_ok": last.rows_ok if last else None,
            "wheel_sources": supplier.wheel_sources, "tire_variant": supplier_tire_variant(supplier),
            "variant": supplier_variant(supplier)}

@app.get("/api/users", response_model=list[EmployeeOut], tags=["employees"])
def list_users(db: Session = Depends(get_db), _: User = Depends(require_roles(UserRole.admin))):
    return db.scalars(select(User).order_by(User.id)).all()

@app.post("/api/users", response_model=EmployeeOut, status_code=201, tags=["employees"])
def add_user(payload: EmployeeIn, db: Session = Depends(get_db), _: User = Depends(require_roles(UserRole.admin))):
    if db.scalar(select(User.id).where(func.lower(User.login) == payload.login.lower())):
        raise HTTPException(409, "Такой логин уже занят")
    if not payload.password:
        raise HTTPException(422, "Пароль обязателен при создании сотрудника")
    if payload.branch_id is not None:
        branch_or_404(db, payload.branch_id)
    user = User(name=payload.name, login=payload.login, password_hash=hash_password(payload.password),
                role=payload.role, branch_id=payload.branch_id)
    db.add(user); db.commit(); db.refresh(user); return user

@app.put("/api/users/{user_id}", response_model=EmployeeOut, tags=["employees"])
def update_user(user_id: int, payload: EmployeeIn, db: Session = Depends(get_db), admin: User = Depends(require_roles(UserRole.admin))):
    user = db.get(User, user_id)
    if not user: raise HTTPException(404, "Сотрудник не найден")
    if db.scalar(select(User.id).where(func.lower(User.login) == payload.login.lower(), User.id != user_id)):
        raise HTTPException(409, "Такой логин уже занят")
    if payload.branch_id is not None:
        branch_or_404(db, payload.branch_id)
    user.name, user.login = payload.name, payload.login
    user.role, user.branch_id = payload.role, payload.branch_id
    if payload.password:
        user.password_hash = hash_password(payload.password)
    db.commit(); db.refresh(user); return user

@app.delete("/api/users/{user_id}", status_code=204, tags=["employees"])
def delete_user(user_id: int, db: Session = Depends(get_db), admin: User = Depends(require_roles(UserRole.admin))):
    user = db.get(User, user_id)
    if not user: raise HTTPException(404, "Сотрудник не найден")
    if user.id == admin.id:
        raise HTTPException(409, "Нельзя удалить свою учётную запись")
    if db.scalar(select(Mailing.id).where(Mailing.author_id == user_id)):
        raise HTTPException(409, "У сотрудника есть рассылки — удаление недоступно")
    db.delete(user); db.commit()

@app.get("/api/health")
def health(): return {"status": "ok"}

@app.post("/api/auth/login", response_model=TokenOut, tags=["auth"])
def login(form: OAuth2PasswordRequestForm = Depends(), db: Session = Depends(get_db)):
    user = db.scalar(select(User).where(User.login == form.username))
    if not user or not verify_password(form.password, user.password_hash):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Неверный логин или пароль", headers={"WWW-Authenticate": "Bearer"})
    return TokenOut(access_token=create_access_token(user), user=user)

@app.get("/api/auth/me", response_model=UserOut, tags=["auth"])
def me(user: User = Depends(current_user)): return user

@app.get("/api/branches", tags=["branches"])
def list_branches(db: Session = Depends(get_db), _: User = Depends(current_user)):
    return [{"id": branch.id, "name": branch.name, "code": branch.code}
            for branch in db.scalars(select(Branch).order_by(Branch.id)).all()]

@app.get("/api/catalog/tires", response_model=list[ProductOut], tags=["catalog"])
def tires(width: int | None = None, profile: int | None = None, diameter: int | None = None, season: str | None = None,
          price_from: Decimal | None = None, price_to: Decimal | None = None, min_stock: int | None = None,
          commercial: bool | None = None, studded: bool | None = None, source: int | None = Query(None, ge=1, le=2), db: Session = Depends(get_db)):
    query = product_query().join(TireSpec).where(Product.type == ProductType.tire, Product.active.is_(True))
    query = filter_catalog_source(query, source, db)
    for column, value in [(TireSpec.width, width), (TireSpec.profile, profile), (TireSpec.diameter, diameter), (TireSpec.season, season), (TireSpec.commercial, commercial), (TireSpec.studded, studded)]:
        if value is not None: query = query.where(column == value)
    if price_from is not None: query = query.where(Product.price >= price_from)
    if price_to is not None: query = query.where(Product.price <= price_to)
    if min_stock is not None: query = query.where(Product.stock >= min_stock)
    return db.scalars(query.order_by(Product.id.desc())).all()

@app.get("/api/catalog/wheels", response_model=list[ProductOut], tags=["catalog"])
def wheels(diameter: int | None = None, bolt_pattern: str | None = None, width: Decimal | None = None,
           center_bore: Decimal | None = None, et_from: Decimal | None = None, et_to: Decimal | None = None,
           source: int | None = Query(None, ge=1, le=7), db: Session = Depends(get_db)):
    query = product_query().join(WheelSpec).where(Product.type == ProductType.wheel, Product.active.is_(True))
    query = filter_catalog_source(query, source, db)
    for column, value in [(WheelSpec.diameter, diameter), (WheelSpec.bolt_pattern, bolt_pattern), (WheelSpec.width, width), (WheelSpec.center_bore, center_bore)]:
        if value is not None: query = query.where(column == value)
    if et_from is not None: query = query.where(WheelSpec.et >= et_from)
    if et_to is not None: query = query.where(WheelSpec.et <= et_to)
    return db.scalars(query.order_by(Product.id.desc())).all()

@app.get("/api/products", response_model=list[ProductOut], tags=["products"])
def list_products(db: Session = Depends(get_db), _: User = Depends(require_roles(UserRole.employee, UserRole.admin))):
    return db.scalars(product_query().order_by(Product.id.desc())).all()

@app.get("/api/order-products", response_model=list[ProductOut], tags=["orders"])
def order_products(db: Session = Depends(get_db), user: User = Depends(require_roles(UserRole.employee, UserRole.admin)), client_id: int | None = None):
    ids = select(OrderItem.product_id)
    if client_id is not None:
        client = db.get(Client, client_id)
        if not client:
            raise HTTPException(404, "Клиент не найден")
        require_client_edit(user, client)
        ids = ids.join(Order, Order.id == OrderItem.order_id).where(Order.client_id == client_id)
    return db.scalars(product_query().where(Product.id.in_(ids))).all()

@app.post("/api/products", response_model=ProductOut, status_code=201, tags=["products"])
def add_product(payload: ProductIn, db: Session = Depends(get_db), _: User = Depends(require_roles(UserRole.employee, UserRole.admin))):
    product = create_product(db, payload); db.commit(); return product_or_404(db, product.id)

@app.put("/api/products/{product_id}", response_model=ProductOut, tags=["products"])
def update_product(product_id: int, payload: ProductIn, db: Session = Depends(get_db), _: User = Depends(require_roles(UserRole.employee, UserRole.admin))):
    product = assign_product(product_or_404(db, product_id), payload); db.commit(); return product_or_404(db, product.id)

@app.delete("/api/products/{product_id}", status_code=204, tags=["products"])
def archive_product(product_id: int, db: Session = Depends(get_db), _: User = Depends(require_roles(UserRole.employee, UserRole.admin))):
    product_or_404(db, product_id).active = False; db.commit()

@app.get("/api/suppliers", tags=["suppliers"])
def list_suppliers(db: Session = Depends(get_db), _: User = Depends(require_roles(UserRole.employee, UserRole.admin))):
    suppliers = db.scalars(select(Supplier).order_by(Supplier.id)).all()
    return [supplier_payload(db, supplier) for supplier in suppliers]

@app.post("/api/suppliers", status_code=201, tags=["suppliers"])
def add_supplier(payload: SupplierIn, db: Session = Depends(get_db), _: User = Depends(require_roles(UserRole.employee, UserRole.admin))):
    if db.scalar(select(Supplier.id).where(func.lower(Supplier.name) == payload.name.lower())):
        raise HTTPException(409, "Такой поставщик уже есть")
    supplier = Supplier(name=payload.name, code=unique_supplier_code(db, payload.name), markup_percent=payload.markup_percent)
    db.add(supplier)
    db.commit()
    return supplier_payload(db, supplier)

@app.put("/api/suppliers/{supplier_id}", tags=["suppliers"])
def update_supplier(supplier_id: int, payload: SupplierIn, db: Session = Depends(get_db), _: User = Depends(require_roles(UserRole.employee, UserRole.admin))):
    supplier = supplier_or_404(db, supplier_id)
    supplier.name, supplier.markup_percent, supplier.active = payload.name, payload.markup_percent, supplier.active
    db.commit()
    return supplier_payload(db, supplier)

class WheelSourceIn(BaseModel):
    wheel_sources: int | None = Field(default=None, ge=1, le=7)

@app.put("/api/suppliers/{supplier_id}/wheel-sources", tags=["suppliers"])
def set_supplier_wheel_source(supplier_id: int, payload: WheelSourceIn | None = None, wheel_sources: int | None = Query(None, ge=1, le=7), db: Session = Depends(get_db), _: User = Depends(require_roles(UserRole.admin))):
    supplier = supplier_or_404(db, supplier_id)
    if payload is not None and payload.wheel_sources is not None:
        wheel_sources = payload.wheel_sources
    if wheel_sources is not None and db.scalar(select(Supplier.id).where(Supplier.wheel_sources == wheel_sources, Supplier.id != supplier_id)):
        raise HTTPException(409, f"Вариант {wheel_sources} для дисков уже занят поставщиком")
    supplier.wheel_sources = wheel_sources
    db.commit()
    return supplier_payload(db, supplier)

@app.post("/api/suppliers/{supplier_id}/key", tags=["suppliers"])
def issue_supplier_key(supplier_id: int, db: Session = Depends(get_db), user: User = Depends(require_roles(UserRole.admin))):
    supplier = supplier_or_404(db, supplier_id)
    api_key = generate_api_key()
    supplier.api_key_hash = hash_api_key(api_key)
    db.commit()
    return {"api_key": api_key, "ingest_url": f"/api/ingest/{supplier.code}"}

@app.get("/api/suppliers/{supplier_id}/lists", tags=["suppliers"])
def supplier_lists(supplier_id: int, db: Session = Depends(get_db), _: User = Depends(require_roles(UserRole.employee, UserRole.admin))):
    supplier = supplier_or_404(db, supplier_id)
    lists = db.scalars(select(StockList).where(StockList.supplier_id == supplier.id).order_by(StockList.id.desc()).limit(20)).all()
    return [{"id": item.id, "source": item.source, "filename": item.filename, "rows_total": item.rows_total,
             "rows_ok": item.rows_ok, "rows_failed": item.rows_failed, "created_at": item.created_at} for item in lists]

@app.post("/api/suppliers/{supplier_id}/stock/preview", tags=["suppliers"])
async def preview_supplier_file(supplier_id: int, file: UploadFile = File(...), db: Session = Depends(get_db), _: User = Depends(require_roles(UserRole.employee, UserRole.admin))):
    supplier_or_404(db, supplier_id)
    if not file.filename or not file.filename.lower().endswith((".xls", ".xlsx", ".xlsm")):
        raise HTTPException(422, "Поддерживаются только Excel .xls, .xlsx, .xlsm")
    content = await file.read(20 * 1024 * 1024 + 1)
    if len(content) > 20 * 1024 * 1024:
        raise HTTPException(413, "Размер Excel не должен превышать 20 МБ")
    result = preview_supplier_stock(content, file.filename)
    result["filename"] = file.filename
    return result

@app.post("/api/suppliers/{supplier_id}/stock/confirm", tags=["suppliers"])
def confirm_supplier_stock(supplier_id: int, payload: StockConfirmIn, db: Session = Depends(get_db), _: User = Depends(require_roles(UserRole.employee, UserRole.admin))):
    try:
        supplier = supplier_or_404(db, supplier_id)
        stats = apply_stock(db, supplier, [row.model_dump() for row in payload.rows], "excel", payload.filename)
        db.commit()
    except Exception:
        db.rollback()
        raise
    return {**stats, "supplier": supplier_payload(db, supplier)}

@app.post("/api/ingest/{code}", tags=["suppliers"])
def ingest_stock(code: str, payload: IngestIn, db: Session = Depends(get_db), x_api_key: str | None = Header(default=None)):
    supplier = supplier_by_code(db, code)
    if not supplier or not supplier.active:
        raise HTTPException(404, "Поставщик не найден")
    if not supplier.api_key_hash:
        raise HTTPException(401, "У поставщика не выдан API-ключ")
    if not x_api_key or hash_api_key(x_api_key) != supplier.api_key_hash:
        raise HTTPException(403, "Неверный API-ключ")
    rows, errors = [], []
    for index, item in enumerate(payload.items):
        try:
            rows.append(normalize_ingest_item(item.model_dump(), index))
        except ValueError as error:
            errors.append({"row": index + 1, "message": str(error)})
    if not rows:
        raise HTTPException(422, {"message": "Ни одна строка не распознана", "errors": errors})
    try:
        stats = apply_stock(db, supplier, rows, "api", None)
        db.commit()
    except Exception:
        db.rollback()
        raise
    return {**stats, "accepted": len(rows), "errors": errors}

@app.get("/api/clients", response_model=list[ClientOut], tags=["clients"])
def list_clients(branch_id: int | None = None, db: Session = Depends(get_db), user: User = Depends(require_roles(UserRole.employee, UserRole.admin))):
    """База клиентов общая: каждый сотрудник видит всех клиентов обоих филиалов."""
    query = select(Client).order_by(Client.id.desc())
    if branch_id is not None:
        query = query.where(Client.branch_id == branch_id)
    return db.scalars(query).all()

@app.post("/api/clients", response_model=ClientOut, status_code=201, tags=["clients"])
def add_client(payload: ClientIn, branch_id: int | None = None, db: Session = Depends(get_db), user: User = Depends(require_roles(UserRole.employee, UserRole.admin))):
    branch = employee_branch_id(user)
    if branch is None:
        branch = branch_id or 1  # администратор указывает базу, по умолчанию «АлАвто»
    client = Client(**payload.model_dump(), branch_id=branch)
    db.add(client); db.commit(); db.refresh(client); return client

@app.put("/api/clients/{client_id}", response_model=ClientOut, tags=["clients"])
def update_client(client_id: int, payload: ClientIn, branch_id: int | None = None, db: Session = Depends(get_db), user: User = Depends(require_roles(UserRole.employee, UserRole.admin))):
    client = db.get(Client, client_id)
    if not client: raise HTTPException(404, "Клиент не найден")
    for key, value in payload.model_dump().items(): setattr(client, key, value)
    if branch_id is not None:
        if user.role != UserRole.admin:
            raise HTTPException(403, "Менять филиал клиента может только Администратор")
        branch_or_404(db, branch_id)
        client.branch_id = branch_id
    db.commit(); db.refresh(client); return client

@app.delete("/api/clients/{client_id}", status_code=204, tags=["clients"])
def delete_client(client_id: int, db: Session = Depends(get_db), user: User = Depends(require_roles(UserRole.employee, UserRole.admin))):
    client = db.get(Client, client_id)
    if not client: raise HTTPException(404, "Клиент не найден")
    if db.scalar(select(Order.id).where(Order.client_id == client_id)):
        raise HTTPException(409, "У клиента есть заказы — сначала удалите или перенесите заказы")
    db.delete(client); db.commit()

@app.get("/api/tire-storage", response_model=list[TireStorageOut], tags=["tire-storage"])
def list_tire_storage(db: Session = Depends(get_db), _: User = Depends(require_roles(UserRole.employee, UserRole.admin)),
                      client_id: int | None = None, status: StorageStatus | None = None):
    query = select(TireStorage).order_by(TireStorage.id.desc())
    if client_id is not None:
        query = query.where(TireStorage.client_id == client_id)
    if status is not None:
        query = query.where(TireStorage.status == status.value)
    return db.scalars(query).all()

@app.get("/api/tire-storage/{record_id}/photos", response_model=list[TireStoragePhotoOut], tags=["tire-storage"])
def list_tire_storage_photos(record_id: int, db: Session = Depends(get_db), _: User = Depends(require_roles(UserRole.employee, UserRole.admin))):
    tire_storage_or_404(db, record_id)
    return db.scalars(select(TireStoragePhoto).where(TireStoragePhoto.storage_id == record_id).order_by(TireStoragePhoto.id)).all()

@app.post("/api/tire-storage/{record_id}/photos", response_model=TireStoragePhotoOut, status_code=201, tags=["tire-storage"])
async def upload_tire_storage_photo(record_id: int, file: UploadFile = File(...), db: Session = Depends(get_db), _: User = Depends(require_roles(UserRole.employee, UserRole.admin))):
    tire_storage_or_404(db, record_id)
    count = db.scalar(select(func.count(TireStoragePhoto.id)).where(TireStoragePhoto.storage_id == record_id)) or 0
    if count >= STORAGE_PHOTO_MAX_COUNT:
        raise HTTPException(409, f"К одной записи можно прикрепить не более {STORAGE_PHOTO_MAX_COUNT} фотографий")
    content = await file.read(STORAGE_PHOTO_MAX_BYTES + 1)
    if len(content) > STORAGE_PHOTO_MAX_BYTES:
        raise HTTPException(413, "Размер фотографии не должен превышать 10 МБ")
    mime_type, extension = storage_photo_format(content)
    original_name = (file.filename or "photo").replace("\\", "/").rsplit("/", 1)[-1][:255] or "photo"
    stored_name = uuid4().hex + extension
    directory = storage_photo_directory(record_id)
    directory.mkdir(parents=True, exist_ok=True)
    path = directory / stored_name
    try:
        path.write_bytes(content)
        photo = TireStoragePhoto(storage_id=record_id, stored_name=stored_name, original_name=original_name,
                                 mime_type=mime_type, size_bytes=len(content))
        db.add(photo)
        db.commit()
        db.refresh(photo)
        return photo
    except Exception:
        db.rollback()
        path.unlink(missing_ok=True)
        raise

@app.get("/api/tire-storage/{record_id}/photos/{photo_id}/file", tags=["tire-storage"])
def get_tire_storage_photo(record_id: int, photo_id: int, db: Session = Depends(get_db), _: User = Depends(require_roles(UserRole.employee, UserRole.admin))):
    photo = tire_storage_photo_or_404(db, record_id, photo_id)
    path = storage_photo_directory(record_id) / photo.stored_name
    if not path.is_file():
        raise HTTPException(404, "Файл фотографии не найден")
    return FileResponse(path, media_type=photo.mime_type, headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"})

@app.delete("/api/tire-storage/{record_id}/photos/{photo_id}", status_code=204, tags=["tire-storage"])
def delete_tire_storage_photo(record_id: int, photo_id: int, db: Session = Depends(get_db), _: User = Depends(require_roles(UserRole.employee, UserRole.admin))):
    photo = tire_storage_photo_or_404(db, record_id, photo_id)
    db.delete(photo)
    db.commit()
    directory = storage_photo_directory(record_id)
    (directory / photo.stored_name).unlink(missing_ok=True)
    try:
        directory.rmdir()
    except OSError:
        pass

@app.post("/api/tire-storage", response_model=TireStorageOut, status_code=201, tags=["tire-storage"])
def add_tire_storage(payload: TireStorageIn, db: Session = Depends(get_db), _: User = Depends(require_roles(UserRole.employee, UserRole.admin))):
    if not db.get(Client, payload.client_id):
        raise HTTPException(404, "РљР»РёРµРЅС‚ РЅРµ РЅР°Р№РґРµРЅ")
    record = TireStorage(**payload.model_dump())
    db.add(record); db.commit(); db.refresh(record); return record

@app.put("/api/tire-storage/{record_id}", response_model=TireStorageOut, tags=["tire-storage"])
def update_tire_storage(record_id: int, payload: TireStorageIn, db: Session = Depends(get_db), _: User = Depends(require_roles(UserRole.employee, UserRole.admin))):
    record = db.get(TireStorage, record_id)
    if not record: raise HTTPException(404, "Р—Р°РїРёСЃСЊ РЅРµ РЅР°Р№РґРµРЅР°")
    if not db.get(Client, payload.client_id):
        raise HTTPException(404, "РљР»РёРµРЅС‚ РЅРµ РЅР°Р№РґРµРЅ")
    for key, value in payload.model_dump().items():
        setattr(record, key, value)
    if record.status == StorageStatus.returned.value and record.issued_at is None:
        record.issued_at = datetime.now(timezone.utc)
    if record.status == StorageStatus.stored.value:
        record.issued_at = None
    db.commit(); db.refresh(record); return record

@app.patch("/api/tire-storage/{record_id}/status", response_model=TireStorageOut, tags=["tire-storage"])
def set_tire_storage_status(record_id: int, payload: StorageStatusIn, db: Session = Depends(get_db), _: User = Depends(require_roles(UserRole.employee, UserRole.admin))):
    record = db.get(TireStorage, record_id)
    if not record: raise HTTPException(404, "Р—Р°РїРёСЃСЊ РЅРµ РЅР°Р№РґРµРЅР°")
    record.status = payload.status.value
    if record.status == StorageStatus.returned.value and record.issued_at is None:
        record.issued_at = datetime.now(timezone.utc)
    if record.status == StorageStatus.stored.value:
        record.issued_at = None
    db.commit(); db.refresh(record); return record

@app.delete("/api/tire-storage/{record_id}", status_code=204, tags=["tire-storage"])
def delete_tire_storage(record_id: int, db: Session = Depends(get_db), _: User = Depends(require_roles(UserRole.employee, UserRole.admin))):
    record = tire_storage_or_404(db, record_id)
    db.delete(record); db.commit()
    shutil.rmtree(storage_photo_directory(record_id), ignore_errors=True)

@app.get("/api/orders", response_model=list[OrderOut], tags=["orders"])
def list_orders(db: Session = Depends(get_db), _: User = Depends(require_roles(UserRole.employee, UserRole.admin)), client_id: int | None = None,
                status: OrderStatus | None = None):
    """Заказы обоих филиалов видны всем сотрудникам; правка — по принадлежности филиала."""
    query = select(Order).options(selectinload(Order.items)).order_by(Order.id.desc())
    if client_id is not None:
        query = query.where(Order.client_id == client_id)
    if status is not None:
        query = query.where(Order.status == status.value)
    return db.scalars(query).all()

@app.get("/api/orders/{order_id}", response_model=OrderOut, tags=["orders"])
def get_order(order_id: int, db: Session = Depends(get_db), _: User = Depends(require_roles(UserRole.employee, UserRole.admin))):
    return order_or_404(db, order_id)

@app.post("/api/orders", response_model=OrderOut, status_code=201, tags=["orders"])
def add_order(payload: OrderCreate, db: Session = Depends(get_db), user: User = Depends(require_roles(UserRole.employee, UserRole.admin))):
    try:
        order = assign_order(db, Order(), payload, creator=user)
        db.add(order)
        db.commit()
    except Exception:
        db.rollback()
        raise
    return order_or_404(db, order.id)

@app.put("/api/orders/{order_id}", response_model=OrderOut, tags=["orders"])
def update_order(order_id: int, payload: OrderCreate, db: Session = Depends(get_db), user: User = Depends(require_roles(UserRole.employee, UserRole.admin))):
    order = order_or_404(db, order_id, lock=True)
    require_order_edit(user, order)
    try:
        assign_order(db, order, payload, creator=user)
        db.commit()
    except Exception:
        db.rollback()
        raise
    return order_or_404(db, order.id)

@app.patch("/api/orders/{order_id}/status", response_model=OrderOut, tags=["orders"])
def set_order_status(order_id: int, payload: OrderStatusIn, db: Session = Depends(get_db), user: User = Depends(require_roles(UserRole.employee, UserRole.admin))):
    order = order_or_404(db, order_id, lock=True)
    require_order_edit(user, order)
    apply_order_status(order, payload.status)
    db.commit()
    return order_or_404(db, order.id)

@app.patch("/api/orders/{order_id}/phone-flag", response_model=OrderOut, tags=["orders"])
def set_order_phone_flag(order_id: int, payload: OrderPhoneFlagIn, db: Session = Depends(get_db), user: User = Depends(require_roles(UserRole.employee, UserRole.admin))):
    """Галочка у телефона клиента в карточке заказа: телефон становится полупрозрачным."""
    order = order_or_404(db, order_id)
    require_order_edit(user, order)
    order.phone_marked = payload.value
    db.commit()
    return order_or_404(db, order.id)

@app.delete("/api/orders/{order_id}", status_code=204, tags=["orders"])
def delete_completed_order(order_id: int, db: Session = Depends(get_db), user: User = Depends(require_roles(UserRole.employee, UserRole.admin))):
    order = order_or_404(db, order_id, lock=True)
    require_order_edit(user, order)
    if order.status != OrderStatus.completed.value:
        raise HTTPException(409, "Удалить можно только завершённый заказ")
    db.delete(order)
    db.commit()

@app.get("/api/mailings", response_model=list[MailingOut], tags=["mailings"])
def list_mailings(db: Session = Depends(get_db), _: User = Depends(require_roles(UserRole.admin))):
    return db.scalars(select(Mailing).order_by(Mailing.id.desc())).all()

@app.post("/api/mailings", response_model=MailingOut, status_code=201, tags=["mailings"])
def add_mailing(payload: MailingIn, db: Session = Depends(get_db), user: User = Depends(require_roles(UserRole.admin))):
    mailing = Mailing(**payload.model_dump(), author_id=user.id); db.add(mailing); db.commit(); db.refresh(mailing); return mailing

@app.put("/api/mailings/{mailing_id}", response_model=MailingOut, tags=["mailings"])
def update_mailing(mailing_id: int, payload: MailingIn, db: Session = Depends(get_db), _: User = Depends(require_roles(UserRole.admin))):
    mailing = db.get(Mailing, mailing_id)
    if not mailing: raise HTTPException(404, "Черновик не найден")
    for key, value in payload.model_dump().items(): setattr(mailing, key, value)
    db.commit(); db.refresh(mailing); return mailing

@app.delete("/api/mailings/{mailing_id}", status_code=204, tags=["mailings"])
def delete_mailing(mailing_id: int, db: Session = Depends(get_db), _: User = Depends(require_roles(UserRole.admin))):
    mailing = db.get(Mailing, mailing_id)
    if not mailing: raise HTTPException(404, "Черновик не найден")
    db.delete(mailing); db.commit()

@app.post("/api/import/products/preview", response_model=ImportPreview, tags=["products"])
async def import_preview(file: UploadFile = File(...), _: User = Depends(require_roles(UserRole.employee, UserRole.admin))):
    if not file.filename or not file.filename.lower().endswith((".xlsx", ".xlsm")):
        raise HTTPException(422, "Поддерживается только Excel .xlsx/.xlsm")
    content = await file.read(20 * 1024 * 1024 + 1)
    if len(content) > 20 * 1024 * 1024:
        raise HTTPException(413, "Размер Excel не должен превышать 20 МБ")
    return preview_excel(content)

@app.post("/api/import/products/confirm", response_model=list[ProductOut], status_code=201, tags=["products"])
def import_confirm(payload: ImportConfirm, db: Session = Depends(get_db), _: User = Depends(require_roles(UserRole.employee, UserRole.admin))):
    products = [create_product(db, row.data) for row in payload.rows]
    db.commit()
    return [product_or_404(db, product.id) for product in products]

@app.get("/api/suppliers/sync-time", tags=["suppliers"])
def sync_time(db: Session = Depends(get_db), _: User = Depends(require_roles(UserRole.employee, UserRole.admin))):
    """Метки последнего обновления остатков — для проверки актуальности данных."""
    suppliers = db.scalars(select(Supplier).order_by(Supplier.id)).all()
    now = datetime.now(timezone.utc)
    return {"server_time": now, "suppliers": [{"id": supplier.id, "name": supplier.name,
             "last_sync_at": supplier.last_sync_at,
             "age_minutes": None if not supplier.last_sync_at else round((now - supplier.last_sync_at).total_seconds() / 60)} for supplier in suppliers]}
