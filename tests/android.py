"""Exercise the installed preview using accessibility labels. Never enter an API key."""
import re
import subprocess
import time
from pathlib import Path
from xml.etree import ElementTree

def adb(*args):
    return subprocess.check_output(['adb', *args], timeout=20)

def wait_for(label, tap=False):
    for _ in range(10):
        try:
            adb('shell', 'uiautomator', 'dump', '/sdcard/domolia.xml')
            tree = ElementTree.fromstring(adb('exec-out', 'cat', '/sdcard/domolia.xml'))
        except (ElementTree.ParseError, subprocess.SubprocessError):
            time.sleep(1)
            continue
        for node in tree.iter('node'):
            names = (node.get('text',''), node.get('content-desc',''), node.get('class',''))
            if any(label in s for s in names):
                if tap:
                    x, y, right, bottom = map(int, re.findall(r'\d+', node.get('bounds')))
                    adb('shell','input','tap',str((x+right)//2),str((y+bottom)//2))
                    time.sleep(.5)
                print('Confirmed',label,flush=True)
                return
        time.sleep(1)
    raise RuntimeError('Android view not found: '+label)

def screenshot(name):
    Path('artifacts/'+name+'.png').write_bytes(adb('exec-out','screencap','-p'))

wait_for('Commencer')
screenshot('android-home')
wait_for('Commencer',True)
wait_for('Alma')
screenshot('android-chat')
wait_for('Connecter OpenUncensored',True)
wait_for('Saisir ma clé API',True)
wait_for('android.widget.EditText')
wait_for('Clé OpenUncensored')
adb('shell','am','force-stop','fr.domolia.story')
adb('shell','am','start','-W','-n','fr.domolia.story/.ReaderActivity')
wait_for('Reprendre',True)
wait_for('Alma')
print('APK installation, story persistence and native credential dialog passed.')
