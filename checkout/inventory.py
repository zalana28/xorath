"""Verify the exact packaged files. The inventory is an operator record."""
from pathlib import Path
import hashlib,sys,json
if not __debug__:
    raise RuntimeError("Assertions required")
root=Path(__file__).resolve().parent
manifest=root/'SHA256SUMS'
def inventory():
    for p in sorted(root.rglob('*')):
        if p==manifest or not p.is_file() or p.name=='.DS_Store' or '__pycache__' in p.parts:
            continue
        assert not p.is_symlink()
        yield hashlib.sha256(p.read_bytes()).hexdigest()+'  '+p.relative_to(root).as_posix()+'\n'
if __name__=='__main__':
    labs=json.loads((root/'evidence/labs.json').read_text())
    assert labs['prior_inventory_unchanged'] is True
    assert sorted(h['host'] for h in labs['labs'])==['b1','b2','b3','b4','b5','int','smoke']
    for h in labs['labs']:
        assert h['empty_before_deletion'] and h['status']=='deleted' and h['vcpu']==8
        assert h['running_seconds']>0 and h['cost_micro']>0 and h['currency']=='usd'
    assert sum(h['cost_micro'] for h in labs['labs'])==labs['usd_micro']
    items=list(inventory())
    if sys.argv[1:]==['--write']:
        manifest.write_text(''.join(items))
    else:
        assert ''.join(items)==manifest.read_text(),'checkout file changed, missing or extra'
        print('PASS',len(items),'checkout files match the recorded SHA-256 inventory')
