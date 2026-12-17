"""Temporary Playwright response for a public favicon when running fully offline."""

from pathlib import Path

file = Path("apps/web/vite.config.ts")
config = file.read_text()
marker = "resetPointer: async ({ page }) => {"
if config.count(marker) != 1:
    raise RuntimeError("Review Playwright setup for this tag")
file.write_text(
    config.replace(
        marker,
        marker
        + """
          if (!roamOfflinePages.has(page)) {
            await page.route("https://www.google.com/s2/favicons?domain=example.com&sz=32",
              route => route.fulfill({status: 200, contentType: "image/svg+xml",
                body: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"/>'}));
            roamOfflinePages.add(page);
          }
""",
    )
    + "\nconst roamOfflinePages = new WeakSet<object>();\n"
)
