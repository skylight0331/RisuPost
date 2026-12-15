"""Build the web distribution from a checked zip and the native launcher."""
import argparse
import json
import os
from pathlib import Path
import shutil
import stat
import subprocess
import tarfile
import tempfile
from zipfile import ZipFile, ZIP_DEFLATED, ZIP_STORED

from verify_web import check_web, require

ROOT = Path(__file__).resolve().parents[2]


def package(executable: Path, out: Path, screen: Path):
    version = json.loads((ROOT / 'src-tauri/tauri.conf.json').read_text(encoding='utf-8'))['version']
    with ZipFile(screen) as ui:
        files = check_web(ui, version, '')
        require('manifest.json' in files and 'logo_192.png' in files, 'missing web app metadata')
    binary = executable.resolve(strict=True)
    require(subprocess.check_output([binary, '--version'], text=True).strip() == 'RisuPost Web ' + version,
            'incorrect launcher version')
    windows = os.name == 'nt'
    platform = 'windows' if windows else 'linux'
    name = 'RisuPost_' + version + '_web_' + platform + '_x64'
    program = 'RisuPost-Web.exe' if windows else 'risupost-web'
    out.mkdir(parents=True, exist_ok=True)
    archive = out / (name + ('.zip' if windows else '.tar.gz'))
    with tempfile.TemporaryDirectory() as td:
        folder = Path(td)
        launcher = folder / program
        shutil.copy2(binary, launcher)
        if not windows:
            launcher.chmod(0o755)
        shutil.copy2(screen, folder / 'dist.zip')
        shutil.copy2(ROOT / 'docs/ko/web.md', folder / 'START-HERE.ko.md')
        shutil.copy2(ROOT / 'docs/en/web.md', folder / 'START-HERE.en.md')
        shutil.copy2(ROOT / 'LICENSE', folder / 'LICENSE')
        if windows:
            with ZipFile(archive, 'w') as z:
                for path in sorted(folder.iterdir()):
                    z.write(path, name + '/' + path.name, ZIP_STORED if path.name == 'dist.zip' else ZIP_DEFLATED)
            with ZipFile(archive) as z:
                require(z.testzip() is None, 'corrupt web package')
        else:
            with tarfile.open(archive, 'w:gz', compresslevel=4) as z:
                for path in sorted(folder.iterdir()):
                    z.add(path, name + '/' + path.name, recursive=False)
            with tarfile.open(archive, 'r:gz') as z:
                require(z.getmember(name + '/' + program).mode & stat.S_IXUSR, 'entry point not executable')
    print(f'Packaged {archive.name} with {len(files)} verified web files')
    return archive


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--exe', required=True, type=Path)
    parser.add_argument('--out', required=True, type=Path)
    parser.add_argument('--screen', type=Path, default=ROOT / 'src-tauri/bundle-root/app/dist.zip')
    args = parser.parse_args()
    package(args.exe, args.out, args.screen)
