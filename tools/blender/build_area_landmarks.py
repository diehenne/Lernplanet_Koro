"""Baut 5 liebevolle 3D-Wahrzeichen für die äußeren Lernbereiche in Blender 4.3:
  - area_english.glb  (Klassische rote britische Telefonzelle)
  - area_german.glb   (Bücherstapel mit Gold-Lesezeichen & Riesen-Bleistift)
  - area_general.glb  (Antiker Holz- & Messing-Globus mit Kontinenten)
  - area_sudoku.glb   (Behauener Steinsockel mit edlem Zahlen-Gitter-Würfel)
  - area_puzzle.glb   (Kannelierte Marmorsäule mit goldenem Fragezeichen)
"""

import math
import os
import sys
import bpy
import bmesh

sys.path.insert(0, os.path.dirname(__file__))
from common import (
    clear_scene,
    make_mat,
    make_box,
    make_sphere,
    make_lathe,
    make_tube,
    join_by_material,
    export_glb,
    render_turntable,
)

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT_MODELS = os.path.join(ROOT, "public", "models")
OUT_PREVIEWS = os.path.join(ROOT, "tools", "blender", "previews")


def build_area_english():
    """Klassische rote britische Telefonzelle (K6-Stil) mit Sprossenfenstern & Kuppeldach."""
    clear_scene()
    mat_red = make_mat("paint_red", 0xc92828, roughness=0.42, metallic=0.12)
    mat_dark = make_mat("metal_base", 0x2c2e33, roughness=0.55, metallic=0.45)
    mat_glass = make_mat("glass_booth", 0xcceeff, roughness=0.16, emissive_hex=0x9fd8ff, emissive_strength=0.45)
    mat_gold = make_mat("metal_gold", 0xe5b842, roughness=0.32, metallic=0.72)

    # Dunkler Steinsockel
    make_box("base", (1.26, 1.26, 0.16), mat=mat_dark, loc=(0, 0, 0.08), bevel=0.03)
    # Hauptkörper
    make_box("lower_body", (1.10, 1.10, 0.45), mat=mat_red, loc=(0, 0, 0.38), bevel=0.03)
    # 4 Eckpfeiler
    for sx in (-0.48, 0.48):
        for sy in (-0.48, 0.48):
            make_box(f"post_{sx}_{sy}", (0.16, 0.16, 1.72), mat=mat_red, loc=(sx, sy, 1.44), bevel=0.025)
    # Innerer Glas-Kern + Sprossenkreuz an allen 4 Seiten
    make_box("glass_core", (0.94, 0.94, 1.56), mat=mat_glass, loc=(0, 0, 1.40), bevel=0.02)
    for z in (0.98, 1.40, 1.82):
        make_box(f"bar_h_{z}", (1.02, 1.02, 0.045), mat=mat_red, loc=(0, 0, z), bevel=0.008)
    for off in (-0.18, 0.18):
        make_box(f"bar_vx_{off}", (0.04, 1.02, 1.56), mat=mat_red, loc=(off, 0, 1.40), bevel=0.008)
        make_box(f"bar_vy_{off}", (1.02, 0.04, 1.56), mat=mat_red, loc=(0, off, 1.40), bevel=0.008)
    # Oberer Kranz + Schildband + geschwungenes Kuppeldach
    make_box("cornice", (1.18, 1.18, 0.18), mat=mat_red, loc=(0, 0, 2.34), bevel=0.03)
    make_box("sign_band", (1.06, 1.06, 0.14), mat=mat_glass, loc=(0, 0, 2.48), bevel=0.015)
    make_box("roof_rim", (1.22, 1.22, 0.10), mat=mat_red, loc=(0, 0, 2.60), bevel=0.025)
    make_sphere("dome", radius=0.58, scale=(1.0, 1.0, 0.42), segs=20, rings=12, mat=mat_red, loc=(0, 0, 2.64))
    # Kleine goldene Krone oben
    make_lathe("crown", [(0.11, 0.0), (0.14, 0.08), (0.09, 0.15), (0.0, 0.17)], segs=12, mat=mat_gold, loc=(0, 0, 2.86))

    join_by_material()
    export_glb(os.path.join(OUT_MODELS, "area_english.glb"))
    render_turntable(OUT_PREVIEWS, "area_english", target=(0, 0, 1.5), dist=5.4, height=2.1, angles_deg=(-30,))


