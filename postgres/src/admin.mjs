import {lab} from './lab.mjs';
const [op,name='qtest']=process.argv.slice(2);
const l=await lab(name);
try {
 if(op==='warm') {const b=await l.getBase(); console.log(b.reference,b.disk)}
 if(op==='clear')await l.clear();
 if(op==='clean')console.log(await l.closeRun());
 if(op==='check'){
  const b=await l.getBase();
  const guest=await l.open('probe',b);
  console.log(guest,await l.shell(guest,'whoami;pwd;id;which psql pg_ctl;postgres -V;ls -ld /var/lib/postgresql; df -h /tmp;command -v sha256sum'));
  console.log(await l.closeRun());
 }
}finally{await l.close()}
