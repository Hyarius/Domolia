from pathlib import Path
import xml.etree.ElementTree as ET

ns = "http://schemas.android.com/apk/res/android"
ET.register_namespace("android", ns)
path = Path("android/app/src/main/AndroidManifest.xml")
tree = ET.parse(path)
root = tree.getroot()
attr = lambda name: "{" + ns + "}" + name
if not any(p.get(attr("name")) == "android.permission.INTERNET" for p in root.findall("uses-permission")):
    root.insert(0, ET.Element("uses-permission", {attr("name"): "android.permission.INTERNET"}))
app = root.find("application")
app.set(attr("label"), "Domolia V3")
app.set(attr("allowBackup"), "false")
app.set(attr("usesCleartextTraffic"), "false")
tree.write(path, encoding="utf-8", xml_declaration=True)
