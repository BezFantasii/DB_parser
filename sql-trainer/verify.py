from playwright.sync_api import sync_playwright
from pathlib import Path
with sync_playwright() as pw:
 b=pw.chromium.launch()
 p=b.new_page()
 p.on("pageerror",lambda e: print(e))
 p.on("console",lambda m:print(m.text[:200]))
 p.goto(Path("SQL.html").resolve().as_uri())
 for i in range(14):
  print(i)
  p.evaluate(f"go({i});ed.value=task[3];execute(true)")
  p.wait_for_selector(".msg",timeout=8500)
  assert p.locator(".ok").count(),p.inner_text("#result")
 p.fill("textarea","SELECT xyz")
 p.keyboard.press("Control+Enter")
 p.wait_for_selector(".msg")
 print(p.inner_text("#result"))
 p.reload()
 assert p.input_value("textarea")=="SELECT xyz"
 print(p.inner_text("#score"))
 p.evaluate("go(0)")
 p.fill("textarea","SELECT city FROM customers")
 p.click("#check")
 p.wait_for_selector("#result table")
 assert p.locator("#result table").count()==2
 p.click("#run")
 p.wait_for_selector("#result table")
 assert p.locator("#result table").count()==1
