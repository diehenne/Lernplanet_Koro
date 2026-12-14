"""Gemeinsame Hilfsfunktionen für prozedurale BotW-/Ghibli-Modelle in Blender 4.3."""

import math
import os
import bpy
import bmesh
from mathutils import Vector, Matrix, Euler


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def srgb_to_linear(c: float) -> float:
    if c <= 0.04045:
        return c / 12.92
    return ((c + 0.055) / 1.055) ** 2.4


def hex_rgba(hex_color: int, alpha: float = 1.0):
    r = ((hex_color >> 16) & 0xFF) / 255.0
    g = ((hex_color >> 8) & 0xFF) / 255.0
    b = (hex_color & 0xFF) / 255.0
    return (srgb_to_linear(r), srgb_to_linear(g), srgb_to_linear(b), alpha)


def make_mat(
    name: str,
    hex_color: int,
    roughness: float = 0.72,
    metallic: float = 0.0,
    emissive_hex: int | None = None,
    emissive_strength: float = 0.0,
    use_vcol: bool = True,
    double_sided: bool = False,
):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    mat.use_backface_culling = not double_sided
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.25

    col = hex_rgba(hex_color)
    if use_vcol:
        vcol = nt.nodes.new("ShaderNodeVertexColor")
        vcol.layer_name = "Color"
        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        mix.blend_type = "MULTIPLY"
        mix.inputs["Factor"].default_value = 1.0
        mix.inputs["A"].default_value = col
        nt.links.new(vcol.outputs["Color"], mix.inputs["B"])
        nt.links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])
    else:
        bsdf.inputs["Base Color"].default_value = col

    if emissive_hex is not None and emissive_strength > 0.0:
        bsdf.inputs["Emission Color"].default_value = hex_rgba(emissive_hex)
        bsdf.inputs["Emission Strength"].default_value = emissive_strength

    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def set_smooth(obj, smooth: bool = True):
    mesh = obj.data
    mesh.polygons.foreach_set("use_smooth", [smooth] * len(mesh.polygons))
    mesh.update()


def apply_modifiers(obj):
    bpy.context.view_layer.objects.active = obj
    for mod in list(obj.modifiers):
        bpy.ops.object.modifier_apply(modifier=mod.name)


def bake_shade_vcol(
    obj,
    bottom_factor: float = 0.76,
    top_factor: float = 1.08,
    warm_top=(1.03, 1.01, 0.96),
    cool_bottom=(0.88, 0.92, 1.04),
    z_min: float | None = None,
    z_max: float | None = None,
):
    """Backt weiches malerisches Licht (oben leicht warm, unten kühl-schattiert) in Vertex-Farben."""
    mesh = obj.data
    if "Color" in mesh.color_attributes:
        col_attr = mesh.color_attributes["Color"]
    else:
        col_attr = mesh.color_attributes.new(name="Color", type="BYTE_COLOR", domain="CORNER")

    verts = mesh.vertices
    if not verts:
        return
    zs = [v.co.z for v in verts]
    lo = z_min if z_min is not None else min(zs)
    hi = z_max if z_max is not None else max(zs)
    span = max(1e-4, hi - lo)

    for poly in mesh.polygons:
        for loop_idx in poly.loop_indices:
            v = verts[mesh.loops[loop_idx].vertex_index]
            t_h = max(0.0, min(1.0, (v.co.z - lo) / span))
            t_n = max(0.0, min(1.0, v.normal.z * 0.5 + 0.5))
            t = t_h * 0.55 + t_n * 0.45
            k = bottom_factor + (top_factor - bottom_factor) * t
            r = min(1.0, max(0.0, k * (cool_bottom[0] + (warm_top[0] - cool_bottom[0]) * t)))
            g = min(1.0, max(0.0, k * (cool_bottom[1] + (warm_top[1] - cool_bottom[1]) * t)))
            b = min(1.0, max(0.0, k * (cool_bottom[2] + (warm_top[2] - cool_bottom[2]) * t)))
            col_attr.data[loop_idx].color = (srgb_to_linear(r), srgb_to_linear(g), srgb_to_linear(b), 1.0)


