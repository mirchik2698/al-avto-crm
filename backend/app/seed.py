from sqlalchemy import select
from app.config import settings
from app.database import SessionLocal
from app.models import Product, User, UserRole
from app.security import hash_password

def main():
    db = SessionLocal()
    try:
        if not db.scalar(select(User).where(User.login == settings.initial_admin_login)):
            db.add(User(name="Администратор", login=settings.initial_admin_login, password_hash=hash_password(settings.initial_admin_password), role=UserRole.admin))
        if not db.scalar(select(Product.id).limit(1)):
            from app.main import create_product
            from app.schemas import ProductIn
            demo = [
                {"type":"tire","brand":"Yokohama","model":"BluEarth-A AE50","price":7850,"stock":8,"tire":{"width":205,"profile":55,"diameter":16,"season":"Лето","load_index":"91V"}},
                {"type":"tire","brand":"Yokohama","model":"iceGUARD iG65","price":6300,"stock":12,"tire":{"width":195,"profile":65,"diameter":15,"season":"Зима","load_index":"91T","studded":True}},
                {"type":"wheel","brand":"K&K","model":"КС-101","price":8400,"stock":8,"wheel":{"diameter":16,"bolt_pattern":"5×114.3","width":6.5,"center_bore":67.1,"et":45,"color":"Graphite"}},
            ]
            for row in demo: create_product(db, ProductIn.model_validate(row))
        db.commit()
        print("Seed data created or already present.")
    finally:
        db.close()

if __name__ == "__main__": main()

