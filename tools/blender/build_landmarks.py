"""Baut BotW-/Ghibli-Landmarks, Blatt-Gleitschirm, Baumstumpf & Holzscheit in Blender 4.3.

Exportiert nach public/models/:
  - ruin_arch.glb      (Verwitterter Stein-Ruinenbogen mit Moos)
  - bridge_wood.glb    (Rustikale gewölbte Holzbrücke mit Steinpfeilern)
  - tower_lookout.glb  (Ikonischer BotW-Aussichtsturm als Gleitschirm-Startpunkt)
  - stump_botw.glb     (Gefällter Eichen-Baumstumpf mit Wurzeln & Schnittfläche)
  - log_botw.glb       (Frisch geschlagener Holzstamm / Scheit)
  - glider_leaf.glb    (Korok-Blatt- & Stoff-Gleitschirm mit Holz-Haltegriff)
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


def build_ruin_arch():
    """Verwitterter antiker Stein-Ruinenbogen im Stil der Zitadelle der Zeit (BotW)."""
    clear_scene()
    rng = random.Random(301)

    mat_stone = make_mat("rock_ruin", 0x9c978b, roughness=0.88)
    mat_dark = make_mat("rock_dark", 0x767268, roughness=0.92)
    mat_moss = make_mat("moss_ruin", 0x567d42, roughness=0.90)

    # Basis-Steine & Säulen links/rechts (Durchgangsbreite ca. 3.4m, Gesamthöhe ca. 5.0m)
    for side in (-1, 1):
        px = side * 2.15
        # Sockelplatten
        make_box(f"plinth_a_{side}", (1.35, 1.25, 0.42), mat=mat_dark, loc=(px, 0, 0.21), bevel=0.05)
        make_box(f"plinth_b_{side}", (1.10, 1.05, 0.34), mat=mat_stone, loc=(px, 0, 0.58), bevel=0.04)

        # Gestapelte behauene Quader mit leichtem Versatz (verwittert)
        z = 0.75
        for i in range(5):
            h = 0.52 + rng.uniform(-0.04, 0.05)
            w = 0.88 + rng.uniform(-0.04, 0.04)
            d = 0.86 + rng.uniform(-0.04, 0.04)
            jx = rng.uniform(-0.03, 0.03)
            jy = rng.uniform(-0.03, 0.03)
            rz = rng.uniform(-0.04, 0.04)
            make_box(
                f"col_{side}_{i}",
                (w, d, h),
                mat=mat_stone if i % 2 == 0 else mat_dark,
                loc=(px + jx, jy, z + h * 0.5),
                rot=(0, 0, rz),
                bevel=0.045,
            )
            z += h - 0.01

        # Kapitell oben
        make_box(f"cap_{side}", (1.18, 1.12, 0.32), mat=mat_stone, loc=(px, 0, z + 0.14), bevel=0.04)
        # Moospolster auf dem Kapitell
        make_box(
            f"moss_cap_{side}",
            (0.75, 0.65, 0.12),
            mat=mat_moss,
            loc=(px + side * 0.15, 0.1, z + 0.31),
            rot=(0.05, -side * 0.08, 0.2),
            bevel=0.05,
        )

    # Geschwungener Keilstein-Bogen (9 Bogensteine)
    arch_center_z = 3.45
    arch_r = 2.08
    num_stones = 9
    for i in range(num_stones):
        t = i / (num_stones - 1)
        ang = math.pi * (0.07 + 0.86 * t)  # rechts nach links
        ax = math.cos(ang) * arch_r
        az = arch_center_z + math.sin(ang) * (arch_r * 0.78)
        is_key = i == num_stones // 2
        sw = 0.62 if is_key else 0.56
        sh = 0.78 if is_key else 0.64
        sd = 0.96 if is_key else 0.84
        make_box(
            f"arch_{i}",
            (sw, sd, sh),
            mat=mat_stone if i % 2 == 0 else mat_dark,
            loc=(ax, 0, az),
            rot=(0, -(ang - math.pi * 0.5), 0),
            bevel=0.045,
        )
        if i in (2, 4, 6):
            make_box(
                f"moss_arch_{i}",
                (0.42, 0.55, 0.11),
                mat=mat_moss,
                loc=(ax, 0.05, az + sh * 0.48),
                rot=(0, -(ang - math.pi * 0.5), 0.15),
                bevel=0.04,
            )

    # Ein paar gefallene bemooste Ruinensteine am Fuß
    debris = [
        (-2.95, 0.65, 0.22, (0.68, 0.52, 0.44), (0.08, -0.14, 0.45)),
        (2.85, -0.58, 0.19, (0.58, 0.48, 0.38), (-0.12, 0.10, -0.6)),
        (-1.45, -0.82, 0.14, (0.42, 0.36, 0.28), (0.15, 0.08, 0.8)),
    ]
    for idx, (dx, dy, dz, sz, rot) in enumerate(debris):
        make_box(f"debris_{idx}", sz, mat=mat_dark, loc=(dx, dy, dz), rot=rot, bevel=0.04)
        make_box(
            f"debris_moss_{idx}",
            (sz[0] * 0.75, sz[1] * 0.7, 0.09),
            mat=mat_moss,
            loc=(dx, dy, dz + sz[2] * 0.46),
            rot=rot,
            bevel=0.03,
        )

    join_by_material()
    export_glb(os.path.join(OUT_MODELS, "ruin_arch.glb"))
    render_turntable(OUT_PREVIEWS, "ruin_arch", target=(0, 0, 2.4), dist=9.0, height=3.8, angles_deg=(-32,))


def build_bridge_wood():
    """Rustikale gewölbte Holzbrücke mit Stein-Widerlagern und Seilgeländer."""
    clear_scene()

    mat_plank = make_mat("wood_planks", 0x9b6d43, roughness=0.80)
    mat_beam = make_mat("wood_beams", 0x6b4628, roughness=0.84)
    mat_stone = make_mat("rock_bridge", 0x8d887e, roughness=0.90)
    mat_rope = make_mat("fabric_rope", 0xc8b282, roughness=0.88)

    span = 7.6  # X von -3.8 bis +3.8
    half = span * 0.5
    width = 2.6

    def arch_z(x: float) -> float:
        u = x / half  # -1..1
        return max(0.0, (1.0 - u * u) * 0.62) + 0.14

    def arch_slope(x: float) -> float:
        # dz/dx = -2*0.62*x / half^2
        return math.atan2(-2.0 * 0.62 * x / (half * half), 1.0)

    # Stein-Widerlager an beiden Enden
    for side in (-1, 1):
        ax = side * (half + 0.35)
        make_box(f"abut_{side}", (1.15, width + 0.7, 0.9), mat=mat_stone, loc=(ax, 0, -0.18), bevel=0.06)
        for sy in (-1, 1):
            make_box(
                f"bollard_{side}_{sy}",
                (0.46, 0.46, 1.15),
                mat=mat_stone,
                loc=(side * (half + 0.05), sy * (width * 0.5 + 0.14), 0.42),
                bevel=0.05,
            )

    # Zwei geschwungene Haupt-Tragbalken unter den Planken
    for sy in (-1, 1):
        pts = []
        rads = []
        for i in range(15):
            x = -half + (span * i / 14.0)
            pts.append((x, sy * (width * 0.36), arch_z(x) - 0.14))
            rads.append((0.12, 0.15))
        make_tube(f"beam_{sy}", pts, rads, segs=8, mat=mat_beam)

    # Holzplanken quer über den Bogen
    n_planks = 20
    rng = random.Random(402)
    for i in range(n_planks):
        t = (i + 0.5) / n_planks
        x = -half + span * t
        z = arch_z(x)
        slope = arch_slope(x)
        pw = (span / n_planks) * 0.86
        make_box(
            f"plank_{i}",
            (pw, width + rng.uniform(-0.08, 0.08), 0.11),
            mat=mat_plank,
            loc=(x, rng.uniform(-0.02, 0.02), z),
            rot=(0, -slope, rng.uniform(-0.015, 0.015)),
            bevel=0.018,
        )

    # Pfosten & geschwungene Handläufe / Seile links & rechts
    post_xs = [-2.6, -1.3, 0.0, 1.3, 2.6]
    for sy in (-1, 1):
        py = sy * (width * 0.5 + 0.04)
        rail_top = []
        rail_mid = []
        for idx, px in enumerate(post_xs):
            pz = arch_z(px)
            make_box(
                f"post_{sy}_{idx}",
                (0.16, 0.16, 1.12),
                mat=mat_beam,
                loc=(px, py, pz + 0.48),
                rot=(sy * 0.04, 0, 0),
                bevel=0.025,
            )
            rail_top.append((px, py, pz + 0.96))
            rail_mid.append((px, py, pz + 0.52))
        # Verbindung zu den Endpfeilern
        rail_top.insert(0, (-half, py, arch_z(-half) + 0.82))
        rail_top.append((half, py, arch_z(half) + 0.82))
        rail_mid.insert(0, (-half, py, arch_z(-half) + 0.45))
        rail_mid.append((half, py, arch_z(half) + 0.45))
        make_tube(f"rail_top_{sy}", rail_top, [0.065] * len(rail_top), segs=8, mat=mat_beam)
        make_tube(f"rail_rope_{sy}", rail_mid, [0.036] * len(rail_mid), segs=7, mat=mat_rope)

    join_by_material()
    export_glb(os.path.join(OUT_MODELS, "bridge_wood.glb"))
    render_turntable(OUT_PREVIEWS, "bridge_wood", target=(0, 0, 0.7), dist=8.8, height=3.6, angles_deg=(-35,))


def build_tower_lookout():
    """Ikonischer BotW-Aussichtsturm (Holz + Steinsockel + Plattform auf 3.6m + Banner + Dach)."""
    clear_scene()

    mat_stone = make_mat("rock_tower", 0x8e897f, roughness=0.90)
    mat_beam = make_mat("wood_beams", 0x6a4425, roughness=0.84)
    mat_plank = make_mat("wood_planks", 0xa17244, roughness=0.80)
    mat_roof = make_mat("roof_tower", 0x8f4332, roughness=0.78)
    mat_banner = make_mat("fabric_banner", 0x2f8fa4, roughness=0.82, double_sided=True)
    mat_metal = make_mat("metal_iron", 0x3b3e45, roughness=0.45, metallic=0.6)
    mat_glow = make_mat("glass_warm", 0xffd27a, roughness=0.25, emissive_hex=0xffb84d, emissive_strength=2.4)

    # Achteckiger / gestufter Steinsockel (z = 0..1.12)
    make_lathe(
        "stone_base",
        [
            (2.38, 0.0),
            (2.22, 0.55),
            (2.04, 1.05),
            (1.90, 1.12),
            (0.0, 1.12),
        ],
        segs=8,
        mat=mat_stone,
        smooth=False,
    )

    # 4 schräg nach oben zusammenlaufende Eckbalken fest im Sockel verankert bis Plattform (z = 3.6) & Dach (z = 5.65)
    plat_z = 3.6
    roof_z = 5.65
    b_off = 1.38
    t_off = 1.12
    for sx in (-1, 1):
        for sy in (-1, 1):
            make_tube(
                f"leg_{sx}_{sy}",
                [
                    (sx * (b_off + 0.06), sy * (b_off + 0.06), 0.15),
                    (sx * b_off, sy * b_off, 1.05),
                    (sx * t_off, sy * t_off, plat_z),
                    (sx * (t_off * 0.96), sy * (t_off * 0.96), roof_z),
                ],
                [0.15, 0.14, 0.125, 0.11],
                segs=8,
                mat=mat_beam,
            )

    # Diagonal-Verstrebungen zwischen Sockel und Plattform
    for side in (-1, 1):
        make_tube(
            f"brace_x_{side}",
            [(-b_off * 0.95, side * b_off, 1.1), (t_off * 0.95, side * t_off, plat_z - 0.15)],
            [0.075, 0.075],
            segs=6,
            mat=mat_beam,
        )
        make_tube(
            f"brace_y_{side}",
            [(side * b_off, -b_off * 0.95, 1.1), (side * t_off, t_off * 0.95, plat_z - 0.15)],
            [0.075, 0.075],
            segs=6,
            mat=mat_beam,
        )

    # Holzleiter an der Vorderseite (-Y in Blender → +Z in Three.js)
    ladder_y = -1.34
    for sx in (-0.34, 0.34):
        make_tube(
            f"ladder_rail_{sx}",
            [(sx, ladder_y - 0.18, 0.0), (sx, ladder_y + 0.12, plat_z + 0.15)],
            [0.055, 0.055],
            segs=7,
            mat=mat_beam,
        )
    for i in range(9):
        t = (i + 0.5) / 9.0
        rz = 0.25 + t * (plat_z - 0.25)
        ry = ladder_y - 0.18 + t * 0.30
        make_box(f"rung_{i}", (0.72, 0.08, 0.07), mat=mat_plank, loc=(0, ry, rz), bevel=0.015)

    # Aussichtsplattform (z = 3.6) – großzügig mit Überstand für tollen Ausblick & Absprung
    plat_w = 2.95
    make_box("plat_frame", (plat_w, plat_w, 0.18), mat=mat_beam, loc=(0, 0, plat_z - 0.12), bevel=0.03)
    n_deck = 9
    for i in range(n_deck):
        py = -plat_w * 0.45 + (plat_w * 0.90) * (i / (n_deck - 1))
        make_box(f"deck_{i}", (plat_w + 0.1, 0.28, 0.09), mat=mat_plank, loc=(0, py, plat_z), bevel=0.015)

    # Geländer rund um die Plattform (vorne Öffnung für Leiter)
    rail_h = 0.85
    edge = plat_w * 0.47
    # Hinten (+Y), Links (-X), Rechts (+X)
    make_box("rail_back", (plat_w, 0.11, 0.11), mat=mat_beam, loc=(0, edge, plat_z + rail_h), bevel=0.02)
    make_box("rail_left", (0.11, plat_w, 0.11), mat=mat_beam, loc=(-edge, 0, plat_z + rail_h), bevel=0.02)
    make_box("rail_right", (0.11, plat_w, 0.11), mat=mat_beam, loc=(edge, 0, plat_z + rail_h), bevel=0.02)
    # Vorne links & rechts neben Leiteröffnung
    for sx in (-1, 1):
        make_box(f"rail_front_{sx}", (0.85, 0.11, 0.11), mat=mat_beam, loc=(sx * 0.96, -edge, plat_z + rail_h), bevel=0.02)
    # Geländer-Stützen
    for px, py in [(-edge, 0), (edge, 0), (0, edge), (-0.54, -edge), (0.54, -edge)]:
        make_box(f"bal_{px}_{py}", (0.10, 0.10, rail_h), mat=mat_beam, loc=(px, py, plat_z + rail_h * 0.5), bevel=0.015)

    # Walmdach (4-seitiges Pagoden-/Zeltdach mit geschwungenem Überstand)
    make_lathe(
        "roof_main",
        [
            (2.25, roof_z - 0.12),
            (1.65, roof_z + 0.45),
            (0.85, roof_z + 1.05),
            (0.18, roof_z + 1.48),
            (0.0, roof_z + 1.56),
        ],
        segs=4,
        mat=mat_roof,
        rot=(0, 0, math.pi * 0.25),
        smooth=False,
    )
    # Dachspitze + Fahnenmast + wehendes Wimpelbanner
    make_tube("flagpole", [(0, 0, roof_z + 1.45), (0, 0, roof_z + 2.75)], [0.05, 0.032], segs=8, mat=mat_metal)
    bm = bmesh.new()
    v0 = bm.verts.new((0.03, 0.0, roof_z + 2.68))
    v1 = bm.verts.new((0.03, 0.0, roof_z + 2.08))
    v2 = bm.verts.new((0.68, 0.12, roof_z + 2.48))
    v3 = bm.verts.new((1.28, -0.06, roof_z + 2.38))
    bm.faces.new((v0, v1, v2))
    bm.faces.new((v2, v1, v3))
    link_mesh("banner", bm, mat_banner, smooth=True)

    # Hängende Laterne an einer vorderen Ecke
    lx, ly = 1.32, -1.32
    make_box("lantern_arm", (0.55, 0.08, 0.08), mat=mat_beam, loc=(lx - 0.12, ly + 0.12, roof_z - 0.18), rot=(0, 0, -math.pi * 0.25), bevel=0.015)
    make_box("lantern_cap", (0.28, 0.28, 0.10), mat=mat_metal, loc=(lx, ly, roof_z - 0.42), bevel=0.02)
    make_box("lantern_glow", (0.20, 0.20, 0.26), mat=mat_glow, loc=(lx, ly, roof_z - 0.60), bevel=0.02)
    make_box("lantern_bot", (0.24, 0.24, 0.08), mat=mat_metal, loc=(lx, ly, roof_z - 0.76), bevel=0.02)

    join_by_material()
    export_glb(os.path.join(OUT_MODELS, "tower_lookout.glb"))
    render_turntable(OUT_PREVIEWS, "tower_lookout", target=(0, 0, 3.6), dist=11.5, height=5.4, angles_deg=(-32,))


def build_stump_botw():
    """Realistischer gefällter Baumstumpf mit Wurzelanläufen und heller Schnittfläche."""
    clear_scene()
    mat_bark = make_mat("bark_stump", 0x6b4b32, roughness=0.90)
    mat_cut = make_mat("wood_cut", 0xd9b37c, roughness=0.72)
    mat_heart = make_mat("wood_heart", 0xb8864f, roughness=0.78)

    # Rinden-Stumpf mit organisch gewelltem Fuß
    bm = bmesh.new()
    segs = 18
    rings = [
        (0.56, 0.0, 0.14),
        (0.45, 0.20, 0.08),
        (0.39, 0.48, 0.03),
        (0.38, 0.66, 0.02),
    ]
    ring_verts = []
    for r, z, wave in rings:
        rv = []
        for i in range(segs):
            a = (i / segs) * math.tau
            flute = 1.0 + wave * math.cos(a * 5.0 + 0.4) + (wave * 0.5) * math.sin(a * 3.0)
            rv.append(bm.verts.new((math.cos(a) * r * flute, math.sin(a) * r * flute, z)))
        ring_verts.append(rv)
    for k in range(len(ring_verts) - 1):
        r0, r1 = ring_verts[k], ring_verts[k + 1]
        for i in range(segs):
            j = (i + 1) % segs
            bm.faces.new((r0[i], r0[j], r1[j], r1[i]))
    bm.faces.new(list(reversed(ring_verts[0])))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    link_mesh("stump_bark", bm, mat_bark, smooth=True)

    # Wurzelanläufe organisch aus dem Stamm herauswachsend
    for i in range(5):
        a = (i / 5.0) * math.tau + 0.25
        make_tube(
            f"root_{i}",
            [
                (math.cos(a) * 0.24, math.sin(a) * 0.24, 0.34),
                (math.cos(a) * 0.44, math.sin(a) * 0.44, 0.18),
                (math.cos(a) * 0.64, math.sin(a) * 0.64, 0.07),
                (math.cos(a) * 0.80, math.sin(a) * 0.80, 0.01),
            ],
            [0.13, 0.12, 0.08, 0.03],
            segs=8,
            mat=mat_bark,
        )

    # Helle Schnittfläche + dunklerer Kern (Jahresringe)
    make_lathe(
        "cut_outer",
        [(0.37, 0.65), (0.36, 0.68), (0.0, 0.685)],
        segs=18,
        mat=mat_cut,
        smooth=True,
    )
    make_lathe(
        "cut_heart",
        [(0.21, 0.682), (0.20, 0.692), (0.0, 0.694)],
        segs=16,
        mat=mat_heart,
        smooth=True,
    )

    join_by_material()
    export_glb(os.path.join(OUT_MODELS, "stump_botw.glb"))
    render_turntable(OUT_PREVIEWS, "stump_botw", target=(0, 0, 0.34), dist=2.5, height=1.25, angles_deg=(-32,))


def build_log_botw():
    """Frisch geschlagener Eichen-Holzstamm (springt nach dem Fällen heraus)."""
    clear_scene()
    mat_bark = make_mat("bark_log", 0x6b4b32, roughness=0.90)
    mat_cut = make_mat("wood_cut", 0xdab47e, roughness=0.72)

    # Liegender Stamm entlang X-Achse (Länge 0.88m, Radius 0.15m)
    make_tube(
        "log_bark",
        [(-0.44, 0, 0.15), (-0.15, 0.01, 0.15), (0.16, -0.01, 0.15), (0.44, 0, 0.15)],
        [0.155, 0.15, 0.148, 0.14],
        segs=14,
        cap_ends=False,
        mat=mat_bark,
    )
    # Schnittflächen bündig in den Stamm eingebettet (kein Spalt)
    for side, rad in ((-1, 0.153), (1, 0.139)):
        make_lathe(
            f"log_cap_{side}",
            [(rad, -0.015), (rad * 0.96, 0.010), (0.0, 0.014)],
            segs=14,
            mat=mat_cut,
            loc=(side * 0.435, 0, 0.15),
            rot=(0, side * math.pi * 0.5, 0),
            smooth=True,
        )

    join_by_material()
    export_glb(os.path.join(OUT_MODELS, "log_botw.glb"))
    render_turntable(OUT_PREVIEWS, "log_botw", target=(0, 0, 0.16), dist=1.8, height=0.85, angles_deg=(-35,))


def build_glider_leaf():
    """BotW-Gleitschirm aus gewobenem Segeltuch & Korok-Blatt-Emblem mit Holzgriff.

    Ursprung (0, 0, 0) = Mitte des Holz-Haltegriffs, sodass der Gleitschirm exakt über
    den erhobenen Händen des Helden sitzt.
    """
    clear_scene()
    mat_wood = make_mat("wood_frame", 0x6d4728, roughness=0.76)
    mat_sail = make_mat("fabric_sail", 0xf2e8cf, roughness=0.80, double_sided=True)
    mat_trim = make_mat("fabric_trim", 0x3b8c58, roughness=0.78, double_sided=True)
    mat_gold = make_mat("fabric_emblem", 0xdba942, roughness=0.65, double_sided=True)

    def glider_surface(x: float, v: float):
        """Exakte gewölbte Tragflächen-Geometrie: v=0 Vorderkante, v=0.5 Mitte, v=1 Hinterkante."""
        ax = abs(x)
        u = min(1.0, ax / 1.30)
        arch = 0.65 - 0.16 * (u * u)
        y_front = 0.26 - 0.34 * (u ** 1.35)
        y_back = -0.52 + 0.08 * (u ** 1.2)
        y = y_front + (y_back - y_front) * v
        camber = math.sin(v * math.pi) * 0.075 * (1.0 - 0.25 * u)
        z = arch + camber - 0.06 * v
        return (x, y, z)

    # Haltestange (Griff) bei z = 0 und zwei senkrechte Streben genau an die Tragfläche
    make_tube("handlebar", [(-0.36, 0, 0), (0.36, 0, 0)], [0.028, 0.028], segs=8, mat=mat_wood)
    for sx in (-1, 1):
        top_p = glider_surface(sx * 0.32, 0.32)
        make_tube(
            f"strut_{sx}",
            [(sx * 0.24, 0, 0.0), (top_p[0], top_p[1], top_p[2] - 0.01)],
            [0.022, 0.020],
            segs=7,
            mat=mat_wood,
        )
        # Vorderkanten-Flügelholm liegt exakt auf der Vorderkante der Tragfläche!
        lead_pts = [glider_surface(sx * 1.30 * (i / 6.0), 0.0) for i in range(7)]
        lead_rads = [0.025 - 0.011 * (i / 6.0) for i in range(7)]
        make_tube(f"wing_spar_{sx}", lead_pts, lead_rads, segs=8, mat=mat_wood)

        # Hinterer Querholm bündig unter dem Segel
        rear_pts = [(p[0], p[1], p[2] - 0.015) for p in (glider_surface(sx * 1.15 * (i / 4.0), 0.88) for i in range(5))]
        rear_rads = [0.016 - 0.006 * (i / 4.0) for i in range(5)]
        make_tube(f"rear_spar_{sx}", rear_pts, rear_rads, segs=7, mat=mat_wood)

        # Flatternde Stoff-Bänder an den Flügelspitzen
        tip = glider_surface(sx * 1.18, 1.0)
        bm_rib = bmesh.new()
        rv0 = bm_rib.verts.new((tip[0] - sx * 0.04, tip[1], tip[2]))
        rv1 = bm_rib.verts.new((tip[0] + sx * 0.04, tip[1], tip[2]))
        rv2 = bm_rib.verts.new((tip[0] + sx * 0.02, tip[1] - 0.42, tip[2] - 0.08))
        rv3 = bm_rib.verts.new((tip[0] - sx * 0.03, tip[1] - 0.46, tip[2] - 0.11))
        bm_rib.faces.new((rv0, rv1, rv2, rv3))
        bmesh.ops.recalc_face_normals(bm_rib, faces=bm_rib.faces)
        link_mesh(f"ribbon_{sx}", bm_rib, mat_trim, smooth=True)

    # Mittelholm exakt entlang der Mittellinie
    spine_pts = [glider_surface(0.0, i / 5.0) for i in range(6)]
    make_tube("spine", spine_pts, [0.024, 0.026, 0.026, 0.024, 0.020, 0.014], segs=8, mat=mat_wood)

    # Gewölbtes Gleitschirm-Segel (sauberes 9x4 Raster)
    bm = bmesh.new()
    cols_x = [-1.30, -1.04, -0.72, -0.36, 0.0, 0.36, 0.72, 1.04, 1.30]
    vs = [0.0, 0.33, 0.67, 1.0]
    grid = [[bm.verts.new(glider_surface(x, v)) for v in vs] for x in cols_x]
    for i in range(len(grid) - 1):
        for j in range(len(vs) - 1):
            bm.faces.new((grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    link_mesh("sail_main", bm, mat_sail, smooth=True)

    # Grünes Korok-Blatt-Emblem sauber 2.5cm über der Tragfläche (kein Z-Fighting)
    def surf_up(x: float, v: float, dz: float = 0.022):
        p = glider_surface(x, v)
        return (p[0], p[1], p[2] + dz)

    bm_leaf = bmesh.new()
    l_pts = [
        surf_up(0.0, 0.12),
        surf_up(-0.30, 0.36),
        surf_up(-0.22, 0.72),
        surf_up(0.0, 0.88),
        surf_up(0.22, 0.72),
        surf_up(0.30, 0.36),
    ]
    lverts = [bm_leaf.verts.new(p) for p in l_pts]
    bm_leaf.faces.new(lverts)
    bmesh.ops.recalc_face_normals(bm_leaf, faces=bm_leaf.faces)
    link_mesh("korok_emblem", bm_leaf, mat_trim, smooth=True)

    # Goldene Flügelakzente sauber über der Tragfläche
    for sx in (-1, 1):
        bm_t = bmesh.new()
        t_pts = [
            surf_up(sx * 0.52, 0.18),
            surf_up(sx * 1.02, 0.24),
            surf_up(sx * 0.94, 0.72),
            surf_up(sx * 0.48, 0.66),
        ]
        tv = [bm_t.verts.new(p) for p in (t_pts if sx > 0 else list(reversed(t_pts)))]
        bm_t.faces.new(tv)
        bmesh.ops.recalc_face_normals(bm_t, faces=bm_t.faces)
        link_mesh(f"wing_accent_{sx}", bm_t, mat_gold, smooth=True)

    join_by_material()
    export_glb(os.path.join(OUT_MODELS, "glider_leaf.glb"))
    render_turntable(OUT_PREVIEWS, "glider_leaf", target=(0, -0.1, 0.45), dist=3.6, height=1.8, angles_deg=(-30,))


if __name__ == "__main__":
    os.makedirs(OUT_PREVIEWS, exist_ok=True)
    build_ruin_arch()
    build_bridge_wood()
    build_tower_lookout()
    build_stump_botw()
    build_log_botw()
    build_glider_leaf()
    print("ALL LANDMARKS & PROPS BUILT SUCCESSFULLY")
