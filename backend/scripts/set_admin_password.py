"""Set the admin password from stdin and verify the account via the running API."""
import json
import sys
from getpass import getpass
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from sqlalchemy import select

from app.database import SessionLocal
from app.models import User, UserRole
from app.security import hash_password

login = "admin"
password = getpass("New password: ") if sys.stdin.isatty() else sys.stdin.readline().rstrip("\r\n")
if not 1 <= len(password.encode("utf-8")) <= 72:
    raise SystemExit("Invalid password length")

with SessionLocal.begin() as db:
    user = db.execute(select(User).where(User.login == login).with_for_update()).scalar_one_or_none()
    if user is None:
        db.add(User(name="Администратор", login=login, password_hash=hash_password(password), role=UserRole.admin))
        result = "created"
    else:
        if user.role != UserRole.admin:
            raise SystemExit("An employee already uses this login")
        user.password_hash = hash_password(password)
        result = "updated"

url = "http://api:8000/api/auth/login"
body = urlencode({"username": login, "password": password}).encode()
with urlopen(Request(url, data=body, headers={"Content-Type": "application/x-www-form-urlencoded"}), timeout=10) as response:
    account = json.load(response)["user"]
    if account["login"] != login or account["role"] != "admin":
        raise SystemExit("Unexpected account in login response")
print(f"Admin {result}; login verified")
