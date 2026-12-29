"""Register BodyParts3D elements against the *packed* atlas triangle order.

Run after pack.mjs from the repository root. The two shared meshes are
unchanged. Ranges refer to faces, never screen coordinates or bounding boxes.
"""

from collections import defaultdict
from pathlib import Path
import json
import subprocess
import zipfile

import numpy as np
from scipy.optimize import linear_sum_assignment
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from scipy.spatial import cKDTree, distance
from tongue import hyoid_pose


def unpack():
    subprocess.run(
        [
            "node",
            "--input-type=module",
            "-e",
            """
      import { MeshoptDecoder as d } from 'meshoptimizer'
      import { readFileSync, writeFileSync } from 'node:fs'
      await d.ready
      const data = readFileSync('public/models/atlas.bin')
      let off = 4 + data.readUInt32LE()
      const header = JSON.parse(data.subarray(4, off))
      for (const [id, [n, k, v, f]] of Object.entries(header)) {
        if (id === 'skull' || id === 'skeleton') {
          const p = new Uint8Array(n * 12), tri = new Uint8Array(k * 4)
          d.decodeVertexBuffer(p, n, 12, data.subarray(off, off + v))
          d.decodeIndexBuffer(tri, k, 4, data.subarray(off + v, off + v + f))
          writeFileSync('work/bones-' + id + '.pts', p)
          writeFileSync('work/bones-' + id + '.idx', tri)
        }
        off += v + f
      }
    """,
        ],
        check=True,
    )


parts = defaultdict(set)
for file in ("work/ele", "work/pele"):
    for line in Path(file).read_text().splitlines():
        _, name, fid = line.split("\t")
        parts[name].add(fid)
archive = zipfile.ZipFile("work/source.zip")
files = {Path(f).stem: f for f in archive.namelist() if f.endswith(".obj")}


def raw(fid):
    data = archive.read(files[fid]).decode()
    xyz = data[data.index("\nv ") : data.index("\nvn ")].replace("v ", "")
    return np.fromstring(xyz, sep=" ").reshape(-1, 3)[:, [0, 2, 1]] * [1, 1, -1]


skin = raw("FJ2810")
shift = -(skin.min(0) + skin.max(0)) / 2
shift[1] = -skin[:, 1].min()
names = {}
regions = {}
source = {}
numbers = "first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth".split()
sides = [("left", "左"), ("right", "右")]


def add(region, chinese, english):
    keys = parts[english]
    assert len(keys) == 1, (english, keys)
    fid = next(iter(keys))
    assert fid not in names
    names[fid] = chinese
    regions[chinese] = region
    source[fid] = raw(fid) + shift
    return fid


def pair(region, pairs):
    for cn, en in pairs.items():
        for side, prefix in sides:
            add(region, prefix + cn, side + " " + en)


for cn, en in [
    ("额骨", "frontal bone"),
    ("枕骨", "occipital bone"),
    ("蝶骨", "sphenoid bone"),
    ("筛骨", "ethmoid"),
]:
    add("脑颅", cn, en)
pair("脑颅", {"顶骨": "parietal bone", "颞骨": "temporal bone"})
pair(
    "面颅",
    {
        "上颌骨": "maxilla",
        "颧骨": "zygomatic bone",
        "鼻骨": "nasal bone",
        "泪骨": "lacrimal bone",
        "腭骨": "palatine bone",
        "下鼻甲": "inferior nasal concha",
    },
)
add("面颅", "犁骨", "vomer")
plates = list(names)
add("面颅", "下颌骨", "mandible")
hyoid = min(parts["hyoid bone"])
source[hyoid] = hyoid_pose(raw(hyoid) + shift)
names[hyoid] = "舌骨"
regions["舌骨"] = "舌骨"
for side, prefix in sides:
    for jaw, j in [("upper", "上"), ("lower", "下")]:
        for i, tooth in enumerate(
            [
                "central secondary incisor",
                "lateral secondary incisor",
                "secondary canine",
                "first secondary premolar",
                "second secondary premolar",
                "first secondary molar",
                "second secondary molar",
            ]
        ):
            cn = [
                "中切牙",
                "侧切牙",
                "尖牙",
                "第1前磨牙",
                "第2前磨牙",
                "第1磨牙",
                "第2磨牙",
            ][i]
            add("牙齿", prefix + j + cn, f"{side} {jaw} {tooth} tooth")
