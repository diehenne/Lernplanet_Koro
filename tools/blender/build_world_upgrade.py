"""Baut 6 hochwertige BotW-/Ghibli-Welt- & Werkzeug-Modelle in Blender 4.3:
  - shrine_tablet.glb  (Antiker BotW-Rechenstein-Schrein mit leuchtender Rune)
  - portal_gate.glb    (Monumentales antikes Runen-Weltportal)
  - fountain_botw.glb  (Malerischer Dorf-Steinbrunnen für den Marktplatz)
  - cactus_botw.glb    (Organischer gerippter Wüsten-Kaktus mit Blüte)
  - swamp_tree.glb     (Knorriger Sumpfbaum mit Luftwurzeln & hängendem Moos)
  - bow_botw.glb       (Handgeschnitzter hylianischer Recurve-Bogen)
"""

import math
import os
import sys
import random
import bpy
import bmesh
from mathutils import Vector

sys.path.insert(0, os.path.dirname(__file__))
from common import (
    clear_scene,
    make_mat,
    make_box,
    make_sphere,
    make_lathe,
    make_tube,
    link_mesh,
    join_by_material,
    export_glb,
    render_turntable,
)

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT_MODELS = os.path.join(ROOT, "public", "models")
OUT_PREVIEWS = os.path.join(ROOT, "tools", "blender", "previews")


def build_shrine_tablet():
    """Antiker BotW-Rechenstein-Schrein mit bemoostem Sockel und leuchtender Shiekah-Rune."""
    clear_scene()
    mat_stone = make_mat("rock_shrine", 0x8f8c82, roughness=0.88)
    mat_dark = make_mat("rock_dark", 0x62605a, roughness=0.92)
    mat_moss = make_mat("moss_shrine", 0x4f7a3c, roughness=0.90)
    mat_rune = make_mat("glass_rune", 0x5be8ff, roughness=0.18, emissive_hex=0x38d8ff, emissive_strength=2.8)

    # Gestufter Steinsockel
    make_box("base_low", (2.15, 0.95, 0.28), mat=mat_dark, loc=(0, 0, 0.14), bevel=0.05)
    make_box("base_mid", (1.82, 0.76, 0.24), mat=mat_stone, loc=(0, 0, 0.39), bevel=0.04)

    # Haupt-Stele (leicht nach oben verjüngt + gewölbte Krone)
    make_box("stele_main", (1.42, 0.44, 1.72), mat=mat_stone, loc=(0, 0, 1.32), bevel=0.06)
    make_box("stele_inner", (1.06, 0.48, 1.38), mat=mat_dark, loc=(0, 0, 1.30), bevel=0.03)
    # Seitliche Relief-Pfeiler
    for sx in (-0.72, 0.72):
        make_box(f"pillar_{sx}", (0.24, 0.56, 1.82), mat=mat_dark, loc=(sx, 0, 1.35), bevel=0.04)
    # Geschwungener Steinbogen / Kopfstück oben
    make_box("crown_low", (1.68, 0.58, 0.24), mat=mat_stone, loc=(0, 0, 2.26), bevel=0.045)
    make_box("crown_top", (1.12, 0.48, 0.22), mat=mat_dark, loc=(0, 0, 2.46), bevel=0.04)

    # Moospolster auf Sockel & Krone
    make_box("moss_a", (0.58, 0.46, 0.10), mat=mat_moss, loc=(-0.56, 0.18, 0.54), rot=(0.06, 0.12, 0.25), bevel=0.04)
    make_box("moss_b", (0.64, 0.42, 0.10), mat=mat_moss, loc=(0.45, -0.04, 2.40), rot=(-0.05, -0.08, -0.18), bevel=0.04)

    # Leuchtende Shiekah-Runen-Scheibe + inneres Dreieck/Auge auf Vorder- und Rückseite
    for sy in (-0.25, 0.25):
        ring_pts = []
        n = 20
        for i in range(n + 1):
            a = (i / n) * math.tau
            ring_pts.append((math.cos(a) * 0.34, sy, 1.36 + math.sin(a) * 0.34))
        make_tube(f"rune_ring_{sy}", ring_pts, [0.038] * len(ring_pts), segs=8, cap_ends=False, mat=mat_rune)
        # Innerer Kristall-Kern
        make_box(f"rune_core_{sy}", (0.18, 0.06, 0.18), mat=mat_rune, loc=(0, sy, 1.36), rot=(0, math.pi * 0.25, 0), bevel=0.02)
        # Kleine Runen-Striche darunter
        for lx in (-0.28, 0.0, 0.28):
            make_box(f"rune_bar_{sy}_{lx}", (0.16, 0.05, 0.045), mat=mat_rune, loc=(lx, sy, 0.84), bevel=0.01)

    join_by_material()
    export_glb(os.path.join(OUT_MODELS, "shrine_tablet.glb"))
    render_turntable(OUT_PREVIEWS, "shrine_tablet", target=(0, 0, 1.3), dist=4.6, height=1.8, angles_deg=(-28,))


