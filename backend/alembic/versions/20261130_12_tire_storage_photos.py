"""Private photos for tire storage records."""
from alembic import op
import sqlalchemy as sa

revision = "20261130_12"
down_revision = "20261128_11"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "tire_storage_photos",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("storage_id", sa.Integer(), sa.ForeignKey("tire_storage.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("stored_name", sa.String(length=80), nullable=False, unique=True),
        sa.Column("original_name", sa.String(length=255), nullable=False),
        sa.Column("mime_type", sa.String(length=40), nullable=False),
        sa.Column("size_bytes", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )


def downgrade():
    op.drop_table("tire_storage_photos")