head = set(names)
for segment, key, count in [
    ("颈", "cervical", 7),
    ("胸", "thoracic", 12),
    ("腰", "lumbar", 5),
]:
    for i in range(count):
        en = (
            ["atlas", "axis"][i]
            if key == "cervical" and i < 2
            else f"{numbers[i]} {key} vertebra"
        )
        add("脊柱", f"第{i + 1}{segment}椎", en)
sacrum = add("脊柱", "骶骨", "sacrum")
regions["尾骨"] = "脊柱"
for en in ["manubrium", "body of sternum", "xiphoid process"]:
    add("胸廓", "胸骨", en)
for i, n in enumerate(numbers):
    pair("胸廓", {f"第{i + 1}肋骨": n + " rib"})
cage = (parts["rib"] - parts["floating rib"]) | {k for k in names if names[k] == "胸骨"}
pair(
    "上肢",
    {
        "锁骨": "clavicle",
        "肩胛骨": "scapula",
        "肱骨": "humerus",
        "桡骨": "radius",
        "尺骨": "ulna",
    },
)
pair(
    "下肢",
    {
        "髋骨": "hip bone",
        "股骨": "femur",
        "髌骨": "patella",
        "胫骨": "tibia",
        "腓骨": "fibula",
    },
)
pair(
    "腕骨",
    {
        "手舟骨": "scaphoid",
        "月骨": "lunate",
        "三角骨": "triquetral",
        "豌豆骨": "pisiform",
        "大多角骨": "trapezium",
        "小多角骨": "trapezoid",
        "头状骨": "capitate",
        "钩骨": "hamate",
    },
)
pair(
    "跗骨",
    {
        "距骨": "talus",
        "跟骨": "calcaneus",
        "内侧楔骨": "medial cuneiform bone",
        "中间楔骨": "intermediate cuneiform bone",
        "外侧楔骨": "lateral cuneiform bone",
        "骰骨": "cuboid bone",
    },
)
for side, prefix in sides:
    add("跗骨", prefix + "足舟骨", "navicular bone of " + side + " foot")
for i, n in enumerate(numbers[:5]):
    pair("掌骨", {f"第{i + 1}掌骨": n + " metacarpal bone"})
    pair("跖骨", {f"第{i + 1}跖骨": n + " metatarsal bone"})
    for seg, cn in [("proximal", "近节"), ("middle", "中节"), ("distal", "远节")]:
        if i == 0 and seg == "middle":
            continue
        for side, prefix in sides:
            finger = [
                "thumb",
                "index finger",
                "middle finger",
                "ring finger",
                "little finger",
            ][i]
            toe = ["big", "second", "third", "fourth", "little"][i]
            add(
                "指骨",
                prefix + "拇食中环小"[i] + "指" + cn + "指骨",
                f"{seg} phalanx of {side} {finger}",
            )
            add(
                "趾骨",
                prefix + ["拇", "第2", "第3", "第4", "小"][i] + "趾" + cn + "趾骨",
                f"{seg} phalanx of {side} {toe} toe",
            )

for fid in sorted(parts["sesamoid bone of foot"]):
    source[fid] = raw(fid) + shift
    x = source[fid][:, 0].mean()
    names[fid] = (
        ("左" if x > 0 else "右")
        + "足第1跖骨"
        + ("内" if abs(x) < 94 else "外")
        + "侧籽骨"
    )
    regions[names[fid]] = "足部籽骨"
levels = [
    f"{k}{i + 1}"
    for k, count in [("C", 7), ("T", 12), ("L", 5), ("S", 1)]
    for i in range(count)
]
for fid in parts["intervertebral disk"]:
    source[fid] = raw(fid) + shift
for i, fid in enumerate(
    sorted(parts["intervertebral disk"], key=lambda k: -source[k][:, 1].mean()), 1
):
    names[fid] = levels[i] + "–" + levels[i + 1] + " 椎间盘"
    regions[names[fid]] = "椎间盘"
for side in "左右":
    regions[side + "肋软骨"] = "肋软骨"


