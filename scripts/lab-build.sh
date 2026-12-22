#!/usr/bin/env bash
# Run on a Linux amd64 Docker builder dedicated to this experiment.
set -eu
mkdir -p .runtime/linux
docker build --network=none --target binary --output type=local,dest=.runtime/linux .
sha256sum native/engine.cpp .runtime/linux/runner
