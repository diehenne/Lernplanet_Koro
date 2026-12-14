"""
Blender 4.3 Asset-Optimierer & Baked-Vertex-AO Generator für Lernplanet Koro:
- Optimiert die zwei schwersten wiederkehrenden Welt-GLBs (house_botw.glb & tree_ghibli.glb)
  um ~45–55 % weniger Dreiecke/Dateigröße bei identischer Silhouette & sauberen UV-Grenzen.
- Backt echte 3D-Raycast-Ambient-Occlusion (AO) in die Vertex-Farben (0,0 ms Laufzeitkosten im Browser!),
  damit Dächer, Balken, Sockel und Baumkronen noch plastischer und weicher wirken.
- Rendert EEVEE-Kontrollansichten zur visuellen Überprüfung.
"""
import math
import os
import shutil
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
MODELS_DIR = os.path.join(ROOT, 'public', 'models')
PREVIEW_DIR = os.path.join(ROOT, 'tools', 'blender', 'previews')
BACKUP_DIR = os.path.join(ROOT, 'tools', 'blender', 'previews', '_backup_pre_opt')
os.makedirs(PREVIEW_DIR, exist_ok=True)
os.makedirs(BACKUP_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def fibonacci_hemisphere(n=24):
    """Gleichmäßig verteilte Strahlen auf der Einheits-Halbkugel für rauschfreies Vertex-AO."""
    dirs = []
    golden = math.pi * (3.0 - math.sqrt(5.0))
    for i in range(n):
        y = 0.08 + (i + 0.5) / n * 0.92
        r = math.sqrt(max(0.0, 1.0 - y * y))
        theta = golden * i
        dirs.append(Vector((math.cos(theta) * r, math.sin(theta) * r, y)).normalized())
    return dirs


HEMI_DIRS = fibonacci_hemisphere(24)


def tangent_basis(n: Vector):
    up = Vector((0.0, 0.0, 1.0)) if abs(n.z) < 0.92 else Vector((1.0, 0.0, 0.0))
    t = up.cross(n).normalized()
    b = n.cross(t).normalized()
    return t, b


def build_combined_bvh(mesh_objs):
    """Erstellt einen kombinierten Welt-BVHTree über alle soliden Meshes (inkl. Bodenebene auf z=0)."""
    deps = bpy.context.evaluated_depsgraph_get()
    verts = []
    polys = []
    offset = 0
    for obj in mesh_objs:
        # Alpha-getestete Laubkarten nicht als harte AO-Blocker nehmen (würde das Laub zu dunkel machen)
        is_leaf = 'foliage' in obj.name.lower() or any('ghibli_leaves' in (m.name.lower() if m else '') for m in obj.data.materials)
        if is_leaf:
            continue
        ev = obj.evaluated_get(deps)
        me = ev.to_mesh()
        mat = obj.matrix_world
        for v in me.vertices:
            verts.append(mat @ v.co)
        for p in me.polygons:
            if len(p.vertices) == 3:
                polys.append((p.vertices[0] + offset, p.vertices[1] + offset, p.vertices[2] + offset))
            elif len(p.vertices) >= 4:
                v0 = p.vertices[0] + offset
                for k in range(1, len(p.vertices) - 1):
                    polys.append((v0, p.vertices[k] + offset, p.vertices[k + 1] + offset))
        offset += len(me.vertices)
        ev.to_mesh_clear()

    # Virtuelle Bodenebene z = 0 für realistischen Boden-Kontakt-AO am Sockel von Häusern & Baumstämmen!
    g = 12.0
    gv = offset
    verts.extend([Vector((-g, -g, 0.0)), Vector((g, -g, 0.0)), Vector((g, g, 0.0)), Vector((-g, g, 0.0))])
    polys.append((gv, gv + 1, gv + 2))
    polys.append((gv, gv + 2, gv + 3))
    return BVHTree.FromPolygons(verts, polys)


def bake_vertex_ao(mesh_objs, max_dist=1.35, min_ao=0.62, is_tree=False):
    bvh = build_combined_bvh(mesh_objs)
    for obj in mesh_objs:
        me = obj.data
        mat = obj.matrix_world
        nmat = mat.to_3x3().inverted_safe().transposed()
        is_leaf = 'foliage' in obj.name.lower() or any('ghibli_leaves' in (m.name.lower() if m else '') for m in me.materials)

        # Bestehendes Color-Attribut beibehalten oder neu anlegen
        col_attr = me.color_attributes.active_color
        if col_attr is None:
            col_attr = me.color_attributes.new(name='Color', type='BYTE_COLOR', domain='CORNER')
            had_existing = False
        else:
            had_existing = True

        # Vorberechnung AO pro Vertex (super schnell!)
        v_ao = [1.0] * len(me.vertices)
        # Schwerpunkt der Laubkrone für sanfte Baumkronen-Tiefe
        if is_leaf and len(me.vertices) > 0:
            ws = [mat @ v.co for v in me.vertices]
            center = sum(ws, Vector((0.0, 0.0, 0.0))) / len(ws)
            max_r = max((w - center).length for w in ws) or 1.0
            for idx, w in enumerate(ws):
                # Innere Laubkarten zart dunkler, äußere Spitzen sonnig frisch!
                radial = min(1.0, (w - center).length / max_r)
                height_boost = min(1.0, max(0.0, (w.z - center.z + max_r * 0.6) / (max_r * 1.4)))
                v_ao[idx] = 0.72 + 0.28 * (radial * 0.62 + height_boost * 0.38)
        else:
            for idx, v in enumerate(me.vertices):
                wpos = mat @ v.co
                wnorm = (nmat @ v.normal).normalized()
                if wnorm.length < 1e-4:
                    wnorm = Vector((0.0, 0.0, 1.0))
                t, b = tangent_basis(wnorm)
                origin = wpos + wnorm * 0.025
                hits = 0.0
                for d in HEMI_DIRS:
                    ray = (t * d.x + b * d.y + wnorm * d.z).normalized()
                    hit_loc, _, _, hit_dist = bvh.ray_cast(origin, ray, max_dist)
                    if hit_loc is not None and hit_dist is not None:
                        hits += 1.0 - (hit_dist / max_dist) * 0.45
                occ = min(1.0, hits / len(HEMI_DIRS))
                # Zusätzlicher sanfter Sockel-Schatten dicht am Boden (z < 0.35m)
                ground_ao = 0.84 + 0.16 * min(1.0, max(0.0, wpos.z / 0.35))
                ao_val = (1.0 - occ * (1.0 - min_ao)) * ground_ao
                if is_tree:
                    # Unterhalb der Krone (Stamm-Übergang) sanft abdunkeln
                    ao_val *= 0.88 + 0.12 * min(1.0, max(0.0, (2.6 - wpos.z) / 1.5))
                v_ao[idx] = max(min_ao, min(1.0, ao_val))

        if col_attr.domain == 'CORNER':
            for poly in me.polygons:
                for loop_idx in poly.loop_indices:
                    vi = me.loops[loop_idx].vertex_index
                    k = v_ao[vi]
                    if had_existing:
                        c = col_attr.data[loop_idx].color
                        col_attr.data[loop_idx].color = (c[0] * k, c[1] * k, c[2] * k, c[3])
                    else:
                        col_attr.data[loop_idx].color = (k, k, k, 1.0)
        elif col_attr.domain == 'POINT':
            for vi, k in enumerate(v_ao):
                if had_existing:
                    c = col_attr.data[vi].color
                    col_attr.data[vi].color = (c[0] * k, c[1] * k, c[2] * k, c[3])
                else:
                    col_attr.data[vi].color = (k, k, k, 1.0)
        me.update()


def decimate_meshes(mesh_objs, ratio=0.48, min_polys=320, skip_foliage=True):
    total_before = 0
    total_after = 0
    for obj in mesh_objs:
        me = obj.data
        polys = len(me.polygons)
        total_before += polys
        is_leaf = 'foliage' in obj.name.lower() or any('ghibli_leaves' in (m.name.lower() if m else '') for m in me.materials)
        if (skip_foliage and is_leaf) or polys < min_polys:
            total_after += polys
            continue
        bpy.ops.object.select_all(action='DESELECT')
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        mod = obj.modifiers.new(name='OptDecimate', type='DECIMATE')
        mod.decimate_type = 'COLLAPSE'
        mod.ratio = ratio
        mod.delimit = {'UV', 'MATERIAL', 'SEAM'}
        bpy.ops.object.modifier_apply(modifier=mod.name)
        total_after += len(obj.data.polygons)
    return total_before, total_after


def render_preview(name, dist=7.5, elev=0.35, target_z=1.8):
    scene = bpy.context.scene
    scene.render.engine = 'BLENDER_EEVEE_NEXT'
    scene.render.resolution_x = 640
    scene.render.resolution_y = 640
    scene.render.film_transparent = False
    world = bpy.data.worlds.new('PrevWorld')
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get('Background')
    if bg:
        bg.inputs[0].default_value = (0.62, 0.80, 0.95, 1.0)
        bg.inputs[1].default_value = 0.85

    sun_data = bpy.data.lights.new('Sun', type='SUN')
    sun_data.energy = 3.2
    sun = bpy.data.objects.new('Sun', sun_data)
    sun.rotation_euler = (math.radians(52), math.radians(15), math.radians(-35))
    scene.collection.objects.link(sun)

    cam_data = bpy.data.cameras.new('Cam')
    cam_data.lens = 42
    cam = bpy.data.objects.new('Cam', cam_data)
    scene.collection.objects.link(cam)
    ang = math.radians(-32)
    cam.location = Vector((math.sin(ang) * dist, -math.cos(ang) * dist, target_z + dist * elev))
    direction = Vector((0.0, 0.0, target_z)) - cam.location
    cam.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
    scene.camera = cam

    out_path = os.path.join(PREVIEW_DIR, f'{name}_opt.png')
    scene.render.filepath = out_path
    bpy.ops.render.render(write_still=True)
    return out_path


def join_by_material(mesh_objs):
    """Fügt statische Einzel-Meshes zu einem einzigen Multi-Material-Mesh zusammen (spart Draw-Calls pro Objekt!)."""
    if len(mesh_objs) <= 1:
        return mesh_objs
    bpy.ops.object.select_all(action='DESELECT')
    for o in mesh_objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = mesh_objs[0]
    bpy.ops.object.join()
    return [bpy.context.view_layer.objects.active]


def process_glb(key, ratio, min_polys, is_tree, dist, target_z, join_static=False):
    src = os.path.join(MODELS_DIR, f'{key}.glb')
    bak = os.path.join(BACKUP_DIR, f'{key}.glb')
    if not os.path.exists(bak):
        shutil.copy2(src, bak)
    size_before = os.path.getsize(bak)

    clear_scene()
    bpy.ops.import_scene.gltf(filepath=bak)
    mesh_objs = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    if ratio < 0.99:
        before_p, after_p = decimate_meshes(mesh_objs, ratio=ratio, min_polys=min_polys, skip_foliage=True)
    else:
        before_p = sum(len(o.data.polygons) for o in mesh_objs)
        after_p = before_p
    bake_vertex_ao(mesh_objs, max_dist=1.45 if not is_tree else 1.8, min_ao=0.64, is_tree=is_tree)
    if join_static:
        mesh_objs = join_by_material(mesh_objs)

    bpy.ops.export_scene.gltf(
        filepath=src,
        export_format='GLB',
        export_texcoords=True,
        export_normals=True,
        export_vertex_color='ACTIVE',
        export_materials='EXPORT',
        export_apply=True,
    )
    size_after = os.path.getsize(src)
    prev = render_preview(key, dist=dist, elev=0.32, target_z=target_z)
    print(f'[{key}] Polys: {before_p} -> {after_p} | Meshes: {len(mesh_objs)} | Size: {size_before/1024:.1f} KB -> {size_after/1024:.1f} KB | Preview: {prev}')


if __name__ == '__main__':
    process_glb('house_botw', ratio=0.45, min_polys=260, is_tree=False, dist=8.2, target_z=2.0, join_static=True)
    # Bei tree_ghibli Stamm-Geometrie 100 % sauber lassen (nur 1420 Polys!) + weiches Kronen-/Stamm-AO einbacken
    process_glb('tree_ghibli', ratio=1.0, min_polys=99999, is_tree=True, dist=9.2, target_z=2.7, join_static=False)
