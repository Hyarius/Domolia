"""Exercise the installed preview using accessibility labels. Never enter an API key."""
import re
import subprocess
import time
from pathlib import Path
from xml.etree import ElementTree

def adb(*args):
    return subprocess.check_output(['adb', *args], timeout=20)

def tap_node(node):
    x, y, right, bottom = map(int, re.findall(r'\d+', node.get('bounds')))
    adb('shell','input','tap',str((x+right)//2),str((y+bottom)//2))
    time.sleep(.6)

def wait_for(label, tap=False, retry_button=None):
    visible=[]
    for attempt in range(10):
        try:
            adb('shell', 'uiautomator', 'dump', '/sdcard/domolia.xml')
            tree = ElementTree.fromstring(adb('exec-out', 'cat', '/sdcard/domolia.xml'))
        except (ElementTree.ParseError, subprocess.SubprocessError):
            time.sleep(1)
            continue
        visible=[n.get('text','') or n.get('content-desc','') or n.get('class') for n in tree.iter('node')]
        if any('Pixel Launcher' in text and 'responding' in text for text in visible):
            system_wait=next((n for n in tree.iter('node') if n.get('text')=='Wait' and n.get('package')=='android'),None)
            if system_wait is not None:
                print('Waiting for the emulator launcher to finish booting',flush=True)
                tap_node(system_wait)
                continue
        for node in tree.iter('node'):
            names = (node.get('text',''), node.get('content-desc',''), node.get('class',''))
            if any(label in s for s in names):
                if tap:
                    tap_node(node)
                print('Confirmed',label,flush=True)
                return
        # A tap during emulator startup can be consumed by the system. Retry only
        # a non-billing button that is still in the foreground on the same screen.
        if retry_button and attempt in (2, 5):
            previous = next((node for node in tree.iter('node') if node.get('text') == retry_button and
                             node.get('package') == 'fr.domolia.story' and node.get('clickable') == 'true'), None)
            if previous is not None:
                print('Retrying tap on',retry_button,flush=True)
                tap_node(previous)
        time.sleep(1)
    print('Visible Android views',visible[:60],flush=True)
    raise RuntimeError('Android view not found: '+label)

def screenshot(name):
    Path('artifacts/'+name+'.png').write_bytes(adb('exec-out','screencap','-p'))

wait_for('Commencer')
screenshot('android-home')
wait_for('Commencer',True)
wait_for('Alma')
screenshot('android-chat')
wait_for('Connecter OpenUncensored',True)
wait_for('Journal IA',True)
wait_for('Aucun appel à afficher',retry_button='Journal IA')
adb('shell','input','keyevent','4')
wait_for('Saisir ma clé API',True)
wait_for('android.widget.EditText',retry_button='Saisir ma clé API')
wait_for('Clé OpenUncensored')
adb('shell','am','force-stop','fr.domolia.story')
adb('shell','am','start','-W','-n','fr.domolia.story/.ReaderActivity')
wait_for('Reprendre',True)
wait_for('Alma')
print('APK installation, story persistence and native credential dialog passed.')
