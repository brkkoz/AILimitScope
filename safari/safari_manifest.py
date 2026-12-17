"""Adapts the Chrome manifest for Safari: the panel opens as a toolbar popup
(Safari has no side panel) and Chrome-only permissions are dropped."""
import json, sys

CHROME_ONLY = {"sidePanel", "nativeMessaging", "downloads", "downloads.open"}

def adapt(m):
    m = dict(m)
    m["action"] = {**m.get("action", {}), "default_popup": "panel.html"}
    m.pop("side_panel", None)
    m.pop("minimum_chrome_version", None)
    m["permissions"] = [p for p in m.get("permissions", []) if p not in CHROME_ONLY]
    return m

if __name__ == "__main__":
    path = sys.argv[1]
    with open(path, encoding="utf-8") as f:
        manifest = json.load(f)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(adapt(manifest), f, indent=2, ensure_ascii=False)