def build_area_german():
    """Gestapelter Märchen-Bücher-Turm mit Lesezeichen & großem Holz-Bleistift."""
    clear_scene()
    mat_pages = make_mat("paper_cream", 0xf4ecd8, roughness=0.86)
    mat_red = make_mat("leather_red", 0xb83838, roughness=0.72)
    mat_blue = make_mat("leather_blue", 0x366aa8, roughness=0.72)
    mat_green = make_mat("leather_green", 0x3e8852, roughness=0.72)
    mat_gold = make_mat("metal_gold", 0xe2b242, roughness=0.38, metallic=0.6)
    mat_pencil = make_mat("wood_pencil", 0xeab83a, roughness=0.65)
    mat_tip = make_mat("wood_tip", 0xd8b282, roughness=0.75)
    mat_lead = make_mat("metal_lead", 0x2d3036, roughness=0.45)
    mat_eraser = make_mat("rubber_pink", 0xe87b8e, roughness=0.78)

    books = [
        (1.68, 1.22, 0.34, 0.0, 0.0, 0.17, 0.18, mat_red),
        (1.52, 1.12, 0.32, 0.06, -0.04, 0.50, -0.25, mat_blue),
        (1.38, 1.04, 0.30, -0.05, 0.05, 0.81, 0.32, mat_green),
        (1.22, 0.94, 0.28, 0.02, 0.0, 1.10, -0.12, mat_red),
    ]
    for i, (w, d, h, x, y, z, rz, mat) in enumerate(books):
        # Seitenblock
        make_box(f"pages_{i}", (w - 0.10, d - 0.08, h - 0.07), mat=mat_pages, loc=(x, y, z), rot=(0, 0, rz), bevel=0.015)
        # Buchdeckel unten, oben & Rücken
        make_box(f"cov_b_{i}", (w, d, 0.055), mat=mat, loc=(x, y, z - h * 0.44), rot=(0, 0, rz), bevel=0.018)
        make_box(f"cov_t_{i}", (w, d, 0.055), mat=mat, loc=(x, y, z + h * 0.44), rot=(0, 0, rz), bevel=0.018)
        ca, sa = math.cos(rz), math.sin(rz)
        sx = x - ca * (w * 0.48)
        sy = y - sa * (w * 0.48)
        make_box(f"spine_{i}", (0.09, d, h), mat=mat, loc=(sx, sy, z), rot=(0, 0, rz), bevel=0.02)
        # Gold-Zierstreifen auf dem Rücken
        make_box(f"gilt_{i}", (0.105, d * 0.72, 0.045), mat=mat_gold, loc=(sx, sy, z), rot=(0, 0, rz), bevel=0.008)

    # Großer schräger Bleistift oben auf dem Stapel
    px, py, pz = 0.14, 0.04, 1.82
    rot_p = (0.18, 0.32, 0.2)
    make_lathe("p_body", [(0.095, -0.58), (0.095, 0.42)], segs=6, mat=mat_pencil, loc=(px, py, pz), rot=rot_p, smooth=False)
    make_lathe("p_cone", [(0.095, 0.42), (0.032, 0.68)], segs=6, mat=mat_tip, loc=(px, py, pz), rot=rot_p, smooth=True)
    make_lathe("p_lead", [(0.032, 0.68), (0.0, 0.79)], segs=6, mat=mat_lead, loc=(px, py, pz), rot=rot_p, smooth=True)
    make_lathe("p_ferrule", [(0.098, -0.58), (0.098, -0.70)], segs=12, mat=mat_gold, loc=(px, py, pz), rot=rot_p, smooth=True)
    make_lathe("p_eraser", [(0.092, -0.70), (0.088, -0.84), (0.0, -0.86)], segs=12, mat=mat_eraser, loc=(px, py, pz), rot=rot_p, smooth=True)

    join_by_material()
    export_glb(os.path.join(OUT_MODELS, "area_german.glb"))
    render_turntable(OUT_PREVIEWS, "area_german", target=(0, 0, 1.1), dist=4.6, height=1.9, angles_deg=(-30,))


