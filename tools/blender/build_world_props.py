"""Erzeugt realistische BotW-Dorf- & Natur-Props:
stall_botw.glb, chest_botw.glb, rock_botw.glb, campfire_botw.glb, lantern_botw.glb, signpost_botw.glb."""

import math
import os
import random
import sys

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

import bpy
import bmesh
from mathutils import Vector, Matrix

from common import (
    clear_scene,
    make_mat,
    make_empty,
    link_mesh,
    make_box,
    make_sphere,
    make_lathe,
    make_tube,
    join_by_material,
    export_glb,
    render_turntable,
)


# ------------------------------------------------------------------ 1. BotW-Dorf-Marktstand (stall_botw.glb)

def build_stall():
    clear_scene()
    mat_wood = make_mat("wood_stall_timber", 0x623E24, roughness=0.84)
    mat_plank = make_mat("wood_stall_plank", 0x8F5E36, roughness=0.80)
    mat_fabric_a = make_mat("fabric_stall_red", 0xA83E32, roughness=0.88)
    mat_fabric_b = make_mat("fabric_stall_cream", 0xEFE3C8, roughness=0.88)
    mat_iron = make_mat("metal_stall_iron", 0x2F2E2E, roughness=0.45, metallic=0.6)
    mat_glow = make_mat("house_glass_lantern", 0xFFE294, roughness=0.2, emissive_hex=0xFFAE38, emissive_strength=1.5, use_vcol=False)
    mat_apple = make_mat("fruit_apple", 0xC93832, roughness=0.45)
    mat_pear = make_mat("fruit_pear", 0xD8AE3C, roughness=0.48)
    mat_potion = make_mat("potion_blue", 0x3BAAD6, roughness=0.18, emissive_hex=0x2688B8, emissive_strength=0.45, use_vcol=False)

    root = make_empty("stall_botw", loc=(0, 0, 0))

    # 4 stabile Eckpfosten + Streben
    for sx in (-1, 1):
        for sy in (-1, 1):
            h = 2.15 if sy < 0 else 1.85
            make_box(f"post_{sx}_{sy}", size=(0.12, 0.12, h), mat=mat_wood, loc=(sx * 1.10, sy * 0.65, h * 0.5), parent=root, bevel=0.018)
    # Querbalken & Dachsparren
    for sy, z in ((-1, 2.08), (1, 1.80)):
        make_box(f"beam_{sy}", size=(2.36, 0.10, 0.10), mat=mat_wood, loc=(0, sy * 0.65, z), parent=root, bevel=0.015)
    for sx in (-1, 0, 1):
        make_box(f"rafter_{sx}", size=(0.09, 1.62, 0.09), mat=mat_wood, loc=(sx * 1.10, 0, 1.94), rot=(-0.20, 0, 0), parent=root, bevel=0.012)

    # Tresen vorne + Holzplanken
    make_box("counter_top", size=(2.34, 0.78, 0.10), mat=mat_plank, loc=(0, -0.36, 0.90), parent=root, bevel=0.02)
    make_box("counter_front", size=(2.20, 0.08, 0.86), mat=mat_wood, loc=(0, -0.64, 0.45), parent=root, bevel=0.015)
    for sx in (-1, 1):
        make_box(f"counter_side_{sx}", size=(0.08, 0.66, 0.86), mat=mat_wood, loc=(sx * 1.06, -0.34, 0.45), parent=root, bevel=0.015)

    # Gestreifte Stoff-Markise (7 Bahnen mit sanftem Durchhang & Zier-Volant vorne!)
    stripes = 7
    sw = 2.48 / stripes
    for i in range(stripes):
        x = -1.24 + (i + 0.5) * sw
        mat_f = mat_fabric_a if i % 2 == 0 else mat_fabric_b
        make_box(f"awning_{i}", size=(sw + 0.008, 1.72, 0.055), mat=mat_f, loc=(x, 0.0, 2.04), rot=(-0.21, 0, 0), parent=root, bevel=0.012)
        make_box(f"valance_{i}", size=(sw - 0.015, 0.045, 0.24), mat=mat_f, loc=(x, -0.85, 2.08), rot=(0.08, 0, 0), parent=root, bevel=0.018)

    # Waren auf dem Tresen: 2 Obstkisten mit Äpfeln & Birnen + 3 leuchtende Trankflaschen
    for k_i, (cx, mat_fr) in enumerate(((-0.62, mat_apple), (0.04, mat_pear))):
        make_box(f"crate_{k_i}", size=(0.54, 0.44, 0.18), mat=mat_plank, loc=(cx, -0.35, 1.04), parent=root, bevel=0.015)
        for fi in range(6):
            fx = cx - 0.16 + (fi % 3) * 0.16
            fy = -0.42 + (fi // 3) * 0.14
            make_sphere(f"fr_{k_i}_{fi}", radius=0.075, scale=(1, 1, 0.92), segs=10, rings=8, mat=mat_fr, loc=(fx, fy, 1.15), parent=root)

    for pi in range(3):
        px = 0.62 + pi * 0.18
        make_lathe(f"potion_{pi}", [(0, 0), (0.06, 0), (0.075, 0.07), (0.03, 0.16), (0.036, 0.22), (0, 0.22)], segs=12, mat=mat_potion, loc=(px, -0.35, 0.95), parent=root)

    # Hängende Laterne an der rechten Ecke
    make_lathe("stall_lcap", [(0, 1.88), (0.09, 1.82), (0.06, 1.80)], segs=6, mat=mat_iron, loc=(1.10, -0.78, 0), parent=root, smooth=False)
    make_sphere("stall_lglow", radius=0.065, scale=(0.85, 0.85, 1.15), segs=10, rings=8, mat=mat_glow, loc=(1.10, -0.78, 1.72), parent=root)
    make_box("stall_lhook", size=(0.03, 0.18, 0.03), mat=mat_iron, loc=(1.10, -0.72, 1.92), parent=root, bevel=0.004)

    join_by_material()


# ------------------------------------------------------------------ 2. BotW-Schatztruhe (chest_botw.glb)

def build_chest():
    clear_scene()
    mat_oak = make_mat("wood_chest_oak", 0x7A4B26, roughness=0.78)
    mat_iron = make_mat("metal_chest_iron", 0x303235, roughness=0.42, metallic=0.68)
    mat_gold = make_mat("metal_chest_brass", 0xE2B548, roughness=0.28, metallic=0.75)

    root = make_empty("chest_botw", loc=(0, 0, 0))

    # Schwerer Eichenkorpus (leicht nach oben verbreitert)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co.x *= 1.02 if v.co.z > 0 else 0.94
        v.co.y *= 0.64 if v.co.z > 0 else 0.58
        v.co.z = (v.co.z + 0.5) * 0.44
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    link_mesh("chest_base", bm, mat_oak, parent=root, smooth=False, bevel=0.025)

    # Gewölbter Truhendeckel (Halbzylinder entlang X)
    bm_l = bmesh.new()
    segs = 14
    hw, r = 0.52, 0.32
    ring_l, ring_r = [], []
    for i in range(segs + 1):
        a = (i / segs) * math.pi
        y = math.cos(a) * r
        z = 0.44 + math.sin(a) * r * 0.85
        ring_l.append(bm_l.verts.new((-hw, y, z)))
        ring_r.append(bm_l.verts.new((hw, y, z)))
    for i in range(segs):
        bm_l.faces.new((ring_l[i], ring_l[i + 1], ring_r[i + 1], ring_r[i]))
    bm_l.faces.new(list(reversed(ring_l)))
    bm_l.faces.new(ring_r)
    bm_l.faces.new((ring_l[0], ring_r[0], ring_r[-1], ring_l[-1]))
    bmesh.ops.recalc_face_normals(bm_l, faces=bm_l.faces)
    link_mesh("chest_lid", bm_l, mat_oak, parent=root, smooth=True, bevel=0.015)

    # Schmiedeeiserne Bänder & Eckbeschläge
    for sx in (-0.47, 0.0, 0.47):
        w = 0.08 if sx != 0 else 0.065
        make_box(f"band_f_{sx}", size=(w, 0.68, 0.45), mat=mat_iron, loc=(sx, 0, 0.225), parent=root, bevel=0.008)
        # Gebogenes Deckelband
        pts = [(sx, math.cos(i / 10 * math.pi) * 0.335, 0.44 + math.sin(i / 10 * math.pi) * 0.285) for i in range(11)]
        make_tube(f"band_top_{sx}", pts, [(w * 0.5, 0.022)] * len(pts), segs=6, mat=mat_iron, parent=root, smooth=False)

    # Goldener Beschlag-Rand & Schlossplatte vorne (-Y)
    make_box("chest_rim", size=(1.08, 0.68, 0.055), mat=mat_gold, loc=(0, 0, 0.44), parent=root, bevel=0.01)
    make_box("chest_lock", size=(0.16, 0.06, 0.20), mat=mat_gold, loc=(0, -0.34, 0.42), parent=root, bevel=0.015)
    make_box("chest_keyhole", size=(0.036, 0.04, 0.075), mat=mat_iron, loc=(0, -0.365, 0.41), parent=root, bevel=0.004)

    join_by_material()


# ------------------------------------------------------------------ 3. Natürlicher Klippenfelsen (rock_botw.glb)

def build_rock():
    clear_scene()
    rng = random.Random(717)
    mat_rock = make_mat("rock_boulder_granite", 0x7D807C, roughness=0.92)
    mat_moss = make_mat("foliage_rock_moss", 0x4E7A3E, roughness=0.90)

    root = make_empty("rock_botw", loc=(0, 0, 0))

    # Geschichteter, kantig-natürlicher Granitfelsen (kein weicher Spielzeug-Blob!)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=3, radius=1.0)
    # 6 zufällige Bruchebenen drücken natürliche Felsfacetten hinein
    planes = [
        (Vector((0.6, 0.3, 0.7)).normalized(), 0.74),
        (Vector((-0.7, 0.2, 0.6)).normalized(), 0.76),
        (Vector((0.1, -0.8, 0.5)).normalized(), 0.72),
        (Vector((-0.2, 0.85, 0.4)).normalized(), 0.78),
        (Vector((0.0, 0.0, 1.0)), 0.72),
    ]
    for v in bm.verts:
        p = v.co.copy()
        p.x *= 1.18
        p.y *= 0.96
        p.z *= 0.82
        # Fels-Schichtung (Strata)
        strata = math.sin(p.z * 9.0 + p.x * 2.0) * 0.045
        p += p.normalized() * (strata + rng.uniform(-0.03, 0.03))
        for n, d in planes:
            proj = p.dot(n)
            if proj > d:
                p -= n * ((proj - d) * 0.72)
        if p.z < -0.25:
            p.z = -0.25 + (p.z + 0.25) * 0.25
        v.co = Vector((p.x, p.y, p.z + 0.28))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    link_mesh("rock_main", bm, mat_rock, parent=root, smooth=False, uv_scale=1.2)

    # Zarte Mooshaube schön sichtbar auf der Oberseite des Felsens
    bm_m = bmesh.new()
    bmesh.ops.create_icosphere(bm_m, subdivisions=2, radius=0.66)
    for v in bm_m.verts:
        v.co = Vector((v.co.x * 1.02, v.co.y * 0.86, v.co.z * 0.14 + 0.90))
    bmesh.ops.recalc_face_normals(bm_m, faces=bm_m.faces)
    link_mesh("rock_moss_cap", bm_m, mat_moss, parent=root, smooth=True, uv_scale=2.0)


# ------------------------------------------------------------------ 4. Gemütliches Steinring-Lagerfeuer (campfire_botw.glb)

def build_campfire():
    clear_scene()
    rng = random.Random(515)
    mat_stone = make_mat("rock_fire_stone", 0x767874, roughness=0.92)
    mat_wood = make_mat("bark_fire_log", 0x4E3320, roughness=0.92)
    mat_ember = make_mat("house_glass_ember", 0xFF6B24, roughness=0.4, emissive_hex=0xFF5510, emissive_strength=2.2, use_vcol=False)

    root = make_empty("campfire_botw", loc=(0, 0, 0))

    # 10 natürliche Feldsteine im Ring
    for i in range(10):
        a = (i / 10) * math.tau + rng.uniform(-0.1, 0.1)
        r = 0.56 + rng.uniform(-0.04, 0.04)
        make_box(
            f"fstone_{i}",
            size=(0.24 + rng.uniform(-0.03, 0.04), 0.20 + rng.uniform(-0.02, 0.03), 0.17 + rng.uniform(-0.02, 0.04)),
            mat=mat_stone,
            loc=(math.cos(a) * r, math.sin(a) * r, 0.08),
            rot=(rng.uniform(-0.15, 0.15), rng.uniform(-0.15, 0.15), a),
            parent=root,
            bevel=0.05,
        )
    # 5 gekreuzte Holzscheite
    for i in range(5):
        a = (i / 5) * math.tau + 0.2
        make_lathe(
            f"flog_{i}",
            [(0, -0.36), (0.065, -0.34), (0.072, 0.34), (0, 0.36)],
            segs=8,
            mat=mat_wood,
            loc=(math.cos(a) * 0.14, math.sin(a) * 0.14, 0.16),
            rot=(0.45, 0.0, a + math.pi / 2),
            parent=root,
            smooth=False,
        )
    # Glühendes Glutbett in der Mitte
    make_sphere("ember_bed", radius=0.34, scale=(1.0, 1.0, 0.32), segs=12, rings=8, mat=mat_ember, loc=(0, 0, 0.06), parent=root)

    # Rustikales Holz-Dreibein + hängender gusseiserner BotW-Kochtopf!
    mat_iron = make_mat("metal_fire_pot", 0x2B2B2D, roughness=0.48, metallic=0.62)
    for i in range(3):
        a = (i / 3) * math.tau + 0.4
        make_tube(f"tripod_{i}", [(math.cos(a) * 0.74, math.sin(a) * 0.74, 0.0), (0, 0, 1.32)], [0.036, 0.026], segs=8, mat=mat_wood, parent=root)
    make_box("pot_chain", size=(0.025, 0.025, 0.42), mat=mat_iron, loc=(0, 0, 1.06), parent=root, bevel=0.004)
    make_lathe("cooking_pot", [(0, 0.56), (0.16, 0.57), (0.24, 0.68), (0.22, 0.82), (0.25, 0.86), (0.20, 0.86), (0.18, 0.78), (0, 0.75)], segs=18, mat=mat_iron, parent=root)

    join_by_material()


# ------------------------------------------------------------------ 5. Dorflaterne (lantern_botw.glb) & Wegweiser (signpost_botw.glb)

def build_lantern():
    clear_scene()
    mat_stone = make_mat("rock_lantern_base", 0x7A7C78, roughness=0.92)
    mat_wood = make_mat("wood_lantern_post", 0x5C3A21, roughness=0.86)
    mat_iron = make_mat("metal_lantern_iron", 0x2B2B2C, roughness=0.42, metallic=0.65)
    mat_glow = make_mat("house_glass_lamp", 0xFFE699, roughness=0.18, emissive_hex=0xFFAE38, emissive_strength=1.8, use_vcol=False)

    root = make_empty("lantern_botw", loc=(0, 0, 0))
    make_lathe("lbase", [(0, 0), (0.20, 0), (0.16, 0.24), (0, 0.26)], segs=8, mat=mat_stone, parent=root, smooth=False)
    make_box("lpost", size=(0.13, 0.13, 2.25), mat=mat_wood, loc=(0, 0, 1.22), parent=root, bevel=0.018)
    make_box("larm", size=(0.10, 0.70, 0.10), mat=mat_wood, loc=(0, -0.30, 2.26), parent=root, bevel=0.015)
    make_box("lbrace", size=(0.08, 0.48, 0.08), mat=mat_wood, loc=(0, -0.20, 2.04), rot=(-0.78, 0, 0), parent=root, bevel=0.012)
    # Schmiedeeisen-Laterne
    make_box("lchain", size=(0.03, 0.03, 0.18), mat=mat_iron, loc=(0, -0.58, 2.15), parent=root, bevel=0.004)
    make_lathe("lhood", [(0, 2.08), (0.16, 1.98), (0.12, 1.95)], segs=6, mat=mat_iron, loc=(0, -0.58, 0), parent=root, smooth=False)
    make_lathe("lglass", [(0, 1.72), (0.095, 1.74), (0.115, 1.95), (0, 1.95)], segs=6, mat=mat_glow, loc=(0, -0.58, 0), parent=root, smooth=False)
    make_lathe("lfoot", [(0, 1.66), (0.10, 1.73), (0.07, 1.74)], segs=6, mat=mat_iron, loc=(0, -0.58, 0), parent=root, smooth=False)

    join_by_material()


def build_signpost():
    clear_scene()
    mat_stone = make_mat("rock_sign_base", 0x7A7C78, roughness=0.92)
    mat_wood = make_mat("wood_sign_post", 0x5E3C23, roughness=0.86)
    mat_plank = make_mat("wood_sign_board", 0x98683C, roughness=0.82)
    mat_iron = make_mat("metal_sign_nail", 0x303032, roughness=0.45, metallic=0.6)

    root = make_empty("signpost_botw", loc=(0, 0, 0))
    make_lathe("sbase", [(0, 0), (0.24, 0), (0.18, 0.22), (0, 0.24)], segs=7, mat=mat_stone, parent=root, smooth=False)
    make_box("spost", size=(0.15, 0.15, 1.75), mat=mat_wood, loc=(0, 0, 0.96), parent=root, bevel=0.02)
    make_box("scap", size=(0.21, 0.21, 0.08), mat=mat_wood, loc=(0, 0, 1.85), parent=root, bevel=0.02)

    # 2 abgeschrägte Pfeil-Schilder nach rechts & links
    for idx, (z, dir_x, rot_z) in enumerate(((1.52, 1, 0.18), (1.16, -1, -0.24))):
        bm = bmesh.new()
        # Pfeilbrett
        pts_2d = [(-0.42, -0.13), (0.28, -0.13), (0.48, 0.0), (0.28, 0.13), (-0.42, 0.13)]
        vf = [bm.verts.new((px * dir_x, -0.025, pz)) for px, pz in pts_2d]
        vb = [bm.verts.new((px * dir_x, 0.025, pz)) for px, pz in pts_2d]
        bm.faces.new(vf if dir_x > 0 else list(reversed(vf)))
        bm.faces.new(list(reversed(vb)) if dir_x > 0 else vb)
        for i in range(len(pts_2d)):
            j = (i + 1) % len(pts_2d)
            bm.faces.new((vf[i], vb[i], vb[j], vf[j]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        link_mesh(f"sboard_{idx}", bm, mat_plank, loc=(dir_x * 0.12, -0.09, z), rot=(0, 0, rot_z), parent=root, smooth=False, bevel=0.012)
        make_sphere(f"snail_{idx}", radius=0.022, segs=8, rings=6, mat=mat_iron, loc=(0, -0.12, z), parent=root)

    join_by_material()


def main():
    root_dir = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
    preview_dir = os.environ.get("PREVIEW_DIR", "")

    specs = [
        ("stall_botw", build_stall, (0, 0, 1.15), 4.6, 1.55),
        ("chest_botw", build_chest, (0, 0, 0.36), 2.1, 0.72),
        ("rock_botw", build_rock, (0, 0, 0.45), 3.2, 1.05),
        ("campfire_botw", build_campfire, (0, 0, 0.45), 2.8, 1.10),
        ("lantern_botw", build_lantern, (0, 0, 1.20), 4.2, 1.50),
        ("signpost_botw", build_signpost, (0, 0, 1.05), 3.6, 1.35),
    ]
    for name, fn, tgt, dist, h in specs:
        fn()
        export_glb(os.path.join(root_dir, "public", "models", f"{name}.glb"))
        if preview_dir:
            render_turntable(preview_dir, name, target=tgt, dist=dist, height=h, angles_deg=(-30,))


if __name__ == "__main__":
    main()
