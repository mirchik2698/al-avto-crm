"""Tire storage section: records + document print fields."""
from alembic import op
import sqlalchemy as sa

revision = "20261127_09"
down_revision = "20261126_08"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "tire_storage",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("client_id", sa.Integer(), sa.ForeignKey("clients.id"), nullable=False, index=True),
        sa.Column("car", sa.String(length=160), nullable=False),
        sa.Column("tire_set", sa.String(length=300), nullable=False),
        sa.Column("quantity", sa.Integer(), nullable=False, server_default="4"),
        sa.Column("fee", sa.Numeric(12, 2), nullable=False, server_default="0"),
        sa.Column("status", sa.String(length=20), nullable=False, server_default="stored", index=True),
        sa.Column("accepted_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("issued_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column("contract_no", sa.String(length=40), nullable=True),
        sa.Column("act_no", sa.String(length=40), nullable=True),
        sa.Column("contract_date", sa.Date(), nullable=True),
        sa.Column("act_date", sa.Date(), nullable=True),
        sa.Column("period_from", sa.Date(), nullable=True),
        sa.Column("period_to", sa.Date(), nullable=True),
        sa.Column("tire_brand", sa.String(length=120), nullable=True),
        sa.Column("prod_year", sa.Integer(), nullable=True),
        sa.Column("season", sa.String(length=64), nullable=True),
        sa.Column("condition", sa.String(length=20), nullable=True),
        sa.Column("tread_mm", sa.Numeric(4, 1), nullable=True),
        sa.Column("caps", sa.String(length=120), nullable=True),
        sa.Column("sensors", sa.String(length=120), nullable=True),
        sa.Column("disk_damage", sa.String(length=200), nullable=True),
        sa.Column("tire_damage", sa.String(length=200), nullable=True),
    )


def downgrade():
    raise NotImplementedError("Downgrade would delete tire storage records")