"""Swap out the timed window for a real in-flight CPU query. No release command."""
from pathlib import Path
import sys
src=Path(__file__).resolve().parent/'src'
def workload():
    text=(src/'xq.sh').read_text()
    query=(src/'workload.sql').read_text().strip()
    return (text.replace('INSERT INTO ranking SELECT i,i*3 FROM generate_series(1,20000) i;\nSELECT pg_sleep(28);',query)
                .replace("and wait_event='PgSleep'", "and state='active' and query like 'INSERT INTO ranking%'")
                .replace('where score<>k*3','where score<=0').replace('1..420','1..800')
                .replace('A fixed duration simulates a long stock reconciliation.', 'Compute 320,000 search scores.'))
if __name__=='__main__':
    assert 'pg_sleep' not in workload() and '320,000' in workload()
    Path(sys.argv[1]).write_text(workload())