def make_empty(name: str, loc=(0, 0, 0), parent=None):
    e = bpy.data.objects.new(name, None)
    e.empty_display_type = "PLAIN_AXES"
    e.empty_display_size = 0.1
    e.location = loc
    bpy.context.collection.objects.link(e)
    if parent is not None:
        e.parent = parent
    return e


def add_box_uvs(bm: bmesh.types.BMesh, uv_scale: float = 1.8):
    """Erzeugt saubere, verzerrungsfreie Box-Projektions-UVs für alle PBR-Normal-Maps in Three.js."""
    uv_layer = bm.loops.layers.uv.verify()
    for face in bm.faces:
        n = face.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for loop in face.loops:
            co = loop.vert.co
            if az >= ax and az >= ay:
                u, v = co.x, co.y
            elif ax >= ay and ax >= az:
                u, v = co.y, co.z
            else:
                u, v = co.x, co.z
            loop[uv_layer].uv = (u * uv_scale, v * uv_scale)


def link_mesh(name: str, bm: bmesh.types.BMesh, mat, loc=(0, 0, 0), rot=(0, 0, 0), parent=None, smooth=True, subsurf=0, bevel=0.0, uv_scale: float = 1.8, bevel_segments: int = 1):
    mesh = bpy.data.meshes.new(name)
    bm.normal_update()
    add_box_uvs(bm, uv_scale=uv_scale)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    obj.location = loc
    obj.rotation_euler = rot
    bpy.context.collection.objects.link(obj)
    if mat is not None:
        obj.data.materials.append(mat)
    if parent is not None:
        obj.parent = parent

    if bevel > 0.0:
        mod = obj.modifiers.new("Bevel", "BEVEL")
        mod.width = bevel
        mod.segments = bevel_segments
        mod.limit_method = "ANGLE"
        mod.angle_limit = math.radians(30)

    if subsurf > 0:
        mod = obj.modifiers.new("Subsurf", "SUBSURF")
        mod.levels = subsurf
        mod.render_levels = subsurf

    if bevel > 0.0 or subsurf > 0:
        apply_modifiers(obj)

    set_smooth(obj, smooth)
    bake_shade_vcol(obj)
    return obj


def make_box(name: str, size=(1, 1, 1), mat=None, loc=(0, 0, 0), rot=(0, 0, 0), parent=None, bevel=0.02, subsurf=0, smooth=True):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    return link_mesh(name, bm, mat, loc=loc, rot=rot, parent=parent, smooth=smooth, subsurf=subsurf, bevel=bevel)


def make_sphere(name: str, radius=0.5, scale=(1, 1, 1), segs=24, rings=16, mat=None, loc=(0, 0, 0), rot=(0, 0, 0), parent=None):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=radius)
    if scale != (1, 1, 1):
        bmesh.ops.scale(bm, vec=scale, verts=bm.verts)
    return link_mesh(name, bm, mat, loc=loc, rot=rot, parent=parent, smooth=True)


