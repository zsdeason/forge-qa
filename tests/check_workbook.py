"""Recompute the cached workbook summary directly from the fictional register."""

from math import isclose
from pathlib import Path
from xml.etree import ElementTree
from zipfile import ZipFile


def read_cells(archive, number):
    sheet = ElementTree.fromstring(archive.read(f"xl/worksheets/sheet{number}.xml"))
    return {c.attrib["r"]: c.findtext("{*}v") or c.findtext(".//{*}t")
            for c in sheet.findall(".//{*}c")}


def check_row(summary, row, values):
    scores = [float(x) for x in values if x not in ("Absent", "Missing")]
    missing = values.count("Missing")
    present = len(scores) + missing
    expected = [len(values), present, present / len(values), len(scores), missing,
                sum(scores) / len(scores) if scores else "n.a."]
    for column, target in zip("CDEFGH", expected):
        address = f"{column}{row}"
        actual = summary[address]
        if actual == str(target):
            continue
        if target == "n.a." or actual == "n.a." or not isclose(float(actual), target):
            raise ValueError(f"{address}: expected {target}, found {actual}")


def main():
    path = Path(__file__).resolve().parents[1] / "Lesson-review.xlsx"
    with ZipFile(path) as archive:
        summary = read_cells(archive, 1)
        register = read_cells(archive, 2)
    rows = [[register[f"{column}{row}"] for column in "CDEF"] for row in range(6, 12)]
    check_row(summary, 6, [x for row in rows for x in row])
    for index, learner in enumerate(rows, 10):
        check_row(summary, index, learner)
    for index, lesson in enumerate(zip(*rows), 18):
        check_row(summary, index, lesson)
    print("Verified 66 summary cells across the class, six learners and four lessons.")


if __name__ == "__main__":
    main()
