from pathlib import Path
def read(name):return Path(name).read_text(encoding="utf-8-sig")
Path("SQL.html").write_text(read("page.txt").replace("__ENGINE__",read("engine.js"))+read("lessons.js")+read("logic.js")+read("ui.js.txt"),encoding="utf8")
