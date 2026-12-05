"""Track when orders enter the completed status."""

import sqlalchemy as sa
from alembic import op

revision = "20261128_10"
down_revision = "20261127_09"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("orders", sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True))
    op.create_index("ix_orders_completed_at", "orders", ["completed_at"])


def downgrade() -> None:
    op.drop_index("ix_orders_completed_at", table_name="orders")
    op.drop_column("orders", "completed_at")