def build_portal_gate():
    """Monumentales antikes Runen-Weltportal (freie Durchgangsbreite 2.5m, Höhe 4.2m)."""
    clear_scene()
    mat_stone = make_mat("rock_portal", 0x8a8694, roughness=0.86)
    mat_dark = make_mat("rock_dark", 0x5c5968, roughness=0.90)
    mat_moss = make_mat("moss_portal", 0x4d7c46, roughness=0.90)
    mat_crystal = make_mat("glass_portal", 0xb874ff, roughness=0.16, emissive_hex=0xa855ff, emissive_strength=2.9)

    for side in (-1, 1):
        px = side * 1.68
        # Gestufte Obelisk-Basis
        make_box(f"pbase_{side}", (1.16, 1.16, 0.38), mat=mat_dark, loc=(px, 0, 0.19), bevel=0.05)
        make_box(f"pbase2_{side}", (0.94, 0.94, 0.34), mat=mat_stone, loc=(px, 0, 0.54), bevel=0.04)
        # Säule in 4 behauenen Segmenten
        for i in range(4):
            w = 0.78 - i * 0.04
            make_box(
                f"pcol_{side}_{i}",
                (w, w, 0.68),
                mat=mat_stone if i % 2 == 0 else mat_dark,
                loc=(px, 0, 1.02 + i * 0.66),
                bevel=0.04,
            )
        # Kapitell
        make_box(f"pcap_{side}", (1.02, 1.02, 0.28), mat=mat_stone, loc=(px, 0, 3.44), bevel=0.045)
        # Leuchtender Runen-Kristall auf jedem Pfeiler + Runenstreifen vorn
        make_lathe(
            f"crys_{side}",
            [(0.0, 0.0), (0.16, 0.22), (0.12, 0.48), (0.0, 0.68)],
            segs=6,
            mat=mat_crystal,
            loc=(px, 0, 3.56),
            smooth=False,
        )
        make_box(f"rune_strip_{side}", (0.10, 0.80, 1.65), mat=mat_crystal, loc=(px, 0, 1.95), bevel=0.015)

    # Gewölbter Stein-Sturz über dem Portal
    for i in range(7):
        t = i / 6.0
        ang = math.pi * (0.12 + 0.76 * t)
        ax = math.cos(ang) * 1.72
        az = 3.25 + math.sin(ang) * 0.95
        is_key = i == 3
        make_box(
            f"lintel_{i}",
            (0.58 if is_key else 0.52, 0.86 if is_key else 0.74, 0.66 if is_key else 0.52),
            mat=mat_stone if i % 2 == 0 else mat_dark,
            loc=(ax, 0, az),
            rot=(0, -(ang - math.pi * 0.5), 0),
            bevel=0.04,
        )
    # Leuchtender Schlussstein-Kristall oben in der Mitte
    make_box("key_rune", (0.24, 0.92, 0.24), mat=mat_crystal, loc=(0, 0, 4.22), rot=(0, math.pi * 0.25, 0), bevel=0.02)
    make_box("moss_l", (0.58, 0.45, 0.10), mat=mat_moss, loc=(-1.62, 0.25, 0.74), rot=(0.05, 0.1, 0.3), bevel=0.04)
    make_box("moss_r", (0.52, 0.42, 0.10), mat=mat_moss, loc=(1.70, -0.22, 0.74), rot=(-0.05, -0.1, -0.2), bevel=0.04)

    join_by_material()
    export_glb(os.path.join(OUT_MODELS, "portal_gate.glb"))
    render_turntable(OUT_PREVIEWS, "portal_gate", target=(0, 0, 2.2), dist=7.6, height=3.1, angles_deg=(-28,))


