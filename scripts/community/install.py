"""Install local handoffs without changing storage origins or editor data."""
from pathlib import Path
import sys

root = Path(sys.argv[1])
here = Path(__file__).parent
adapter = (here/'transfer.js').read_text()
marker = '// EGI local transfer v1'


def patch(name, transform):
    """Refuse an already installed editor when rerunning the setup."""
    path = root/name
    original = path.read_text()
    if marker not in original:
        path.write_text(marker+'\n'+transform(original))


def moderation(source):
    """Avoid normal queue startup on a recovery-only visit."""
    imports = [line for line in source.splitlines() if line.startswith('import ')]
    body = '\n'.join(line for line in source.splitlines() if not line.startswith('import '))
    return '\n'.join(imports)+'\n'+adapter+"\nif(location.search!=='?recupero=1'){\n"+body+'\n}\n'


def platform(source):
    """Replace the simulation handler only for actual service forms."""
    start = source.index(" document.addEventListener('submit',event=>",source.index('const egiEntry='))
    end = source.index(' const platformEditor=render;',start)
    source = source[:start]+source[end:]
    source = source.replace("submit.disabled=true;\n   submit.textContent='Invio non collegato';",
                            "submit.textContent='Anteprima invio';")
    source = source.replace('Bozza locale in questo browser. L’invio alla coda di Community non è ancora collegato.',
                            'Verifica la scheda prima di inviarla in moderazione.')
    return source+'\n'+adapter+'\n'+(here/'single.js').read_text()


def worksheet(source):
    """Use the existing ready and conflict checks before preview."""
    source = source.replace('<div class="top-actions">','''<div class="top-actions">${button('Invia in moderazione','community-preview','primary')}''',1)
    source = source.replace("async function action(action){","async function action(action){if(action==='community-preview')return submitReadyRows();",1)
    return source+'\n'+adapter+'\n'+(here/'group.js').read_text()


patch('moderation-catalogue/app.js', moderation)
patch('community-platform/dist/platform.js',platform)
patch('community-ai-connected/dist/app.mjs',worksheet)
patch('community-ai-connected/dist/entry.mjs',lambda s:adapter+"\nif(location.search!=='?recupero=1'){\n"+s+'\n}\n')
