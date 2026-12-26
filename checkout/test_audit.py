"""Mutation tests operate solely on a throwaway copy, outside the inventory."""
import json
from pathlib import Path
from shutil import copytree
from tempfile import TemporaryDirectory
import unittest
from audit import DATA,check_case,read

def replace_status(d):
    d['retry']['status']=201

class Mutation(unittest.TestCase):
    def name(self,mode,reason):
        return next(p for p in DATA.glob('qprod*') if read(p/'plan.json')['mode']==mode
                    and read(p/'final.json')['state']['reason']==reason)
    def check(self,name,target,change):
        with TemporaryDirectory() as tmp:
            root=Path(tmp)/name.name
            copytree(name,root)
            check_case(root,DATA/'deck.json')
            f=root/target
            f.write_text(change(f.read_text()))
            with self.assertRaises(AssertionError):
                check_case(root,DATA/'deck.json')
    def test_changes(self):
        success=self.name('drill','sold')
        def edit(fn):
            def apply(s):
                d=json.loads(s)
                fn(d)
                return json.dumps(d)
            return apply
        for file,change in [
            ('external.json',edit(replace_status)),
            ('external.json',edit(lambda x:x['rival'].update(status=201))),
            ('external.json',edit(lambda x:x.update(end=x['start']))),
            ('events.jsonl',lambda s:s.replace('"epoch":2','"epoch":1',1)),
            ('final.json',edit(lambda x:x['state'].update(first='unknown'))),
            ('plan.json',edit(lambda x:x.update(commitment='tampered'))),
            ('final.json',edit(lambda x:x['state']['orders'].clear())),
            ('final.json',edit(lambda x:x['state'].update(writer='another-vm'))),
            ('closed.json',edit(lambda x:x.update(machine=1))),
            ('choice.json',edit(lambda x:x.update(pick=None))),
            ('vm1.before',edit(lambda x:x['m'].update(point='wrong'))),
            ('vm2.before',edit(lambda x:x['before']['sockets'].reverse())),
            ('vm3.txt',lambda s:s.replace('sold-out','sold')),
            ('replacement.txt',lambda s:s.replace('"sold"','"lost"')),
            ('events.jsonl',lambda s:s.replace('SIGKILL','SIGTERM',1)),
            ('events.jsonl',lambda s:s.replace('"claimed":2','"claimed":1')),
            ('deadlock.json',lambda s:s.replace('40P01','00000')),
            ('probe.json',lambda s:s.replace('conflict','retry')),
        ]:
            with self.subTest(file=file):
                self.check(success,file,change)
        drift=self.name('drift','drift')
        self.check(drift,'final.json',edit(lambda x:x['state'].update(version=1)))
        self.check(drift,'events.jsonl',lambda s:s.replace('price-returned','skipped'))
        self.check(drift,'events.jsonl',lambda s:s.replace('price-changed','price-returned'))
        self.check(drift,'events.jsonl',lambda s:s.replace('"seen":"41"','"seen":"43"'))
