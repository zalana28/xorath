set -euo pipefail
umask 077
tar --exclude=node_modules --exclude=runs --exclude=.git -czf "$W/recorder.tgz" -C ../immortal/recorder .
tar -czf "$W/source.tgz" -C .. immortal/infra.mjs immortal/policy.mjs last-writer/learn.mjs immortal/model.mjs immortal/model.json immortal/package.json immortal/package-lock.json $(cd .. && printf '%s ' paradox/*.mjs paradox/vmfork/*.py paradox/vmfork/*.mjs)
for role in a b c;do
 "$W/on" "$role" './etcdctl endpoint health'
 "$W/put" "$role" "$W/source.tgz" source.tgz
 "$W/on" "$role" 'tar xzf source.tgz --strip-components=1 paradox'
done
prepare(){
 local n=$1
 "$W/on" "$n" "mkdir -m700 /tmp/xorath;$(cat lab/launch.sh)"
 "$W/put" "$n" "$W/recorder.tgz" recorder.tgz
 "$W/on" "$n" 'cd /tmp/xorath; mkdir app;tar xzf /tmp/px/recorder.tgz -C app;cd app;docker build --target recorder --output type=local,dest=../svc .'
 "$W/on" "$n" "cd /tmp/xorath; $(cat lab/prepare.sh)"
 "$W/on" "$n" "cd /tmp/xorath;tar czf - -C svc service|./inner 'mkdir -p lab/svc;tar xzf - -C lab/svc'"
 "$W/on" "$n" "cd /tmp/xorath;./inner 'cat >lab/setup.sh;bash -e lab/setup.sh' <<'INNER'
$(cat lab/install.sh)
INNER"
 "$W/on" "$n" "cd /tmp/xorath; ./inner 'set -e; cd lab;tar xzf -;source ./env;cd immortal;npm ci --ignore-scripts --no-fund --no-audit;mkdir runs;test $n = a || node model.mjs runs/coder.gguf' < /tmp/px/source.tgz"
 "$W/on" "$n" 'cd /tmp/xorath;ssh -p 2231 -o BatchMode=yes -o UserKnownHostsFile=known -i innerkey -o ExitOnForwardFailure=yes -R 127.0.0.1:31416:127.0.0.1:31415 -R 127.0.0.1:12379:127.0.0.1:2379 -fN ubuntu@127.0.0.1; ./inner "curl -fsS http://127.0.0.1:12379/health"'
}
prepare a & a=$!
prepare b & b=$!
wait "$a"; wait "$b"
