"""Suggest indicator overlap using bounded local text extraction."""
import re
import zlib
from io import BytesIO
from pathlib import Path
from xml.etree import ElementTree
from zipfile import BadZipFile, ZipFile


def document_text(name, body):
    extension = Path(name).suffix.lower()
    if extension in {".txt", ".csv"}:
        encoding = "utf-16" if body.startswith((b"\xff\xfe", b"\xfe\xff")) else "utf-8-sig"
        return body[:120_000].decode(encoding, errors="replace")
    if extension == ".docx":
        try:
            with ZipFile(BytesIO(body)) as archive, archive.open("word/document.xml") as document:
                xml = document.read(500_001)
            if len(xml) <= 500_000 and b"\0" not in xml and not re.search(rb"<!DOCTYPE|<!ENTITY", xml, re.I):
                return " ".join(ElementTree.fromstring(xml).itertext())
        except (BadZipFile, KeyError, OSError, RuntimeError, NotImplementedError, ValueError, zlib.error, ElementTree.ParseError):
            pass
    return ""


def terms(value):
    normalized = value.translate(str.maketrans("يكى\u200c", "یکی "))
    return set(re.findall(r"[^\W\d_]{3,}", normalized.casefold())) - {
        "های", "برای", "شده", "این", "مورد", "است", "صورت", "the", "and",
    }


def assess(title, detail, name, explanation, text):
    signature = terms(title + " " + detail)
    file_matches = sorted(signature & terms(text))[:10]
    declared_matches = sorted(signature & terms(Path(name).stem + " " + explanation))[:10]
    return {"text_available": bool(text.strip()), "file_matches": file_matches, "declared_matches": declared_matches}