def build_fountain_botw():
    """Malerischer Dorf-Steinbrunnen mit achteckigem Becken, Mittelsäule, Überlaufschale & Wasserspeiern."""
    clear_scene()
    mat_stone = make_mat("rock_fountain", 0x9b968a, roughness=0.84)
    mat_dark = make_mat("rock_dark", 0x76726a, roughness=0.90)
    mat_bronze = make_mat("metal_bronze", 0x5c7260, roughness=0.42, metallic=0.65)
    mat_moss = make_mat("moss_fountain", 0x558445, roughness=0.90)

    # Achteckiger Sockelring + Beckenwand (Außenradius 1.48m, Innenradius 1.16m, Höhe 0.68m)
    make_lathe(
        "basin_floor",
        [(1.56, 0.0), (1.52, 0.16), (1.42, 0.20), (0.0, 0.20)],
        segs=8,
        mat=mat_dark,
        smooth=False,
    )
    # 8 behauene Randsteine rund um das Becken
    n_seg = 8
    rim_r = 1.30
    for i in range(n_seg):
        a = (i + 0.5) * (math.tau / n_seg)
        seg_w = 2.0 * rim_r * math.tan(math.pi / n_seg) + 0.08
        make_box(
            f"rim_wall_{i}",
            (seg_w, 0.32, 0.56),
            mat=mat_stone if i % 2 == 0 else mat_dark,
            loc=(math.cos(a) * rim_r, math.sin(a) * rim_r, 0.44),
            rot=(0, 0, a + math.pi * 0.5),
            bevel=0.035,
        )
        make_box(
            f"rim_cap_{i}",
            (seg_w + 0.04, 0.40, 0.12),
            mat=mat_stone,
            loc=(math.cos(a) * rim_r, math.sin(a) * rim_r, 0.74),
            rot=(0, 0, a + math.pi * 0.5),
            bevel=0.03,
        )

    # Zentrale kunstvolle Brunnensäule + obere Überlaufschale
    make_lathe(
        "center_column",
        [
            (0.46, 0.18),
            (0.42, 0.38),
            (0.26, 0.58),
            (0.22, 1.18),
            (0.32, 1.32),
            (0.68, 1.42),
            (0.72, 1.54),
            (0.62, 1.56),
            (0.48, 1.44),
            (0.22, 1.44),
            (0.18, 1.78),
            (0.26, 1.92),
            (0.14, 2.10),
            (0.0, 2.18),
        ],
        segs=16,
        mat=mat_stone,
        smooth=True,
    )

    # 4 Bronze-Wasserspeier an der oberen Schale
    for i in range(4):
        a = (i / 4.0) * math.tau + math.pi * 0.25
        make_tube(
            f"spout_{i}",
            [
                (math.cos(a) * 0.20, math.sin(a) * 0.20, 1.72),
                (math.cos(a) * 0.42, math.sin(a) * 0.42, 1.70),
                (math.cos(a) * 0.50, math.sin(a) * 0.50, 1.62),
            ],
            [0.055, 0.042, 0.032],
            segs=8,
            mat=mat_bronze,
        )
    # Kleiner Moos-Akzent am Fuß
    make_box("moss_base", (0.48, 0.36, 0.10), mat=mat_moss, loc=(1.32, 0.52, 0.16), rot=(0.05, 0.08, 0.5), bevel=0.04)

    join_by_material()
    export_glb(os.path.join(OUT_MODELS, "fountain_botw.glb"))
    render_turntable(OUT_PREVIEWS, "fountain_botw", target=(0, 0, 1.0), dist=5.4, height=2.4, angles_deg=(-30,))