def build_area_general():
    """Antiker Holz- & Messing-Globus mit geformten Kontinenten."""
    clear_scene()
    mat_wood = make_mat("wood_stand", 0x6d4525, roughness=0.68)
    mat_brass = make_mat("metal_brass", 0xd8a944, roughness=0.35, metallic=0.72)
    mat_ocean = make_mat("ocean_blue", 0x2e7ab8, roughness=0.38)
    mat_land = make_mat("land_green", 0x56a452, roughness=0.72)

    # Gedrechselter Holzfuß
    make_lathe(
        "stand",
        [(0.62, 0.0), (0.58, 0.14), (0.34, 0.26), (0.16, 0.42), (0.14, 0.85), (0.24, 0.96), (0.0, 0.98)],
        segs=20,
        mat=mat_wood,
        smooth=True,
    )
    # Geschwungener Messing-Meridianbügel
    arc_pts = []
    for i in range(15):
        a = -math.pi * 0.52 + (math.pi * 1.04) * (i / 14.0)
        arc_pts.append((math.cos(a) * 0.98, 0.0, 1.92 + math.sin(a) * 0.98))
    make_tube("meridian", arc_pts, [0.048] * len(arc_pts), segs=10, mat=mat_brass)
    # Achszapfen
    make_tube("axis", [(0, 0, 0.95), (0, 0, 2.90)], [0.032, 0.032], segs=8, mat=mat_brass)

    # Globus-Kugel + flach anliegende Relief-Kontinente (keine abstehenden Kugeln!)
    make_sphere("globe_sea", radius=0.84, segs=32, rings=20, mat=mat_ocean, loc=(0, 0, 1.92))
    continents = [
        (0.55, 0.35, 0.35, 0.44),
        (0.65, 0.22, 0.12, 0.36),
        (-0.52, 0.38, 0.25, 0.42),
        (-0.48, 0.20, -0.10, 0.34),
        (0.18, -0.62, 0.22, 0.46),
        (-0.42, -0.45, -0.35, 0.40),
        (0.50, -0.22, -0.42, 0.36),
        (-0.15, 0.58, -0.32, 0.38),
    ]
    for i, (cx, cy, cz, r_land) in enumerate(continents):
        l = math.sqrt(cx * cx + cy * cy + cz * cz)
        # Zentrum tief genug in der Kugel, damit der Kontinent nur ca. 3 cm sanft aus dem Ozean ragt
        d = 0.865 - r_land
        nx, ny, nz = cx / l * d, cy / l * d, cz / l * d
        make_sphere(f"land_{i}", radius=r_land, segs=16, rings=12, mat=mat_land, loc=(nx, ny, 1.92 + nz))

    join_by_material()
    export_glb(os.path.join(OUT_MODELS, "area_general.glb"))
    render_turntable(OUT_PREVIEWS, "area_general", target=(0, 0, 1.55), dist=5.0, height=2.1, angles_deg=(-28,))


