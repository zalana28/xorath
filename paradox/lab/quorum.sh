set -euo pipefail
cd "$W";umask 077
mkdir -p keys;cd keys
openssl req -new -newkey ed25519 -nodes -x509 -keyout ca.key -out ca.crt -subj /CN=px8-lab -days 2
for n in a b c;do
 ip=$(awk '/eth0 /{split($3,ip,"/");print ip[1]}' ../$n.log)
 echo $ip > $n.ip
 openssl req -new -newkey ed25519 -nodes -keyout $n.key -out $n.csr -subj "/CN=px8-$n"
 echo "subjectAltName=IP:$ip,DNS:xorath-px8-$n.boxd" > ext
 openssl x509 -req -in $n.csr -CA ca.crt -CAkey ca.key -CAcreateserial -out $n.crt -days 2 -extfile ext
done
pids=()
for n in a b c;do (
 ip=$(cat "$n.ip")
 cat > "$n.sh" <<EOF
set -e
cd /tmp/px
exec ./etcd --name $n --data-dir data --listen-client-urls http://127.0.0.1:2379 --advertise-client-urls http://127.0.0.1:2379 --listen-peer-urls https://$ip:2380 --initial-advertise-peer-urls https://$ip:2380 --initial-cluster a=https://$(cat a.ip):2380,b=https://$(cat b.ip):2380,c=https://$(cat c.ip):2380 --peer-cert-file $n.crt --peer-key-file $n.key --peer-client-cert-auth --peer-trusted-ca-file ca.crt --initial-cluster-token paradox8
EOF
 tar -czf "$n.tgz" ca.crt "$n.crt" "$n.key" "$n.sh"
 "$W/put" "$n" "$PWD/$n.tgz" in.tgz
 "$W/on" "$n" "umask 077;tar xzf in.tgz;curl -fsSL --retry 2 https://storage.googleapis.com/etcd/v3.6.5/etcd-v3.6.5-linux-amd64.tar.gz -o etcd.tgz;echo '66bad39ed920f6fc15fd74adcb8bfd38ba9a6412f8c7852d09eb11670e88cac3  etcd.tgz'|sha256sum -c -;tar xzf etcd.tgz --strip-components=1;nohup bash $n.sh >peer.log 2>&1 </dev/null & echo \$! >peer.pid"
 ) & pids+=("$!")
done
for pid in "${pids[@]}";do wait "$pid";done
for n in a b c;do
 "$W/on" "$n" 'for i in {1..15};do if ./etcdctl endpoint health;then break;fi;sleep 1;done; ./etcdctl endpoint health'
done
