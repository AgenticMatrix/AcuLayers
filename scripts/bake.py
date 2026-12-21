import sculpt
import subprocess
import sys
from numpy.random import default_rng
def bake(name):
    sculpt.pieces.clear()
    sculpt.rng=default_rng(6+sum(map(ord,name)))
    for k in ['digestive','renal','nervous','airway','vessels','pelvic','section']:
        if hasattr(sculpt,k):getattr(sculpt,k)(name)
    sculpt.bake(name)
    subprocess.run(['node','scripts/pack-study.mjs',name],check=True)
for name in sys.argv[1:]:bake(name)
