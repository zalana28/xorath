set -eu
cd lab
sudo sed -i '/^auth:/,/^    path:/d' /etc/docker/registry/config.yml
sudo sed -i "s/addr: :5000/addr: 127.0.0.1:5000/" /etc/docker/registry/config.yml; sudo systemctl unmask docker-registry.service
sudo systemctl restart docker-registry
tar czf service.tar.gz -C svc service
cat >publish.py <<'PY'
import json,hashlib,urllib.request as u,gzip
base='http://127.0.0.1:5000/v2/forkline/'
def digest(b):return 'sha256:'+hashlib.sha256(b).hexdigest()
def blob(b,t):
 d=digest(b)
 addr=u.urlopen(u.Request(base+'blobs/uploads/',data=b'')).headers['Location']
 u.urlopen(u.Request(addr+'&digest='+d,data=b,method='PUT',headers={'Content-Type':'application/octet-stream'}))
 return dict(mediaType='application/vnd.oci.image.'+t,size=len(b),digest=d)
layer=open('service.tar.gz','rb').read()
cfg=json.dumps(dict(architecture='amd64',os='linux',config=dict(Entrypoint=['/service/launch']),rootfs=dict(type='layers',diff_ids=[digest(gzip.decompress(layer))]))).encode()
t='application/vnd.oci.image.manifest.v1+json'
manifest=json.dumps(dict(schemaVersion=2,mediaType=t,config=blob(cfg,'config.v1+json'),layers=[blob(layer,'layer.v1.tar+gzip')])).encode()
u.urlopen(u.Request(base+'manifests/live',method='PUT',data=manifest,headers={'Content-Type':t}))
print(digest(manifest))
PY
python3 publish.py >service.digest
cp cluster.toml original.toml
sed -i 's/192.0.2.10/10.0.2.15/g;s/"eth0"/"ens3"/;s/64GiB/34GiB/;s/"latest"/"0.1.16"/;s/"1.1.1.1", "8.8.8.8"/"10.0.2.3"/' cluster.toml
cat >>cluster.toml <<END
[[cluster.guest_services]]
name = "xorath-recorder"
image = "127.0.0.1:5000/forkline@$(cat service.digest)"
command = ["/service/launch"]
hooks = ["before-capture", "after-start-from-point", "after-wake"]
END
./virtax-install up cluster.toml --dry-run >dry.log 2>&1
./virtax-install up cluster.toml >up.log 2>&1
set -e
umask 077
curl -fsSLO https://storage.googleapis.com/virtax-releases/releases/0.1.16/vx-linux-x86_64.tar.gz
echo "92963e25355ef62ff145fd5f5410e37eb701dd61d85831b68660fced2aec7261  vx-linux-x86_64.tar.gz"|sha256sum -c -
tar xzf vx-linux-x86_64.tar.gz
cat >env <<'EOF'
export PATH="$HOME/tools/bin:/usr/lib/postgresql/18/bin:$PATH" VIRTAX_API=10.0.2.15 VIRTAX_API_KEY="$(cat "$HOME/lab/.virtax-state/api-key")"
export VIRTAX_IMAGE=docker.io/library/node@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 FORKLINE_RUNNER="$HOME/lab/runner" FORKLINE_RUNNER_SHA256=1be7f7e518fa21663753b5a9d6c93297cdfc9e0a5ed085c0aa5ee1e5d8e89e24
export FORKLINE_ALLOW_VIRTAX=yes VIRTAX_MAX_CENTS_PER_HOUR=100 VIRTAX_RUN_CAP_CENTS=1200 NEXT_TELEMETRY_DISABLED=1 FORKLINE_LAB=isolated
EOF
source ./env
tail -5 up.log|cut -c1-131
./vx node list |cut -c1-88; ./vx machine list; ./vx point list
