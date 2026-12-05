"""Build the wheel photo assets from the workbook used for the recorded import."""
import hashlib
import json
import posixpath
import re
import sys
from collections import defaultdict
from pathlib import Path
from urllib.request import urlopen
from xml.etree import ElementTree as ET
from zipfile import ZipFile

base = Path(sys.argv[1])
by_row = {}
if len(sys.argv) == 3:
    # Local preview uses worksheet row numbers as IDs and never contacts the application.
    from openpyxl import load_workbook

    source = Path(sys.argv[2])
    with source.open("rb") as stream:
        book = load_workbook(stream, read_only=True, data_only=True)
        for number, values in enumerate(book.active.values, 1):
            if number < 5 or not all(values[i] is not None for i in (2, 6, 7, 12)):
                continue
            model = str(values[2]).strip()
            by_row[number] = {
                "id": number, "type": "wheel", "brand": "Литье", "model": model,
                "price": float(values[12]) * 1.25, "stock": values[10],
                "wheel": {"diameter": values[6], "bolt_pattern": str(values[7]).replace("/", "×", 1),
                          "color": values[4], "width": values[5], "center_bore": values[9], "et": values[8]},
            }
        book.close()
    (base / "wheel-preview.json").write_text(json.dumps(list(by_row.values()), ensure_ascii=False), encoding="utf-8")
else:
    from app.importing import preview_excel

    source = base.parent / "alauto-import.xlsx"
    attempt = json.loads((base / "audit/import-attempt.json").read_text())
    receipt = json.loads((base / "audit/import-receipt.json").read_text())
    content = source.read_bytes()
    if hashlib.sha256(content).hexdigest() != attempt["source_sha256"]:
        raise ValueError("Workbook does not match the recorded import")

    preview = preview_excel(content)
    ids = receipt["ids"]
    if preview.errors or len(preview.valid_rows) != len(ids) or len(set(ids)) != len(ids):
        raise ValueError("Import receipt and workbook disagree")
    with urlopen("http://api:8000/api/catalog/wheels", timeout=20) as response:
        products = {item["id"]: item for item in json.load(response)}

    for row, product_id in zip(preview.valid_rows, ids, strict=True):
        product = products.get(product_id)
        if product is None:
            continue
        if product["model"] != row.data.model or product["type"] != row.data.type:
            raise ValueError(f"Product {product_id} differs from source row {row.row}")
        by_row[row.row] = product

draw_dir = "xl/drawings"
relationship = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}embed"
destination = base / "assets/wheel-photos"
destination.mkdir(parents=True, exist_ok=True)
photos_by_row = defaultdict(set)
manifest = {}
with ZipFile(source) as book:
    rels = ET.fromstring(book.read(f"{draw_dir}/_rels/drawing1.xml.rels"))
    targets = {node.attrib["Id"]: node.attrib["Target"] for node in rels if "TargetMode" not in node.attrib}
    drawing = ET.fromstring(book.read(f"{draw_dir}/drawing1.xml"))
    for anchor in drawing:
        start = anchor.find("{*}from")
        pic = anchor.find("{*}pic")
        if start is None or pic is None or start.findtext("{*}col") != "11":
            continue
        row_number = int(start.findtext("{*}row")) + 1
        if row_number not in by_row:
            continue
        blip = pic.find(".//{*}blip")
        target = targets.get(blip.get(relationship), "") if blip is not None else ""
        member = target.lstrip("/") if target.startswith("/") else posixpath.normpath(f"{draw_dir}/{target}")
        if re.fullmatch(r"xl/media/[^/]+\.(?:jpeg|jpg|png)", member, flags=re.I):
            photos_by_row[row_number].add(member)

    for row_number, members in photos_by_row.items():
        if len(members) != 1:
            continue
        member = next(iter(members))
        photo = book.read(member)
        if photo.startswith(b"\xff\xd8\xff"):
            extension = ".jpg"
        elif photo.startswith(b"\x89PNG\r\n\x1a\n"):
            extension = ".png"
        else:
            continue
        filename = hashlib.sha256(photo).hexdigest()[:24] + extension
        (destination / filename).write_bytes(photo)
        product = by_row[row_number]
        manifest[product["id"]] = {"model": product["model"], "url": f"/assets/wheel-photos/{filename}"}

if not manifest:
    raise ValueError("No photos matched to the imported products")
stage = destination / "index.tmp"
stage.write_text(json.dumps(manifest, ensure_ascii=False), encoding="utf-8")
stage.replace(destination / "index.json")
print(json.dumps({
    "products_with_photos": len(manifest),
    "products_without_photos": len(by_row) - len(manifest),
    "ambiguous_rows": sum(len(members) > 1 for members in photos_by_row.values()),
}))
