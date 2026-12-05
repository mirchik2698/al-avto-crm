from datetime import datetime, timedelta, timezone

from sqlalchemy import delete

from app.database import SessionLocal
from app.models import Order, OrderStatus


def clean_completed_orders(now: datetime | None = None) -> int:
    cutoff = (now or datetime.now(timezone.utc)) - timedelta(days=30)
    with SessionLocal.begin() as db:
        result = db.execute(delete(Order).where(
            Order.status == OrderStatus.completed.value,
            Order.completed_at <= cutoff,
        ))
        return result.rowcount
