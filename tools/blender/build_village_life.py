"""Baut 7 einheitliche Blender-4.3-PBR-Modelle für 100%-Stil-Einheitlichkeit & lebendige Dorf-Tierwelt:
  - bello_dog.glb     (Sitzender Golden-Retriever Bello auf rotem Kissen, mit head/tail-Pivots)
  - builder_npc.glb   (Dorf-Bauarbeiter in 1:3-Heldenproportionen mit Helm, Latzhose & Ziegeln)
  - mushroom_botw.glb (Organischer 3er-Wald-Pilz-Cluster mit färbbarer Kappe)
  - bridge_sign.glb   (Rustikales Holz-Brücken-Wahrzeichen für Zahlenlücken-Stationen)
  - sheep_botw.glb    (Flauschiges Dorf-Schaf mit head & leg_0..3 Pivots zum Grasen & Laufen)
  - chicken_botw.glb  (Putziges Dorf-Huhn mit head, wing_0/1 & leg_0/1 Pivots)
  - meadow_bird.glb   (Kleiner Wiesen-Singvogel mit wing_0/1 Pivots zum Aufflattern)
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
    make_empty,
    make_box,
    make_sphere,
    make_lathe,
    make_tube,
    join_by_material,
    join_by_parent_and_material,
    export_glb,
    render_turntable,
)

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT_MODELS = os.path.join(ROOT, "public", "models")
OUT_PREVIEWS = os.path.join(ROOT, "tools", "blender", "previews")


def build_bello_dog():
    """Gemütlicher, sitzender Dorf-Hund Bello auf gestepptem rotem Kissen (+Y = hinten, -Y = vorn -> +Z in Three.js!)."""
    clear_scene()
    mat_cushion = make_mat("fabric_cushion", 0xb83c38, roughness=0.84)
    mat_trim = make_mat("fabric_gold", 0xe2b242, roughness=0.72)
    mat_fur = make_mat("fur_golden", 0xd4964c, roughness=0.78)
    mat_cream = make_mat("fur_cream", 0xf2dfc0, roughness=0.80)
    mat_ear = make_mat("fur_dark", 0x7e4d25, roughness=0.80)
    mat_collar = make_mat("leather_collar", 0x2f6ba8, roughness=0.68)
    mat_eye = make_mat("eye_dark", 0x1a120c, roughness=0.14)
    mat_shine = make_mat("eye_shine", 0xffffff, roughness=0.1, emissive_hex=0xffffff, emissive_strength=0.6)

    # Kissen mit Goldkordel (Blender -Y = vorn = Three.js +Z!)
    make_lathe(
        "cushion",
        [(0.0, 0.0), (0.68, 0.02), (0.76, 0.11), (0.72, 0.20), (0.48, 0.24), (0.0, 0.25)],
        segs=20,
        mat=mat_cushion,
    )
    make_lathe(
        "cushion_piping",
        [(0.74, 0.09), (0.78, 0.12), (0.74, 0.15)],
        segs=20,
        mat=mat_trim,
    )

    # Sitzender Hundekörper (nach -Y gerichtet!)
    make_sphere("torso", radius=0.38, scale=(0.95, 1.05, 1.15), segs=20, rings=14, mat=mat_fur, loc=(0, 0.05, 0.62))
    make_sphere("chest", radius=0.27, scale=(0.88, 0.72, 1.05), segs=16, rings=12, mat=mat_cream, loc=(0, -0.22, 0.60))
    # Hinterschenkel + Vorderpfoten
    for sx in (-1, 1):
        make_sphere(f"haunch_{sx}", radius=0.22, scale=(0.85, 1.15, 0.95), segs=14, rings=10, mat=mat_fur, loc=(sx * 0.25, 0.16, 0.38))
        make_tube(
            f"front_leg_{sx}",
            [(sx * 0.18, -0.18, 0.56), (sx * 0.19, -0.28, 0.34), (sx * 0.19, -0.35, 0.23)],
            [0.10, 0.085, 0.09],
            segs=10,
            mat=mat_fur,
        )
        make_sphere(f"paw_{sx}", radius=0.10, scale=(0.95, 1.35, 0.62), segs=12, rings=8, mat=mat_cream, loc=(sx * 0.19, -0.40, 0.24))
    # Halsband mit Goldmarke
    make_lathe("collar", [(0.25, 0.88), (0.28, 0.93), (0.24, 0.98)], segs=18, mat=mat_collar, loc=(0, -0.06, 0))
    make_sphere("tag", radius=0.06, scale=(1.0, 0.35, 1.0), segs=12, rings=8, mat=mat_trim, loc=(0, -0.33, 0.88))

    # Kopf-Pivot
    head = make_empty("head", (0, -0.10, 1.10))
    make_sphere("cranium", radius=0.30, scale=(0.98, 1.02, 0.92), segs=20, rings=14, mat=mat_fur, loc=(0, 0, 0.04), parent=head)
    make_sphere("muzzle", radius=0.16, scale=(0.95, 1.25, 0.78), segs=16, rings=12, mat=mat_cream, loc=(0, -0.26, -0.05), parent=head)
    make_sphere("nose", radius=0.062, scale=(1.25, 0.85, 0.85), segs=12, rings=8, mat=mat_eye, loc=(0, -0.42, 0.01), parent=head)
    for sx in (-1, 1):
        make_sphere(f"eye_{sx}", radius=0.048, segs=12, rings=8, mat=mat_eye, loc=(sx * 0.12, -0.26, 0.08), parent=head)
        make_sphere(f"shine_{sx}", radius=0.018, segs=8, rings=6, mat=mat_shine, loc=(sx * 0.135, -0.30, 0.10), parent=head)
        make_tube(
            f"ear_{sx}",
            [(sx * 0.25, -0.02, 0.16), (sx * 0.34, -0.06, -0.02), (sx * 0.30, -0.10, -0.22)],
            [0.095, 0.105, 0.065],
            segs=10,
            mat=mat_ear,
            parent=head,
        )

    # Wedelnder Schwanz-Pivot
    tail = make_empty("tail", (0, 0.34, 0.38))
    make_tube(
        "tail_mesh",
        [(0, 0, 0), (0, 0.22, 0.04), (0, 0.38, 0.22), (0, 0.44, 0.42)],
        [0.09, 0.085, 0.075, 0.045],
        segs=10,
        mat=mat_fur,
        parent=tail,
    )

    join_by_parent_and_material(exclude_prefixes=())
    export_glb(os.path.join(OUT_MODELS, "bello_dog.glb"))
    render_turntable(OUT_PREVIEWS, "bello_dog", target=(0, 0, 0.72), dist=3.2, height=1.25, angles_deg=(-28,))


def build_builder_npc():
    """Sympathischer Dorf-Bauarbeiter mit Schutzhelm, Latzhose, Bart, Kelle & Ziegelstapel."""
    clear_scene()
    mat_skin = make_mat("skin_warm", 0xe8b58a, roughness=0.72)
    mat_vest = make_mat("fabric_vest", 0xe68a24, roughness=0.78)
    mat_denim = make_mat("fabric_denim", 0x3658a6, roughness=0.82)
    mat_helmet = make_mat("helmet_yellow", 0xf2c630, roughness=0.36)
    mat_beard = make_mat("fur_beard", 0x624024, roughness=0.86)
    mat_boot = make_mat("leather_boot", 0x4c301c, roughness=0.78)
    mat_brick = make_mat("rock_brick", 0xc4563d, roughness=0.88)
    mat_eye = make_mat("eye_dark", 0x1a120c, roughness=0.14)

    # Beine & Stiefel
    for sx in (-0.16, 0.16):
        make_tube(f"leg_{sx}", [(sx, 0, 0.12), (sx, 0, 0.64)], [0.11, 0.12], segs=12, mat=mat_denim)
        make_box(f"boot_{sx}", (0.20, 0.30, 0.16), mat=mat_boot, loc=(sx, -0.05, 0.08), bevel=0.04)

    # Oberkörper + sauber anliegende Latzhose + runde Schultern & Hals (kein Spalt!)
    make_lathe("torso", [(0.26, 0.56), (0.33, 0.74), (0.32, 1.14), (0.26, 1.28), (0.14, 1.36), (0.0, 1.38)], segs=18, mat=mat_vest)
    make_tube("neck", [(0, 0, 1.28), (0, 0, 1.48)], [0.11, 0.10], segs=12, mat=mat_skin)
    make_box("bib_front", (0.34, 0.12, 0.42), mat=mat_denim, loc=(0, -0.27, 0.84), bevel=0.04)
    make_lathe("waist_band", [(0.335, 0.58), (0.34, 0.74), (0.335, 0.78)], segs=18, mat=mat_denim)
    for sx in (-0.13, 0.13):
        make_box(f"strap_{sx}", (0.065, 0.52, 0.055), mat=mat_denim, loc=(sx, -0.02, 1.24), bevel=0.015)
    for sx in (-1, 1):
        make_sphere(f"shoulder_{sx}", radius=0.115, segs=12, rings=10, mat=mat_vest, loc=(sx * 0.34, 0, 1.18))
        make_tube(
            f"arm_{sx}",
            [(sx * 0.34, 0, 1.18), (sx * 0.40, -0.06, 0.90), (sx * 0.36, -0.18, 0.70)],
            [0.10, 0.088, 0.075],
            segs=10,
            mat=mat_vest,
        )
        make_sphere(f"hand_{sx}", radius=0.088, segs=12, rings=8, mat=mat_skin, loc=(sx * 0.35, -0.21, 0.67))

    # Kopf-Pivot mit Schutzhelm & Bart
    head = make_empty("head", (0, 0, 1.36))
    make_sphere("face", radius=0.25, scale=(0.98, 0.96, 1.02), segs=18, rings=14, mat=mat_skin, loc=(0, 0, 0.22), parent=head)
    make_sphere("nose", radius=0.055, segs=10, rings=8, mat=mat_skin, loc=(0, -0.24, 0.20), parent=head)
    make_sphere("beard", radius=0.19, scale=(1.15, 0.85, 0.62), segs=14, rings=10, mat=mat_beard, loc=(0, -0.14, 0.08), parent=head)
    for sx in (-0.09, 0.09):
        make_sphere(f"eye_{sx}", radius=0.036, segs=10, rings=8, mat=mat_eye, loc=(sx, -0.22, 0.26), parent=head)
    # Schutzhelm (Kuppel + Schirm + Mittelrippe)
    make_sphere("helm_dome", radius=0.29, scale=(1.02, 1.04, 0.74), segs=20, rings=12, mat=mat_helmet, loc=(0, 0.01, 0.36), parent=head)
    make_lathe("helm_brim", [(0.28, 0.31), (0.35, 0.30), (0.36, 0.34), (0.28, 0.35)], segs=20, mat=mat_helmet, loc=(0, -0.04, 0), parent=head)
    make_box("helm_ridge", (0.08, 0.44, 0.09), mat=mat_helmet, loc=(0, 0, 0.54), bevel=0.025, parent=head)

    # Kleine gemauerte Ziegel-Pyramide neben dem Bauarbeiter
    bricks = [(0.74, -0.14, 0.11), (1.16, -0.14, 0.11), (0.95, -0.14, 0.33)]
    for i, (bx, by, bz) in enumerate(bricks):
        make_box(f"brick_{i}", (0.38, 0.24, 0.20), mat=mat_brick, loc=(bx, by, bz), bevel=0.025)

    join_by_parent_and_material(exclude_prefixes=())
    export_glb(os.path.join(OUT_MODELS, "builder_npc.glb"))
    render_turntable(OUT_PREVIEWS, "builder_npc", target=(0.2, 0, 0.95), dist=4.0, height=1.5, angles_deg=(-25,))


def build_mushroom_botw():
    """Organischer 3er-Wald-Pilz-Cluster mit geschwungenen Stielen & färbbaren Kappen."""
    clear_scene()
    mat_stem = make_mat("wood_stem", 0xf2e4c8, roughness=0.80)
    mat_gill = make_mat("wood_gill", 0xd8c39e, roughness=0.88)
    mat_cap = make_mat("mushroom_cap", 0xd8464c, roughness=0.62)
    mat_spot = make_mat("mushroom_spot", 0xfaf4e6, roughness=0.72)

    mushrooms = [
        (0.0, 0.0, 1.0, (0.04, 0.03, 0.0)),
        (0.38, -0.14, 0.64, (0.14, -0.12, 0.8)),
        (-0.32, -0.22, 0.48, (-0.12, 0.15, -0.6)),
    ]
    for idx, (mx, my, sc, rot) in enumerate(mushrooms):
        # Geschwungener organischer Stiel
        make_lathe(
            f"stem_{idx}",
            [(0.18 * sc, 0.0), (0.14 * sc, 0.12 * sc), (0.105 * sc, 0.32 * sc), (0.125 * sc, 0.48 * sc), (0.0, 0.49 * sc)],
            segs=16,
            mat=mat_stem,
            loc=(mx, my, 0),
            rot=rot,
        )
        # Lamellen-Unterseite
        make_lathe(
            f"gill_{idx}",
            [(0.11 * sc, 0.42 * sc), (0.38 * sc, 0.44 * sc), (0.40 * sc, 0.47 * sc)],
            segs=18,
            mat=mat_gill,
            loc=(mx, my, 0),
            rot=rot,
        )
        # Gewölbte Pilzkappe (Name beginnt mit mushroom_cap für optionale Sumpf-Färbung!)
        make_lathe(
            f"mushroom_cap_{idx}",
            [
                (0.41 * sc, 0.45 * sc),
                (0.43 * sc, 0.50 * sc),
                (0.36 * sc, 0.64 * sc),
                (0.22 * sc, 0.74 * sc),
                (0.0, 0.78 * sc),
            ],
            segs=20,
            mat=mat_cap,
            loc=(mx, my, 0),
            rot=rot,
        )
        # Weiße Tupfen sauber auf der äußeren Kappen-Oberfläche (inkl. Neigung!)
        spot_coords = [(0.0, 0.0, 0.77), (0.23, 0.08, 0.70), (-0.21, 0.12, 0.70), (0.10, -0.24, 0.69), (-0.16, -0.20, 0.69), (0.02, 0.25, 0.68)]
        for s_i, (sx_l, sy_l, sz_l) in enumerate(spot_coords):
            make_sphere(
                f"spot_{idx}_{s_i}",
                radius=0.056 * sc,
                scale=(1.1, 1.1, 0.52),
                segs=8,
                rings=6,
                mat=mat_spot,
                loc=(mx + sx_l * sc, my + sy_l * sc, sz_l * sc),
            )

    join_by_material()
    export_glb(os.path.join(OUT_MODELS, "mushroom_botw.glb"))
    render_turntable(OUT_PREVIEWS, "mushroom_botw", target=(0, 0, 0.42), dist=2.2, height=0.95, angles_deg=(-28,))


def build_bridge_sign():
    """Rustikales Holz-Wahrzeichen für Zahlenlücken-Stationen: kleine Holzbrücke mit Lücke & Schilddach."""
    clear_scene()
    mat_beam = make_mat("wood_beams", 0x6c4524, roughness=0.84)
    mat_plank = make_mat("wood_planks", 0xb68148, roughness=0.78)
    mat_roof = make_mat("roof_sign", 0x8f4332, roughness=0.78)
    mat_stone = make_mat("rock_sign", 0x8e8a80, roughness=0.90)

    # Zwei geschnitzte Holzpfosten mit Steinsockel
    for sx in (-1.05, 1.05):
        make_box(f"base_{sx}", (0.46, 0.46, 0.24), mat=mat_stone, loc=(sx, 0, 0.12), bevel=0.04)
        make_box(f"post_{sx}", (0.18, 0.18, 1.75), mat=mat_beam, loc=(sx, 0, 1.05), bevel=0.03)
    # Querbalken & richtig nach außen abfallendes Schindeldach (A-Giebel!) + Firstbalken
    make_box("top_beam", (2.55, 0.18, 0.16), mat=mat_beam, loc=(0, 0, 1.94), bevel=0.025)
    for side in (-1, 1):
        make_box(
            f"roof_{side}",
            (2.74, 0.72, 0.11),
            mat=mat_roof,
            loc=(0, side * 0.26, 2.14),
            rot=(-side * 0.46, 0, 0),
            bevel=0.02,
        )
    make_box("ridge", (2.78, 0.14, 0.14), mat=mat_beam, loc=(0, 0, 2.31), bevel=0.025)
    # Mini-Brücke unten mit 4 Holzplanken und charakteristischer Lücke in der Mitte!
    for sy in (-0.36, 0.36):
        make_box(f"rail_{sy}", (2.10, 0.08, 0.08), mat=mat_beam, loc=(0, sy, 0.20), bevel=0.015)
    for i, px in enumerate((-0.78, -0.40, 0.40, 0.78)):
        make_box(f"plank_{i}", (0.30, 0.96, 0.09), mat=mat_plank, loc=(px, 0, 0.28), bevel=0.018)

    join_by_material()
    export_glb(os.path.join(OUT_MODELS, "bridge_sign.glb"))
    render_turntable(OUT_PREVIEWS, "bridge_sign", target=(0, 0, 1.1), dist=4.6, height=1.6, angles_deg=(-28,))


def build_sheep_botw():
    """Flauschiges friedliches Dorf-Schaf (Blender -Y = vorn = Three.js +Z, mit head & leg_0..3 Pivots!)."""
    clear_scene()
    mat_wool = make_mat("fabric_wool", 0xf4eee0, roughness=0.92)
    mat_face = make_mat("fur_sheep_dark", 0x3b3532, roughness=0.80)
    mat_eye = make_mat("eye_dark", 0x161210, roughness=0.14)
    mat_shine = make_mat("eye_shine", 0xffffff, roughness=0.1, emissive_hex=0xffffff, emissive_strength=0.6)

    # Flauschiger Wolle-Körper aus weich überlappenden Kugeln
    wool_puffs = [
        (0.0, 0.0, 0.56, 0.36, (0.95, 1.25, 0.92)),
        (0.18, -0.14, 0.58, 0.24, (1, 1, 1)),
        (-0.18, -0.14, 0.58, 0.24, (1, 1, 1)),
        (0.16, 0.20, 0.56, 0.24, (1, 1, 1)),
        (-0.16, 0.20, 0.56, 0.24, (1, 1, 1)),
        (0.0, 0.04, 0.72, 0.26, (1.1, 1.2, 0.78)),
        (0.0, 0.42, 0.56, 0.16, (1, 1, 1)),  # kleiner Wollschwanz
    ]
    for i, (wx, wy, wz, wr, wsc) in enumerate(wool_puffs):
        make_sphere(f"wool_{i}", radius=wr, scale=wsc, segs=14, rings=10, mat=mat_wool, loc=(wx, wy, wz))

    # 4 artikulierte Beine
    leg_coords = [(-0.17, -0.22), (0.17, -0.22), (-0.17, 0.22), (0.17, 0.22)]
    for idx, (lx, ly) in enumerate(leg_coords):
        lp = make_empty(f"leg_{idx}", (lx, ly, 0.36))
        make_tube(f"leg_m_{idx}", [(0, 0, 0), (0, 0, -0.35)], [0.068, 0.052], segs=8, mat=mat_face, parent=lp)

    # Kopf-Pivot zum Grasen & neugierigen Umschauen
    head = make_empty("head", (0, -0.40, 0.66))
    make_sphere("sheep_head", radius=0.19, scale=(0.86, 1.22, 0.90), segs=16, rings=12, mat=mat_face, loc=(0, -0.10, -0.02), parent=head)
    make_sphere("forelock", radius=0.13, scale=(1.05, 0.9, 0.72), segs=12, rings=8, mat=mat_wool, loc=(0, -0.04, 0.12), parent=head)
    for sx in (-1, 1):
        make_sphere(f"ear_{sx}", radius=0.075, scale=(1.45, 0.55, 0.55), segs=10, rings=8, mat=mat_face, loc=(sx * 0.20, -0.04, 0.04), rot=(0, -sx * 0.38, 0), parent=head)
        make_sphere(f"eye_{sx}", radius=0.032, segs=10, rings=8, mat=mat_eye, loc=(sx * 0.10, -0.22, 0.02), parent=head)
        make_sphere(f"shine_{sx}", radius=0.012, segs=8, rings=6, mat=mat_shine, loc=(sx * 0.11, -0.25, 0.035), parent=head)

    join_by_parent_and_material(exclude_prefixes=())
    export_glb(os.path.join(OUT_MODELS, "sheep_botw.glb"))
    render_turntable(OUT_PREVIEWS, "sheep_botw", target=(0, -0.05, 0.48), dist=2.5, height=0.95, angles_deg=(-35,))


def build_chicken_botw():
    """Putziges Dorf-Huhn (Blender -Y = vorn = Three.js +Z, mit head, wing_0/1 & leg_0/1 Pivots!)."""
    clear_scene()
    mat_body = make_mat("fur_chicken", 0xe8d9be, roughness=0.80)
    mat_wing = make_mat("fur_wing", 0xc48b52, roughness=0.82)
    mat_comb = make_mat("comb_red", 0xd83b3b, roughness=0.58)
    mat_beak = make_mat("beak_gold", 0xe8a428, roughness=0.52)
    mat_eye = make_mat("eye_dark", 0x161210, roughness=0.14)

    # Plumper Körper + Schwanzfedern
    make_sphere("body", radius=0.20, scale=(0.88, 1.18, 0.92), segs=16, rings=12, mat=mat_body, loc=(0, 0.0, 0.30))
    for i, ang in enumerate((-0.25, 0.0, 0.25)):
        make_sphere(f"tail_{i}", radius=0.09, scale=(0.55, 1.4, 0.85), segs=10, rings=8, mat=mat_wing, loc=(math.sin(ang) * 0.08, 0.24, 0.40), rot=(0.45, 0, ang))

    # 2 Flügel-Pivots
    for idx, sx in enumerate((-1, 1)):
        wp = make_empty(f"wing_{idx}", (sx * 0.16, 0.0, 0.34))
        make_sphere(f"wing_m_{idx}", radius=0.11, scale=(0.35, 1.35, 0.85), segs=10, rings=8, mat=mat_wing, loc=(sx * 0.03, 0.03, -0.04), parent=wp)

    # 2 Beine
    for idx, sx in enumerate((-0.07, 0.07)):
        lp = make_empty(f"leg_{idx}", (sx, 0.0, 0.16))
        make_tube(f"leg_m_{idx}", [(0, 0, 0), (0, 0, -0.15)], [0.022, 0.018], segs=6, mat=mat_beak, parent=lp)
        make_box(f"foot_{idx}", (0.06, 0.09, 0.02), mat=mat_beak, loc=(0, -0.03, -0.15), bevel=0.005, parent=lp)

    # Kopf-Pivot mit Kamm, Schnabel & Augen (zum Picken!)
    head = make_empty("head", (0, -0.16, 0.42))
    make_sphere("h_main", radius=0.115, scale=(0.9, 1.0, 1.05), segs=14, rings=10, mat=mat_body, loc=(0, -0.03, 0.10), parent=head)
    make_sphere("comb", radius=0.055, scale=(0.45, 1.35, 1.1), segs=10, rings=8, mat=mat_comb, loc=(0, -0.03, 0.22), parent=head)
    make_sphere("wattle", radius=0.032, scale=(0.6, 0.8, 1.1), segs=8, rings=6, mat=mat_comb, loc=(0, -0.13, 0.04), parent=head)
    make_lathe("beak", [(0.042, 0.0), (0.0, 0.10)], segs=8, mat=mat_beak, loc=(0, -0.12, 0.09), rot=(math.pi * 0.5, 0, 0), parent=head)
    for sx in (-0.075, 0.075):
        make_sphere(f"eye_{sx}", radius=0.022, segs=8, rings=6, mat=mat_eye, loc=(sx, -0.09, 0.13), parent=head)

    join_by_parent_and_material(exclude_prefixes=())
    export_glb(os.path.join(OUT_MODELS, "chicken_botw.glb"))
    render_turntable(OUT_PREVIEWS, "chicken_botw", target=(0, 0, 0.32), dist=1.55, height=0.65, angles_deg=(-35,))


def build_meadow_bird():
    """Kleiner bunter Wiesen-Singvogel (Blender -Y = vorn = Three.js +Z, mit wing_0/1 Pivots zum Aufflattern!)."""
    clear_scene()
    mat_back = make_mat("fur_bird_blue", 0x3f88c5, roughness=0.65)
    mat_belly = make_mat("fur_bird_warm", 0xf2a64a, roughness=0.72)
    mat_beak = make_mat("beak_gold", 0xe8b030, roughness=0.50)
    mat_eye = make_mat("eye_dark", 0x161210, roughness=0.14)

    make_sphere("body", radius=0.11, scale=(0.85, 1.35, 0.85), segs=14, rings=10, mat=mat_back, loc=(0, 0.0, 0.14))
    make_sphere("breast", radius=0.085, scale=(0.88, 1.0, 0.88), segs=12, rings=8, mat=mat_belly, loc=(0, -0.05, 0.12))
    make_sphere("head", radius=0.08, segs=12, rings=10, mat=mat_back, loc=(0, -0.12, 0.21))
    make_lathe("beak", [(0.028, 0.0), (0.0, 0.08)], segs=8, mat=mat_beak, loc=(0, -0.18, 0.20), rot=(math.pi * 0.5, 0, 0))
    make_box("tail", (0.08, 0.18, 0.02), mat=mat_back, loc=(0, 0.18, 0.16), rot=(0.25, 0, 0), bevel=0.005)
    for sx in (-0.055, 0.055):
        make_sphere(f"eye_{sx}", radius=0.016, segs=8, rings=6, mat=mat_eye, loc=(sx, -0.16, 0.23))
    for idx, sx in enumerate((-1, 1)):
        wp = make_empty(f"wing_{idx}", (sx * 0.08, -0.01, 0.16))
        make_box(f"wing_m_{idx}", (0.22, 0.11, 0.018), mat=mat_back, loc=(sx * 0.11, 0.01, 0.0), bevel=0.006, parent=wp)

    join_by_parent_and_material(exclude_prefixes=())
    export_glb(os.path.join(OUT_MODELS, "meadow_bird.glb"))
    render_turntable(OUT_PREVIEWS, "meadow_bird", target=(0, 0, 0.16), dist=1.0, height=0.45, angles_deg=(-35,))


if __name__ == "__main__":
    os.makedirs(OUT_PREVIEWS, exist_ok=True)
    build_bello_dog()
    build_builder_npc()
    build_mushroom_botw()
    build_bridge_sign()
    build_sheep_botw()
    build_chicken_botw()
    build_meadow_bird()
    print("ALL 7 VILLAGE & ANIMAL MODELS BUILT SUCCESSFULLY")
