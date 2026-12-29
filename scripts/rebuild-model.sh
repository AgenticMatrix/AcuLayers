#!/usr/bin/env bash
# Optional. The application already includes the processed atlas.
set -eu
cd "$(dirname "$0")/.."
mkdir -p work public/models
base=https://dbarchive.biosciencedbc.jp/data/bodyparts3d/LATEST
download_asset() {
  if [ ! -f "work/$2" ]; then
    curl --fail --silent --show-error --location --retry 2 "$1" --output "work/$2.partial"
    mv "work/$2.partial" "work/$2"
  fi
}
download_asset "$base/isa_BP3D_4.0_obj_99.zip" source.zip
download_asset "$base/partof_BP3D_4.0_obj_99.zip" parts.zip
download_asset "$base/isa_element_parts.txt" ele
download_asset "$base/partof_element_parts.txt" pele
download_asset "https://registry.npmjs.org/open-anatomy-3d/-/open-anatomy-3d-0.1.0.tgz" models.tgz
tar xzf work/models.tgz -C work
node scripts/unpack.mjs > work/sizes
uv venv work/venv --python 3.12 --allow-existing
uv pip install --python work/venv/bin/python numpy scipy trimesh==5.2.5 fast-simplification embreex scikit-image shapely libigl
work/venv/bin/python scripts/atlas.py
node scripts/pack.mjs
work/venv/bin/python scripts/bone-index.py