def joined_parts(vertices, faces, keys):
    # Follow the surfaces used to make the continuous cranium and rib cage.
    # A few adjacency passes suppress single triangles at plate boundaries.
    samples = [source[k] for k in keys]
    classes = np.repeat([code[names[k]] for k in keys], [len(x) for x in samples])
    unique, local = np.unique(faces, return_inverse=True)
    near = cKDTree(np.vstack(samples)).query(vertices[unique])[1]
    ids = classes[near]
    tri = local.reshape(-1, 3)
    adj = coo_matrix(
        (np.ones(tri.size), (tri.ravel(), tri[:, [1, 2, 0]].ravel())),
        shape=(len(unique),) * 2,
    ).tocsr()
    avg = adj.multiply(1 / adj.sum(axis=1)).tocsr()
    keys, ix = np.unique(ids, return_inverse=True)
    weights = np.eye(len(keys))[ix]
    for _ in range(4):
        weights = 0.35 * weights + 0.65 * (avg @ weights)
    return keys[weights[tri].sum(1).argmax(1)]


def bounds(points):
    return np.r_[points.min(0), points.max(0)]


def register(mesh, separate, joined):
    v = np.fromfile(f"work/bones-{mesh}.pts", "<i2").reshape(-1, 6)
    p = v[:, :3] / 16
    f = np.fromfile(f"work/bones-{mesh}.idx", "<u4").reshape(-1, 3)
    graph = coo_matrix(
        (np.ones(f.size), (f.ravel(), f[:, [1, 2, 0]].ravel())), shape=(len(v),) * 2
    )
    count, groups = connected_components(graph, directed=False)
    shell = np.bincount(groups).argmax()
    separate = sorted(separate)
    assert count == len(separate) + 1, (mesh, count, len(separate))
    # Fit one source ID per complete connected solid, even at close contacts.
    solids = np.delete(np.arange(count), shell)
    cost = distance.cdist(
        [bounds(p[groups == g]) for g in solids], [bounds(source[k]) for k in separate]
    )
    rows, cols = linear_sum_assignment(cost)
    assert cost[rows, cols].max() < 16, (mesh, cost[rows, cols].max())
    result = np.zeros(count, dtype=int)
    result[solids] = [code[names[separate[i]]] for i in cols]
    labels = result[groups[f[:, 0]]]
    mask = labels == 0
    labels[mask] = joined_parts(p, f[mask], sorted(joined))
    if mesh == "skeleton":
        # The sacrococcygeal junction is a waist on the single sacrum solid.
        tail = (labels == code["骶骨"]) & (p[f, 1].mean(1) < 894)
        labels[tail] = code["尾骨"]
        # Use the same cartilage mask as the shader including ribs 8–10.
        cartilage = mask & (v[:, 5].view("<u2")[f].mean(1) > 32767)
        labels[cartilage] = np.where(
            p[f[cartilage], 0].mean(1) > 0, code["左肋软骨"], code["右肋软骨"]
        )
    # The packer's mesh order is spatially coherent, so runs stay compact.
    runs = defaultdict(list)
    starts = np.r_[0, np.flatnonzero(np.diff(labels)) + 1, len(labels)]
    for a, b in zip(starts, starts[1:]):
        runs[int(labels[a])].extend([int(a), int(b - a)])
    print(mesh, len(labels), "faces", len(runs), "regions", len(starts) - 1, "runs")
    assert 0 not in runs
    return runs


unpack()
code = {name: i for i, name in enumerate(regions, 1)}
skull = register("skull", head - set(plates), plates)
skeleton = register("skeleton", set(names) - head - cage, cage)
assert not skull.keys() & skeleton.keys()
assert len(skull) + len(skeleton) == len(code), [
    k for k, v in code.items() if v not in skull and v not in skeleton
]
data = []
for name, region in regions.items():
    mesh = "skull" if code[name] in skull else "skeleton"
    spans = (skull if mesh == "skull" else skeleton)[code[name]]
    data.append(
        json.dumps(
            [region, name, mesh, spans], ensure_ascii=False, separators=(",", ":")
        )
    )
Path("src/bone-index.json").write_text("[\n" + ",\n".join(data) + "\n]\n")
