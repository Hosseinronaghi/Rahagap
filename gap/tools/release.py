#!/usr/bin/env python3
"""Build a signed admin-updater ZIP. Keep the publisher seed outside the source tree."""
from pathlib import Path
import argparse,hashlib,json,re,subprocess,tempfile,zipfile
root=Path(__file__).resolve().parents[2]
version=json.loads((root/'package.json').read_text())['version'].split('-')[0]
server_version=re.search(r"RAHA_VERSION='([^']+)'",(root/'gap/app/release.php').read_text()).group(1)
if version!=server_version:raise SystemExit('Package and server versions differ')
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('output',type=Path)
parser.add_argument('--signing-key',type=Path,required=True,help='Existing raw 32-byte publisher seed (never uploaded to hosting)')
parser.add_argument('--minimum-version',default='0.13.0')
args=parser.parse_args()
if len(args.signing_key.read_bytes())!=32:parser.error('Expected raw 32-byte publisher seed')
files=[]
active_assets=set(json.loads((root/'public_html/gap/asset-map.json').read_text())['files'].values())
for prefix in ('gap/app','gap/upgrades','public_html/gap'):
 for p in (root/prefix).rglob('*'):
  if p.is_file() and not p.is_symlink() and not any(x in p.parts for x in ('updates','validation','tests')):
   if re.search(r'\.[a-f0-9]{12}\.(js|css)$',p.name) and p.name not in active_assets:continue
   files.append(p)
for rel in ('gap/schema.sql','gap/config.example.php','gap/tools/maintenance.php'):files.append(root/rel)
manifest={'application':'raha-gap','version':version,'minimum_version':args.minimum_version,'files':{p.relative_to(root).as_posix():hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(files)}}
raw=json.dumps(manifest,ensure_ascii=False,separators=(',',':')).encode()
with tempfile.TemporaryDirectory(prefix='raha-sign-') as tmp:
 m=Path(tmp)/'release.json';sig=Path(tmp)/'release.sig';m.write_bytes(raw)
 subprocess.run(['node',str(root/'gap/tools/sign-release.mjs'),str(m),str(args.signing_key.resolve()),str(sig)],check=True)
 with zipfile.ZipFile(args.output,'w',zipfile.ZIP_DEFLATED,compresslevel=9) as z:
  for p in sorted(files):z.write(p,p.relative_to(root).as_posix())
  z.writestr('release.json',raw);z.writestr('release.sig',sig.read_bytes())
digest=hashlib.sha256(args.output.read_bytes()).hexdigest()
args.output.with_suffix('.sha256.txt').write_text(digest+'  '+args.output.name+'\n')
print(f'{args.output.name}\nSHA-256: {digest}')