def build_area_sudoku():
    """Behauener Steinsockel mit abgerundetem Zahlen-Gitter-Würfel."""
    clear_scene()
    mat_stone = make_mat("rock_sudoku", 0x8f88a4, roughness=0.86)
    mat_cube = make_mat("ceramic_violet", 0x6b52b0, roughness=0.45)
    mat_gold = make_mat("metal_gold", 0xf0c24b, roughness=0.35, metallic=0.62)
    mat_cream = make_mat("plaster_tile", 0xf6f0dc, roughness=0.65)

    # Gestufter Sockel
    make_box("base1", (1.76, 1.76, 0.28), mat=mat_stone, loc=(0, 0, 0.14), bevel=0.05)
    make_box("base2", (1.42, 1.42, 0.24), mat=mat_stone, loc=(0, 0, 0.40), bevel=0.04)

    # Schräg gesetzter Würfel + 3x3 Gold-Gitter & helle Kacheln auf allen 4 Seiten
    cz = 1.28
    make_box("cube_main", (1.22, 1.22, 1.22), mat=mat_cube, loc=(0, 0, cz), rot=(0, 0, 0.28), bevel=0.09)
    # 3x3 Relief-Gitter auf dem Würfel
    rz = 0.28
    ca, sa = math.cos(rz), math.sin(rz)
    for side in range(4):
        ang = rz + side * (math.pi * 0.5)
        fx, fy = math.cos(ang), math.sin(ang)
        rx, ry = -fy, fx
        for g in (-0.21, 0.21):
            make_box(
                f"grid_v_{side}_{g}",
                (0.04, 0.05, 1.04),
                mat=mat_gold,
                loc=(fx * 0.61 + rx * g, fy * 0.61 + ry * g, cz),
                rot=(0, 0, ang),
                bevel=0.008,
            )
            make_box(
                f"grid_h_{side}_{g}",
                (0.04, 1.04, 0.05),
                mat=mat_gold,
                loc=(fx * 0.61, fy * 0.61, cz + g),
                rot=(0, 0, ang),
                bevel=0.008,
            )
        # 2 helle Zahlen-Kacheln pro Seite
        for ox, oz in ((-0.38, 0.36), (0.38, -0.36)):
            make_box(
                f"tile_{side}_{ox}",
                (0.04, 0.28, 0.28),
                mat=mat_cream,
                loc=(fx * 0.61 + rx * ox, fy * 0.61 + ry * ox, cz + oz),
                rot=(0, 0, ang),
                bevel=0.015,
            )

    join_by_material()
    export_glb(os.path.join(OUT_MODELS, "area_sudoku.glb"))
    render_turntable(OUT_PREVIEWS, "area_sudoku", target=(0, 0, 1.15), dist=4.6, height=1.9, angles_deg=(-25,))


def build_area_puzzle():
    """Antike Marmorsäule mit goldenem Fragezeichen-Emblem obenauf."""
    clear_scene()
    mat_marble = make_mat("rock_marble", 0xe0d2c0, roughness=0.74)
    mat_terra = make_mat("rock_terra", 0xc07264, roughness=0.82)
    mat_gold = make_mat("metal_gold", 0xf0be3e, roughness=0.28, metallic=0.72, emissive_hex=0xd99b26, emissive_strength=0.35)

    # Basis & Säulenschaft
    make_box("plinth", (1.42, 1.42, 0.28), mat=mat_terra, loc=(0, 0, 0.14), bevel=0.04)
    make_lathe(
        "column",
        [(0.58, 0.28), (0.50, 0.44), (0.44, 0.56), (0.39, 1.88), (0.48, 2.02), (0.62, 2.18), (0.0, 2.22)],
        segs=16,
        mat=mat_marble,
        smooth=True,
    )
    make_box("abacus", (1.28, 1.28, 0.18), mat=mat_terra, loc=(0, 0, 2.26), bevel=0.03)

    # Großes geschwungenes goldenes Fragezeichen obenauf!
    q_pts = [
        (-0.26, 0, 3.22),
        (-0.22, 0, 3.46),
        (0.0, 0, 3.58),
        (0.24, 0, 3.48),
        (0.28, 0, 3.26),
        (0.14, 0, 3.06),
        (0.0, 0, 2.94),
        (0.0, 0, 2.78),
    ]
    make_tube("q_hook", q_pts, [0.095] * len(q_pts), segs=12, mat=mat_gold)
    make_sphere("q_dot", radius=0.11, segs=14, rings=10, mat=mat_gold, loc=(0, 0, 2.54))

    join_by_material()
    export_glb(os.path.join(OUT_MODELS, "area_puzzle.glb"))
    render_turntable(OUT_PREVIEWS, "area_puzzle", target=(0, 0, 1.9), dist=6.0, height=2.4, angles_deg=(-25,))


if __name__ == "__main__":
    os.makedirs(OUT_PREVIEWS, exist_ok=True)
    build_area_english()
    build_area_german()
    build_area_general()
    build_area_sudoku()
    build_area_puzzle()
    print("ALL 5 AREA LANDMARK MODELS BUILT SUCCESSFULLY")