def build_cactus_botw():
    """Organischer gerippter Saguaro-Kaktus mit geschwungenen Armen & Blüte."""
    clear_scene()
    mat_green = make_mat("cactus_green", 0x4d9254, roughness=0.78)
    mat_bloom = make_mat("flower_pink", 0xf25b8c, roughness=0.60)
    mat_center = make_mat("flower_gold", 0xffd24d, roughness=0.55)
    mat_rock = make_mat("rock_desert", 0xc89862, roughness=0.90)

    def make_ribbed_column(name: str, pts, radii, ribs=8, segs=16):
        bm = bmesh.new()
        vec_pts = [Vector(p) for p in pts]
        rings = []
        prev_n = Vector((1, 0, 0))
        for idx, p in enumerate(vec_pts):
            if idx == 0:
                tangent = (vec_pts[1] - vec_pts[0]).normalized()
            elif idx == len(vec_pts) - 1:
                tangent = (vec_pts[-1] - vec_pts[-2]).normalized()
            else:
                tangent = (vec_pts[idx + 1] - vec_pts[idx - 1]).normalized()
            if abs(tangent.dot(prev_n)) > 0.92:
                prev_n = Vector((0, 1, 0)) if abs(tangent.y) < 0.8 else Vector((0, 0, 1))
            n = (prev_n - tangent * prev_n.dot(tangent)).normalized()
            b = tangent.cross(n).normalized()
            prev_n = n
            rad = radii[idx]
            ring = []
            for i in range(segs):
                a = (i / segs) * math.tau
                flute = 1.0 + 0.095 * math.cos(a * ribs)
                ring.append(bm.verts.new(p + (n * math.cos(a) + b * math.sin(a)) * (rad * flute)))
            rings.append(ring)
        for k in range(len(rings) - 1):
            r0, r1 = rings[k], rings[k + 1]
            for i in range(segs):
                j = (i + 1) % segs
                bm.faces.new((r0[i], r0[j], r1[j], r1[i]))
        # Runde Kappe oben (weich gerundet mit Zwischenring) & Boden unten
        dir_top = (vec_pts[-1] - vec_pts[-2]).normalized()
        n_last = (prev_n - dir_top * prev_n.dot(dir_top)).normalized()
        b_last = dir_top.cross(n_last).normalized()
        cap_ring = []
        for i in range(segs):
            a = (i / segs) * math.tau
            flute = 1.0 + 0.05 * math.cos(a * ribs)
            cap_ring.append(bm.verts.new(vec_pts[-1] + dir_top * (radii[-1] * 0.42) + (n_last * math.cos(a) + b_last * math.sin(a)) * (radii[-1] * 0.62 * flute)))
        top_c = bm.verts.new(vec_pts[-1] + dir_top * (radii[-1] * 0.68))
        bot_c = bm.verts.new(vec_pts[0])
        for i in range(segs):
            j = (i + 1) % segs
            bm.faces.new((rings[-1][i], rings[-1][j], cap_ring[j], cap_ring[i]))
            bm.faces.new((cap_ring[i], cap_ring[j], top_c))
            bm.faces.new((rings[0][j], rings[0][i], bot_c))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        return link_mesh(name, bm, mat_green, smooth=True)

    # Hauptstamm
    make_ribbed_column(
        "cactus_trunk",
        [(0, 0, 0.0), (0, 0, 0.55), (0.02, 0.01, 1.25), (-0.01, 0.02, 1.95), (0, 0, 2.38)],
        [0.30, 0.29, 0.28, 0.26, 0.21],
    )
    # Rechter Arm
    make_ribbed_column(
        "cactus_arm_r",
        [(0.16, 0, 1.05), (0.48, 0.02, 1.04), (0.64, 0.03, 1.22), (0.66, 0.02, 1.62), (0.65, 0.01, 1.92)],
        [0.18, 0.16, 0.17, 0.16, 0.13],
        ribs=7,
    )
    # Linker Arm (etwas höher)
    make_ribbed_column(
        "cactus_arm_l",
        [(-0.16, 0.02, 1.32), (-0.45, -0.02, 1.30), (-0.58, -0.04, 1.48), (-0.59, -0.04, 1.88), (-0.58, -0.03, 2.12)],
        [0.16, 0.15, 0.15, 0.14, 0.11],
        ribs=7,
    )

    # Leuchtende Kaktusblüte auf der Spitze (6 Blütenblätter + goldener Kern)
    for i in range(6):
        a = (i / 6.0) * math.tau
        make_sphere(
            f"petal_{i}",
            radius=0.085,
            scale=(1.2, 0.75, 0.55),
            segs=10,
            rings=8,
            mat=mat_bloom,
            loc=(math.cos(a) * 0.11, math.sin(a) * 0.11, 2.55),
            rot=(0, -0.35, a),
        )
    make_sphere("bloom_core", radius=0.075, segs=10, rings=8, mat=mat_center, loc=(0, 0, 2.57))

    # Kleine Wüstensteine am Fuß
    make_sphere("base_rock_a", radius=0.22, scale=(1.2, 0.9, 0.55), segs=10, rings=8, mat=mat_rock, loc=(0.38, 0.24, 0.09))
    make_sphere("base_rock_b", radius=0.16, scale=(1.1, 0.85, 0.6), segs=10, rings=8, mat=mat_rock, loc=(-0.34, -0.22, 0.07))

    join_by_material()
    export_glb(os.path.join(OUT_MODELS, "cactus_botw.glb"))
    render_turntable(OUT_PREVIEWS, "cactus_botw", target=(0, 0, 1.3), dist=4.6, height=1.8, angles_deg=(-28,))


