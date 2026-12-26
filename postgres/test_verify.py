"""Exercise the verifier directly, even when an edited file bypasses the file list."""
import unittest,json,shutil,tempfile
from pathlib import Path
from verify import ROOT,audit,pair,read

class Changes(unittest.TestCase):
    def setUp(self):
        temp=tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.tmp=Path(temp.name)
    def incident(self,k='qa1'):
        target=self.tmp/k
        shutil.copytree(ROOT/'evidence'/k,target)
        return target
    def edit(self,p,f,change):
        q=p/(f+'.json')
        obj=read(q)
        change(obj)
        q.write_text(json.dumps(obj))
    def test_socket_replaced(self):
        p=self.incident()
        self.edit(p,'vm0-before',lambda r:r['before'].update(sockets='checkout 1000 socket:[123] ;'))
        with self.assertRaises(AssertionError):audit(p)
    def test_missing_blocker(self):
        p=self.incident()
        self.edit(p,'source',lambda r:r['source']['graph']['sessions'][0]['blockers'].pop())
        with self.assertRaises(AssertionError):audit(p)
    def test_changed_price(self):
        p=self.incident()
        self.edit(p,'decision',lambda r:r['receipt'][0].update(cents=7632))
        with self.assertRaises(AssertionError):audit(p)
    def test_swapped_sibling(self):
        p=self.incident()
        self.edit(p,'point',lambda r:r.update(of=read(p/'vm0.json')['m']['vm']))
        with self.assertRaises(AssertionError):audit(p)
    def test_raw_client_missing(self):
        p=self.incident()
        f=p/'vm6.txt'
        f.write_text(f.read_text().replace('order-41','order-42'))
        with self.assertRaises(AssertionError):audit(p)
    def test_drift(self):
        p=self.incident('qa5')
        self.edit(p,'guard',lambda r:r.update(applied=True))
        with self.assertRaises(AssertionError):audit(p)
    def test_early_commit(self):
        p=self.incident()
        self.edit(p,'vm3',lambda r:r.update(eligible=True))
        with self.assertRaises(AssertionError):audit(p)
    def test_disk_left(self):
        p=self.incident()
        self.edit(p,'closed',lambda r:r.update(disk=1))
        with self.assertRaises(AssertionError):audit(p)
    def test_binary_relabelled(self):
        p=self.incident()
        self.edit(p,'binary',lambda r:r.update(matched=True))
        with self.assertRaises(AssertionError):audit(p)
    def test_wrong_total(self):
        p=self.incident('qb1')
        self.edit(p,'trials',lambda r:r[1].update(totalMs=1))
        with self.assertRaises(AssertionError):pair(p)
if __name__=='__main__':unittest.main()
