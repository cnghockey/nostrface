#!/usr/bin/env python3
"""
One-off generator for BEP-52 hybrid (v1+v2) golden fixtures, using
libtorrent (python bindings, `pip install libtorrent`, tested with 2.1.3).

File contents are synthesised deterministically (see `content()`); the
TypeScript tests regenerate identical bytes with the same formula, so only
the expected hashes + the libtorrent-produced .torrent files are committed.

Usage (from repo root):
    python3 -m venv .tmp/lt-venv && .tmp/lt-venv/bin/pip install libtorrent
    .tmp/lt-venv/bin/python packages/core/test/fixtures/gen-hybrid.py

Writes packages/core/test/fixtures/hybrid/<case>.torrent and
packages/core/test/fixtures/hybrid/vectors.json.
"""

import hashlib
import json
import os
import shutil
import tempfile

import libtorrent as lt

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "hybrid")


def content(seed: int, size: int) -> bytes:
    # byte[i] = (i*7 + seed*13 + (i >> 8)) & 0xff  -- mirrored in TS tests
    return bytes(((i * 7 + seed * 13 + (i >> 8)) & 0xFF) for i in range(size))


KIB = 1024
CASES = [
    {
        "name": "single-small",
        "pieceLength": 16 * KIB,
        "single": True,
        "files": [{"path": "tiny.bin", "size": 1000, "seed": 1}],
    },
    {
        "name": "single-multipiece",
        "pieceLength": 32 * KIB,
        "single": True,
        "files": [{"path": "model.gguf", "size": 100_000, "seed": 2}],
    },
    {
        "name": "single-exact-piece",
        "pieceLength": 64 * KIB,
        "single": True,
        "files": [{"path": "exact.bin", "size": 64 * KIB, "seed": 3}],
    },
    {
        "name": "single-subpiece-3blocks",
        "pieceLength": 128 * KIB,
        "single": True,
        "files": [{"path": "three.bin", "size": 40_000, "seed": 17}],
    },
    {
        "name": "multi-nested",
        "pieceLength": 32 * KIB,
        "single": False,
        "dir": "my-model",
        "files": [
            {"path": "config.json", "size": 517, "seed": 4},
            {"path": "model-00001.safetensors", "size": 200_003, "seed": 5},
            {"path": "model-00002.safetensors", "size": 65_536, "seed": 6},
            {"path": "sub/notes.txt", "size": 16 * KIB, "seed": 7},
            {"path": "sub/deeper/z.bin", "size": 40_000, "seed": 8},
            {"path": "README.md", "size": 33, "seed": 9},
        ],
    },
    {
        "name": "multi-unicode",
        "pieceLength": 16 * KIB,
        "single": False,
        "dir": "données",
        "files": [
            {"path": "a.txt", "size": 20_000, "seed": 10},
            {"path": "é/ü.bin", "size": 5, "seed": 11},
            {"path": "Z.bin", "size": 17_000, "seed": 12},
        ],
    },
    {
        "name": "multi-empty-file",
        "pieceLength": 16 * KIB,
        "single": False,
        "dir": "with-empty",
        "files": [
            {"path": "a-b.bin", "size": 3000, "seed": 13},
            {"path": "a/b.bin", "size": 49_152, "seed": 14},
            {"path": "empty.txt", "size": 0, "seed": 15},
            {"path": "zz.bin", "size": 16_385, "seed": 16},
        ],
    },
    {
        # Identical files over one piece share a pieces root: one piece layer.
        "name": "multi-duplicate-files",
        "pieceLength": 16 * KIB,
        "single": False,
        "dir": "dupes",
        "files": [
            {"path": "a.bin", "size": 40_000, "seed": 18},
            {"path": "b.bin", "size": 40_000, "seed": 18},
            {"path": "c.bin", "size": 40_000, "seed": 18},
            {"path": "d.txt", "size": 100, "seed": 19},
        ],
    },
]


def main() -> None:
    os.makedirs(OUT, exist_ok=True)
    vectors = []
    for case in CASES:
        tmp = tempfile.mkdtemp(prefix="owlt-")
        try:
            if case["single"]:
                f = case["files"][0]
                target = os.path.join(tmp, f["path"])
                with open(target, "wb") as fh:
                    fh.write(content(f["seed"], f["size"]))
            else:
                target = os.path.join(tmp, case["dir"])
                for f in case["files"]:
                    p = os.path.join(target, *f["path"].split("/"))
                    os.makedirs(os.path.dirname(p), exist_ok=True)
                    with open(p, "wb") as fh:
                        fh.write(content(f["seed"], f["size"]))
            fs = lt.file_storage()
            lt.add_files(fs, target)
            ct = lt.create_torrent(fs, case["pieceLength"])  # hybrid by default
            lt.set_piece_hashes(ct, tmp)
            ct.set_creator("")
            ct.set_creation_date(0)
            data = lt.bencode(ct.generate())
            with open(os.path.join(OUT, case["name"] + ".torrent"), "wb") as fh:
                fh.write(data)
            ti = lt.torrent_info(data)
            ih = ti.info_hashes()
            vectors.append(
                {
                    **case,
                    "infoHashV1": str(ih.v1),
                    "infoHashV2": str(ih.v2),
                    "torrentSha256": hashlib.sha256(data).hexdigest(),
                }
            )
        finally:
            shutil.rmtree(tmp, ignore_errors=True)
    vectors_out = {
        "generator": "libtorrent " + lt.__version__,
        "contentFormula": "byte[i] = (i*7 + seed*13 + (i >> 8)) & 0xff",
        "cases": vectors,
    }
    with open(os.path.join(OUT, "vectors.json"), "w") as fh:
        json.dump(vectors_out, fh, indent=2, ensure_ascii=False)
        fh.write("\n")
    print(json.dumps(vectors_out, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