def build_swamp_tree():
    """Knorriger Ghibli-/BotW-Sumpfbaum mit geschwungenen Luftwurzeln & hängendem Moos."""
    clear_scene()
    mat_bark = make_mat("bark_swamp", 0x52453b, roughness=0.92)
    mat_moss = make_mat("moss_hang", 0x587d48, roughness=0.88, double_sided=True)

    # Geschwungener, knorriger Hauptstamm
    make_tube(
        "swamp_trunk",
        [
            (0.0, 0.0, 0.0),
            (0.08, -0.05, 0.85),
            (-0.10, 0.08, 1.75),
            (-0.04, 0.14, 2.55),
            (0.12, 0.05, 3.25),
        ],
        [0.42, 0.32, 0.25, 0.20, 0.12],
        segs=12,
        mat=mat_bark,
    )

    # 5 kräftige, gewölbte Stelz-/Luftwurzeln
    for i in range(5):
        a = (i / 5.0) * math.tau + 0.35
        ca, sa = math.cos(a), math.sin(a)
        make_tube(
            f"root_{i}",
            [
                (ca * 0.22, sa * 0.22, 0.72),
                (ca * 0.56, sa * 0.56, 0.45),
                (ca * 0.92, sa * 0.92, 0.16),
                (ca * 1.15, sa * 1.15, 0.0),
            ],
            [0.14, 0.12, 0.08, 0.04],
            segs=8,
            mat=mat_bark,
        )

    # 4 weit ausladende knorrige Äste + weiche Ghibli-Weiden- & Moos-Polster
    branches = [
        [(-0.04, 0.12, 2.45), (0.65, 0.45, 2.85), (1.32, 0.62, 2.75), (1.72, 0.68, 2.45)],
        [(-0.08, 0.08, 2.25), (-0.75, 0.38, 2.68), (-1.40, 0.55, 2.60), (-1.78, 0.52, 2.32)],
        [(0.04, 0.06, 2.75), (0.32, -0.78, 3.15), (0.58, -1.35, 3.05), (0.72, -1.68, 2.72)],
        [(0.08, 0.06, 3.15), (-0.28, -0.55, 3.65), (-0.65, -0.95, 3.82)],
    ]
    mat_canopy = make_mat("moss_canopy", 0x466d3e, roughness=0.88)
    rng = random.Random(707)
    for bidx, pts in enumerate(branches):
        rads = [0.15 - 0.035 * k for k in range(len(pts))]
        make_tube(f"branch_{bidx}", pts, rads, segs=8, mat=mat_bark)
        # Organische Moos-Kronen-Cluster & weiche hängende Weidenranken
        for pidx, p in enumerate(pts[1:]):
            # Weiches hängendes Laubpolster oben auf dem Ast
            make_sphere(
                f"canopy_{bidx}_{pidx}",
                radius=0.46 + rng.uniform(0.0, 0.22),
                scale=(1.25, 1.15, 0.68),
                segs=12,
                rings=9,
                mat=mat_canopy,
                loc=(p[0], p[1], p[2] + 0.18),
            )
            # Weiche, geschwungene Moos-Ranken (dünne organische Röhren statt steifer Dreiecke)
            for m_i in range(2):
                ox = p[0] + rng.uniform(-0.26, 0.26)
                oy = p[1] + rng.uniform(-0.26, 0.26)
                oz = p[2] + 0.02
                hlen = 0.55 + rng.uniform(0.0, 0.50)
                sway_x = rng.uniform(-0.10, 0.10)
                sway_y = rng.uniform(-0.10, 0.10)
                make_tube(
                    f"vine_{bidx}_{pidx}_{m_i}",
                    [
                        (ox, oy, oz),
                        (ox + sway_x * 0.4, oy + sway_y * 0.4, oz - hlen * 0.38),
                        (ox + sway_x, oy + sway_y, oz - hlen * 0.74),
                        (ox + sway_x * 0.7, oy + sway_y * 0.7, oz - hlen),
                    ],
                    [0.055, 0.048, 0.032, 0.012],
                    segs=6,
                    mat=mat_moss,
                )

    join_by_material()
    export_glb(os.path.join(OUT_MODELS, "swamp_tree.glb"))
    render_turntable(OUT_PREVIEWS, "swamp_tree", target=(0, 0, 2.0), dist=7.6, height=2.9, angles_deg=(-30,))


