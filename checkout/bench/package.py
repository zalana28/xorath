"""Deterministic, compact archive of verified raw receipts. No VM images."""
import gzip,io,tarfile,sys
from pathlib import Path
from audit import check,root

def pack(directory):
    check(directory)
    dst=root.parent/'evidence/benchmark.tar.gz'
    with dst.open('wb') as out, gzip.GzipFile(filename='',mode='wb',fileobj=out,mtime=0) as gz:
        with tarfile.open(fileobj=gz,mode='w') as tf:
            for p in sorted(directory.glob('*/*')):
                assert p.suffix in ('.json','.txt') and p.is_file() and not p.is_symlink()
                data=p.read_bytes()
                info=tarfile.TarInfo(p.relative_to(directory).as_posix())
                info.size=len(data)
                tf.addfile(info,io.BytesIO(data))
if __name__=='__main__':
    pack(Path(sys.argv[1]))