def make_lathe(name: str, profile, segs=28, mat=None, loc=(0, 0, 0), rot=(0, 0, 0), parent=None, smooth=True, scale_xy=(1.0, 1.0)):
    """Erzeugt einen Rotationskörper aus einer Liste von (r, z)-Punkten."""
    bm = bmesh.new()
    rings = []
    for r, z in profile:
        if r <= 1e-5:
            v = bm.verts.new((0.0, 0.0, z))
            rings.append([v])
        else:
            ring = []
            for i in range(segs):
                a = (i / segs) * math.tau
                ring.append(bm.verts.new((math.cos(a) * r * scale_xy[0], math.sin(a) * r * scale_xy[1], z)))
            rings.append(ring)

    for idx in range(len(rings) - 1):
        r0 = rings[idx]
        r1 = rings[idx + 1]
        if len(r0) == 1 and len(r1) > 1:
            c = r0[0]
            for i in range(segs):
                bm.faces.new((c, r1[(i + 1) % segs], r1[i]))
        elif len(r0) > 1 and len(r1) == 1:
            c = r1[0]
            for i in range(segs):
                bm.faces.new((r0[i], r0[(i + 1) % segs], c))
        elif len(r0) > 1 and len(r1) > 1:
            for i in range(segs):
                j = (i + 1) % segs
                bm.faces.new((r0[i], r0[j], r1[j], r1[i]))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return link_mesh(name, bm, mat, loc=loc, rot=rot, parent=parent, smooth=smooth)


def make_tube(name: str, points, radii, segs=16, cap_ends=True, mat=None, loc=(0, 0, 0), parent=None, smooth=True):
    """Erzeugt eine geschwungene Röhre entlang 3D-Punkten mit variablem Radius."""
    bm = bmesh.new()
    pts = [Vector(p) for p in points]
    rings = []
    prev_n = Vector((1, 0, 0))

    for idx, p in enumerate(pts):
        if idx == 0:
            tangent = (pts[1] - pts[0]).normalized()
        elif idx == len(pts) - 1:
            tangent = (pts[-1] - pts[-2]).normalized()
        else:
            tangent = (pts[idx + 1] - pts[idx - 1]).normalized()

        if abs(tangent.dot(prev_n)) > 0.92:
            prev_n = Vector((0, 1, 0)) if abs(tangent.y) < 0.8 else Vector((0, 0, 1))
        n = (prev_n - tangent * prev_n.dot(tangent)).normalized()
        b = tangent.cross(n).normalized()
        prev_n = n

        rad = radii[idx]
        if isinstance(rad, (tuple, list)):
            rx, ry = rad
        else:
            rx = ry = rad

        ring = []
        for i in range(segs):
            a = (i / segs) * math.tau
            vpos = p + n * (math.cos(a) * rx) + b * (math.sin(a) * ry)
            ring.append(bm.verts.new(vpos))
        rings.append(ring)

    for idx in range(len(rings) - 1):
        r0 = rings[idx]
        r1 = rings[idx + 1]
        for i in range(segs):
            j = (i + 1) % segs
            bm.faces.new((r0[i], r0[j], r1[j], r1[i]))

    if cap_ends:
        bm.faces.new(list(reversed(rings[0])))
        bm.faces.new(rings[-1])

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return link_mesh(name, bm, mat, loc=loc, parent=parent, smooth=smooth)


def join_by_material(exclude_names=()):
    """Führt statische Meshes mit demselben Material zusammen (weniger Draw-Calls & kleinere GLB)."""
    bpy.context.view_layer.update()
    by_mat = {}
    for obj in list(bpy.data.objects):
        if obj.type != "MESH" or not obj.data.materials or obj.name in exclude_names:
            continue
        mname = obj.data.materials[0].name
        by_mat.setdefault(mname, []).append(obj)
    for mname, objs in by_mat.items():
        if len(objs) <= 1:
            continue
        bpy.ops.object.select_all(action="DESELECT")
        for o in objs:
            o.select_set(True)
        bpy.context.view_layer.objects.active = objs[0]
        bpy.ops.object.join()
        objs[0].name = f"merged_{mname}"


