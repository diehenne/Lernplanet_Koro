"""Lädt geprüfte CC0-1K-Photogrammetrie-PBR-Texturen von Poly Haven (https://polyhaven.com, CC0 Public Domain)."""
from __future__ import annotations

import json
import os
import urllib.request

OUT_DIR = "/Users/martinhennen/.gemini/antigravity/brain/95a9fde9-9902-4bf6-9411-66233383c6aa/scratch/pbr_dl"
os.makedirs(OUT_DIR, exist_ok=True)

UA = {"User-Agent": "LernplanetKoro-AssetBuilder/1.0"}


def get_json(url: str):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=20) as resp:
        return json.loads(resp.read().decode("utf-8"))


def download(url: str, path: str):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=30) as resp:
        data = resp.read()
    with open(path, "wb") as f:
        f.write(data)
    print(f"OK {os.path.basename(path)} ({len(data)/1024:.0f} KB)")


def pick_asset(catalog: dict, candidates: list[str], keywords: list[str]) -> str | None:
    for cid in candidates:
        if cid in catalog:
            return cid
    for aid, meta in catalog.items():
        hay = (aid + " " + " ".join(meta.get("tags", [])) + " " + " ".join(meta.get("categories", []))).lower()
        if all(k in hay for k in keywords):
            return aid
    return None


def main():
    catalog = get_json("https://api.polyhaven.com/assets?t=textures")
    wanted = {
        "cobble": (["cobblestone_floor_04", "cobblestone_floor_08", "stone_pathway"], ["cobblestone"]),
        "rock": (["rock_06", "rock_face", "cliff_side", "aerial_rocks_04"], ["rock", "cliff"]),
        "bark": (["bark_brown_02", "bark_willow", "oak_bark", "bark_brown_01"], ["bark"]),
        "wood": (["wood_planks", "dark_wooden_planks", "weathered_brown_planks", "wooden_planks"], ["plank", "wood"]),
        "roof": (["clay_roof_tiles", "roof_07", "roof_tiles_14", "terracotta_tiles"], ["roof", "tile"]),
        "leather": (["brown_leather", "leather_red_02", "leather_white"], ["leather"]),
        "fabric": (["rough_linen", "fabric_pattern_07", "blue_linen", "denim_fabric"], ["fabric"]),
    }

    for slot, (cands, kws) in wanted.items():
        aid = pick_asset(catalog, cands, kws)
        if not aid:
            print(f"SKIP {slot}: kein Asset gefunden")
            continue
        print(f"SLOT {slot} -> {aid}")
        files = get_json(f"https://api.polyhaven.com/files/{aid}")
        for map_key, suffix in (("Diffuse", "diff"), ("nor_gl", "norm")):
            node = files.get(map_key, {}).get("1k", {})
            entry = node.get("jpg") or node.get("png")
            if not entry or "url" not in entry:
                continue
            ext = "jpg" if "jpg" in node else "png"
            out = os.path.join(OUT_DIR, f"{slot}_{suffix}.{ext}")
            download(entry["url"], out)


if __name__ == "__main__":
    main()
