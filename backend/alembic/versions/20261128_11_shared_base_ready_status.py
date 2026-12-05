"""Общая база клиентов, статус «Готов к выдаче», галочка телефона, перенос заказов в «Дискотека».

Revision ID: 20261128_11
Revises: 20261128_10
Create Date: 2026-11-28

1. Клиентская база сводится к одной: филиалов два, база клиентов общая (фильтрация
   по филиалу снята в API; сам признак филиала у клиента остаётся как «откуда заведён»).
2. Все текущие заказы переносятся в филиал «Дискотека».
3. Новый статус заказа ready_for_pickup («Готов к выдаче») — снимается старый
   CHECK-констрейнт и ставится новый с тремя статусами.
4. Флаг orders.phone_marked — галочка у телефона клиента в карточке заказа.

Филиальная инфраструктура создана миграцией 20261126_08 (код филиала «АлАвто» —
alavto); здесь она только досоздаётся «если отсутствует», чтобы миграция выполнялась
и на свежей базе. Сравнение имён — точное, без lower()/ILIKE: в PostgreSQL с локалью C
они не работают для кириллицы.
"""
from alembic import op
import sqlalchemy as sa

revision = "20261128_11"
down_revision = "20261128_10"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # ── 1. Инфраструктура филиалов (только если её ещё нет) ──────────────────
    op.execute("""
        DO $$
        BEGIN
            IF NOT EXISTS (SELECT 1 FROM information_schema.tables
                           WHERE table_schema = 'public' AND table_name = 'branches') THEN
                CREATE TABLE branches (
                    id   serial PRIMARY KEY,
                    name varchar(120) NOT NULL UNIQUE,
                    code varchar(40)  NOT NULL UNIQUE
                );
            END IF;
            IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                           WHERE table_name = 'users' AND column_name = 'branch_id') THEN
                ALTER TABLE users ADD COLUMN branch_id integer REFERENCES branches (id);
            END IF;
            IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                           WHERE table_name = 'clients' AND column_name = 'branch_id') THEN
                ALTER TABLE clients ADD COLUMN branch_id integer;
                ALTER TABLE clients ADD CONSTRAINT fk_clients_branch_id FOREIGN KEY (branch_id) REFERENCES branches (id);
            END IF;
            IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                           WHERE table_name = 'orders' AND column_name = 'branch_id') THEN
                ALTER TABLE orders ADD COLUMN branch_id integer;
                ALTER TABLE orders ADD CONSTRAINT fk_orders_branch_id FOREIGN KEY (branch_id) REFERENCES branches (id);
            END IF;
        END $$;
    """)

    # ── 2. Оба филиала на месте («АлАвто» и «Дискотека») ─────────────────────
    op.execute("""
        DO $$
        BEGIN
            IF NOT EXISTS (SELECT 1 FROM branches WHERE code = 'diskoteka' OR name = 'Дискотека') THEN
                INSERT INTO branches (name, code) VALUES ('Дискотека', 'diskoteka');
            END IF;
            IF NOT EXISTS (SELECT 1 FROM branches WHERE code IN ('alavto', 'al-avto') OR name = 'АлАвто') THEN
                INSERT INTO branches (name, code) VALUES ('АлАвто', 'alavto');
            END IF;
        END $$;
    """)
    op.execute("CREATE INDEX IF NOT EXISTS ix_branches_code ON branches (code)")
    op.execute("CREATE INDEX IF NOT EXISTS ix_users_branch_id ON users (branch_id)")
    op.execute("CREATE INDEX IF NOT EXISTS ix_clients_branch_id ON clients (branch_id)")
    op.execute("CREATE INDEX IF NOT EXISTS ix_orders_branch_id ON orders (branch_id)")

    # ── 3. Клиенты без филиала → «АлАвто» ────────────────────────────────────
    op.execute("""
        UPDATE clients SET branch_id = (
            SELECT id FROM branches
            WHERE code IN ('alavto', 'al-avto') OR name = 'АлАвто'
            ORDER BY id LIMIT 1)
        WHERE branch_id IS NULL
    """)
    op.execute("ALTER TABLE clients ALTER COLUMN branch_id SET NOT NULL")
    op.execute("ALTER TABLE orders ALTER COLUMN branch_id SET NOT NULL")

    # Все текущие заказы → филиал «Дискотека» (требование 2026-11-28;
    # новые заказы распределяются по логину создателя — см. main.py CREATOR_BRANCH).
    op.execute("""
        UPDATE orders SET branch_id = (
            SELECT id FROM branches
            WHERE code = 'diskoteka' OR name = 'Дискотека'
            ORDER BY id LIMIT 1)
    """)

    # ── 4. Статус «Готов к выдаче» ────────────────────────────────────────────
    op.execute("ALTER TABLE orders DROP CONSTRAINT IF EXISTS ck_orders_status")
    op.create_check_constraint(
        "ck_orders_status", "orders",
        "status IN ('in_transit', 'ready_for_pickup', 'completed')")

    # ── 5. Галочка у телефона клиента в карточке заказа ──────────────────────
    op.add_column("orders", sa.Column("phone_marked", sa.Boolean(),
                                      nullable=False, server_default=sa.false()))


def downgrade() -> None:
    raise NotImplementedError(
        "Downgrade не поддерживается: перенос заказов в «Дискотека» и снятие общей базы клиентов необратимы")
