#!/usr/bin/env bash
# Optional preprocessing. Both packed hearts ship with the application.
set -eu
cd "$(dirname "$0")/.."
mkdir -p work public/models
uv venv work/venv --python 3.12 --allow-existing
uv pip install --python work/venv/bin/python numpy scipy embreex pillow scikit-image manifold3d==4.0.0
work/venv/bin/python scripts/heart.py
work/venv/bin/python scripts/rims.py
work/venv/bin/python scripts/reconstruct-heart.py
node scripts/pack-heart.mjs
