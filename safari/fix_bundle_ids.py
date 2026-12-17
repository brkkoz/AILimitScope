"""Gives the converted Xcode project consistent bundle IDs: the app gets APP_ID and the
Safari extension inside it gets APP_ID + '.Extension', as Xcode requires."""
import pathlib, re, sys

proj_dir, app_id = pathlib.Path(sys.argv[1]), sys.argv[2]
ext_id = app_id + ".Extension"
pbx = next(proj_dir.rglob("project.pbxproj"))
text = pbx.read_text(encoding="utf-8")
found = set(re.findall(r'PRODUCT_BUNDLE_IDENTIFIER = "?([^";]+)"?;', text))
mapping = {old: (ext_id if "extension" in old.lower() else app_id) for old in found}
print("bundle ids:", mapping)
for path in proj_dir.rglob("*"):
    if path.is_file() and path.suffix in {".pbxproj", ".swift", ".plist", ".m", ".h", ".js", ".entitlements"}:
        s = path.read_text(encoding="utf-8", errors="surrogateescape")
        new = s
        for old in sorted(mapping, key=len, reverse=True):
            new = re.sub(r'(?<![\w.-])' + re.escape(old) + r'(?![\w-])', mapping[old], new)
        if new != s:
            path.write_text(new, encoding="utf-8", errors="surrogateescape")