def build_bow_botw():
    """Handgeschnitzter hylianischer Recurve-Bogen (Griff bei (0,0,0), zeigt nach +Y in Blender → -Z in Three.js)."""
    clear_scene()
    mat_wood = make_mat("wood_bow", 0x8b582c, roughness=0.68)
    mat_leather = make_mat("leather_grip", 0x4b2e1a, roughness=0.82)
    mat_horn = make_mat("wood_horn", 0xdccaa4, roughness=0.58)
    mat_string = make_mat("fabric_string", 0xf2ead6, roughness=0.75)

    # Geschmeidige Recurve-Wurfarme mit 15 Punkten (keine Knicke!)
    arm_pts = []
    arm_rads = []
    for i in range(15):
        u = (i / 14.0) * 2.0 - 1.0  # -1..+1
        au = abs(u)
        z = u * 0.52
        y = 0.045 - 0.26 * (au ** 1.65) + 0.025 * math.sin(au * math.pi)
        arm_pts.append((0.0, y, z))
        r_side = 0.025 - 0.013 * (au ** 1.4)
        r_depth = 0.021 - 0.010 * (au ** 1.4)
        arm_rads.append((r_side, r_depth))
    make_tube("bow_limbs", arm_pts, arm_rads, segs=10, mat=mat_wood)

    # Leder-Griffwicklung in der Mitte
    make_tube("grip_wrap", [(0, 0.043, -0.09), (0, 0.045, 0.0), (0, 0.043, 0.09)], [0.029, 0.031, 0.029], segs=10, mat=mat_leather)

    # Geschnitzte Horn-Bogenenden (Tips)
    for sz in (-1, 1):
        make_tube(
            f"tip_{sz}",
            [(0, -0.195, sz * 0.49), (0, -0.23, sz * 0.54)],
            [0.014, 0.008],
            segs=8,
            mat=mat_horn,
        )

    # Gespannte Bogensehne zwischen den beiden Enden
    make_tube("bow_string", [(0, -0.215, -0.515), (0, -0.215, 0.0), (0, -0.215, 0.515)], [0.0055, 0.0055, 0.0055], segs=6, mat=mat_string)

    join_by_material()
    export_glb(os.path.join(OUT_MODELS, "bow_botw.glb"))
    render_turntable(OUT_PREVIEWS, "bow_botw", target=(0, -0.05, 0.0), dist=2.0, height=0.25, angles_deg=(-68,))


if __name__ == "__main__":
    os.makedirs(OUT_PREVIEWS, exist_ok=True)
    build_shrine_tablet()
    build_portal_gate()
    build_fountain_botw()
    build_cactus_botw()
    build_swamp_tree()
    build_bow_botw()
    print("ALL 6 WORLD UPGRADE MODELS BUILT SUCCESSFULLY")
