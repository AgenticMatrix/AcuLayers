#!/usr/bin/env bash
# Optional. Existing files in public/models and public/thumbs are ready for use.
set -eu
cd "$(dirname "$0")/.."
mkdir -p work public/models
uv venv work/venv --python 3.12 --allow-existing
uv pip install --python work/venv/bin/python numpy scipy embreex trimesh libigl
node scripts/export-base.mjs
for model in $(node -p "Object.keys(require('./scripts/models.json')).join(' ')"); do
  work/venv/bin/python scripts/heart.py "$model"
  node scripts/pack-heart.mjs "$model"
done
node scripts/fit-muscle.mjs
work/venv/bin/python scripts/bake.py spleen bladder tongue gall bowel colon diaphragm stomachShell kidneys adrenal ureter food villi hindbrain spinal pituitary thymus thyroid trachea aorta cava uterus prostate arterialWall venousWall gutWall ureterWall foodWall ovary adrenalCut bladderCut spleenCut uterusCut
