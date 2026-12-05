"""Add optional expected receive date to orders."""

import sqlalchemy as sa
from alembic import op

revision = "20261130_13"
down_revision = "20261130_12"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("orders", sa.Column("expected_receive_date", sa.Date(), nullable=True))


def downgrade() -> None:
    op.drop_column("orders", "expected_receive_date")