def join_by_parent_and_material(exclude_prefixes=("eye_",)):
    """Führt statische Teil-Meshes innerhalb desselben Gelenks & Materials zusammen (reduziert Draw-Calls drastisch, erhält alle Pivots!)."""
    bpy.context.view_layer.update()
    groups = {}
    for obj in list(bpy.data.objects):
        if obj.type != "MESH" or not obj.data.materials:
            continue
        if any(obj.name.startswith(p) for p in exclude_prefixes):
            continue
        pname = obj.parent.name if obj.parent else "__root__"
        mname = obj.data.materials[0].name
        groups.setdefault((pname, mname), []).append(obj)
    for (pname, mname), objs in groups.items():
        if len(objs) <= 1:
            continue
        bpy.ops.object.select_all(action="DESELECT")
        for o in objs:
            o.select_set(True)
        bpy.context.view_layer.objects.active = objs[0]
        bpy.ops.object.join()
        # Bewahrt 'slot_tunic' im Namen, falls Tunika-Meshes gemergt wurden!
        prefix = "slot_tunic_" if mname == "slot_tunic" else f"m_{pname}_"
        objs[0].name = f"{prefix}{mname}"


def export_glb(filepath: str):
    os.makedirs(os.path.dirname(filepath), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=filepath,
        export_format="GLB",
        export_yup=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_cameras=False,
        export_lights=False,
    )
    size_kb = os.path.getsize(filepath) / 1024.0
    print(f"EXPORTED {filepath} ({size_kb:.1f} KB)")


def render_turntable(out_dir: str, prefix: str, target=(0, 0, 0.8), dist=3.4, height=1.2, angles_deg=(-25, 0, 35, 180)):
    """Rendert Vorschaubilder aus mehreren Blickwinkeln mit EEVEE für die visuelle Kontrolle."""
    os.makedirs(out_dir, exist_ok=True)
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE_NEXT"
    scene.render.resolution_x = 640
    scene.render.resolution_y = 640
    scene.render.film_transparent = False
    scene.view_settings.view_transform = "AgX"

    # BotW-Himmel als Welt-Hintergrund
    world = bpy.data.worlds.new("PreviewWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = hex_rgba(0x9FD8F8)
        bg.inputs["Strength"].default_value = 0.85

    # Grasboden-Scheibe
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=48, radius1=12, radius2=12, depth=0.05)
    gmat = make_mat("_PreviewGround", 0x6FBE58, roughness=0.9, use_vcol=False)
    ground = link_mesh("_PreviewGround", bm, gmat, loc=(0, 0, -0.025), smooth=False)

    # Warme Sonne + kühles Himmelslicht
    sun_data = bpy.data.lights.new("_PreviewSun", type="SUN")
    sun_data.energy = 3.6
    sun_data.color = (1.0, 0.94, 0.82)
    sun = bpy.data.objects.new("_PreviewSun", sun_data)
    sun.rotation_euler = (math.radians(48), math.radians(12), math.radians(-35))
    bpy.context.collection.objects.link(sun)

    fill_data = bpy.data.lights.new("_PreviewFill", type="AREA")
    fill_data.energy = 80.0
    fill_data.size = 6.0
    fill_data.color = (0.62, 0.82, 1.0)
    fill = bpy.data.objects.new("_PreviewFill", fill_data)
    fill.location = (-4.0, 3.0, 4.0)
    fill.rotation_euler = (math.radians(55), 0, math.radians(-130))
    bpy.context.collection.objects.link(fill)

    cam_data = bpy.data.cameras.new("_PreviewCam")
    cam_data.lens = 50
    cam = bpy.data.objects.new("_PreviewCam", cam_data)
    bpy.context.collection.objects.link(cam)
    scene.camera = cam

    tgt = Vector(target)
    paths = []
    for deg in angles_deg:
        rad = math.radians(deg)
        # 0° schaut von -Y (vorne) auf das Modell
        cam.location = (math.sin(rad) * dist, -math.cos(rad) * dist, height)
        direction = tgt - cam.location
        cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        path = os.path.join(out_dir, f"{prefix}_{deg:+04d}.png")
        scene.render.filepath = path
        bpy.ops.render.render(write_still=True)
        paths.append(path)

    # Preview-Objekte aufräumen
    for o in (ground, sun, fill, cam):
        bpy.data.objects.remove(o, do_unlink=True)
    return paths
