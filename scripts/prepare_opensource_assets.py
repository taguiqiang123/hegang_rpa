import json
import logging
import math
import os
import shutil
import bpy
import bmesh
from mathutils import Matrix, Vector

logging.disable(logging.CRITICAL)

SCRATCH = r"C:\Users\admin\.gemini\antigravity\brain\dce0345c-c69d-4f94-9f49-21416066bc01\scratch\assets_inspect"
OUT_MODELS = r"d:\home\gta\public\models"
OUT_TEX = r"d:\home\gta\public\textures"
os.makedirs(OUT_MODELS, exist_ok=True)
os.makedirs(OUT_TEX, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def downscale_images(max_dim=512):
    for img in bpy.data.images:
        if img.size[0] > max_dim or img.size[1] > max_dim:
            w, h = img.size[0], img.size[1]
            scale = max_dim / max(w, h)
            img.scale(max(16, int(w * scale)), max(16, int(h * scale)))


def purge_unused_and_templates(keep_set):
    for o in list(bpy.data.objects):
        if o not in keep_set:
            bpy.data.objects.remove(o, do_unlink=True)
    for _ in range(3):
        bpy.ops.outliner.orphans_purge(do_recursive=True)


def export_glb(filepath, apply_mods=False):
    downscale_images(512)
    bpy.ops.export_scene.gltf(
        filepath=filepath,
        export_format="GLB",
        export_yup=True,
        export_apply=apply_mods,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_animations=False,
        export_draco_mesh_compression_enable=False,
        export_image_format="JPEG",
        export_jpeg_quality=78,
    )
    print(f"[GLB] {os.path.basename(filepath)} -> {os.path.getsize(filepath)/1024:.1f} KB")


def scene_bbox():
    bpy.context.view_layer.update()
    xs, ys, zs = [], [], []
    for o in bpy.context.scene.objects:
        if o.type != "MESH":
            continue
        for c in o.bound_box:
            wc = o.matrix_world @ Vector(c)
            xs.append(wc.x)
            ys.append(wc.y)
            zs.append(wc.z)
    return Vector((min(xs), min(ys), min(zs))), Vector((max(xs), max(ys), max(zs)))


def create_gable_roof(width, depth, ridge_h, wall_top_z, roof_color, snow=True):
    roof_mat = bpy.data.materials.new("RoofMetal")
    roof_mat.use_nodes = True
    bsdf = roof_mat.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*roof_color, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.55
    bsdf.inputs["Metallic"].default_value = 0.25

    snow_mat = bpy.data.materials.new("RoofSnow")
    snow_mat.use_nodes = True
    s_bsdf = snow_mat.node_tree.nodes["Principled BSDF"]
    s_bsdf.inputs["Base Color"].default_value = (0.91, 0.95, 0.99, 1.0)
    s_bsdf.inputs["Roughness"].default_value = 0.88

    along_x = width >= depth
    span = depth if along_x else width
    length = width if along_x else depth

    def add_prism(name, mat, z_off, pad):
        mesh = bpy.data.meshes.new(name)
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.collection.objects.link(obj)
        obj.data.materials.append(mat)
        bm = bmesh.new()
        hs = span / 2.0 + pad
        hl = length / 2.0 + pad
        v1 = bm.verts.new((-hl, -hs, 0))
        v2 = bm.verts.new((hl, -hs, 0))
        v3 = bm.verts.new((hl, hs, 0))
        v4 = bm.verts.new((-hl, hs, 0))
        v5 = bm.verts.new((-hl, 0, ridge_h))
        v6 = bm.verts.new((hl, 0, ridge_h))
        bm.faces.new((v1, v2, v6, v5))
        bm.faces.new((v3, v4, v5, v6))
        bm.faces.new((v1, v5, v4))
        bm.faces.new((v2, v3, v6))
        bm.faces.new((v4, v3, v2, v1))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(mesh)
        bm.free()
        if not along_x:
            obj.rotation_euler = (0, 0, math.pi / 2)
        obj.location = (0, 0, wall_top_z + z_off)
        return obj

    r1 = add_prism("GableRoof", roof_mat, -0.05, 0.25)
    out = [r1]
    if snow:
        r2 = add_prism("RoofSnowCap", snow_mat, 0.14, 0.28)
        out.append(r2)
    return out


def assemble_polyhaven_apartment(out_path, floors=4, nx=5, ny=4, use_brick=False, roof_color=(0.14, 0.28, 0.42)):
    clear_scene()
    bpy.ops.import_scene.gltf(
        filepath=os.path.join(SCRATCH, "ph_apt", "modular_urban_apartments_facade_1k.gltf"),
        loglevel=50,
    )

    if use_brick:
        plaster_mat = next((m for m in bpy.data.materials if "plaster" in m.name.lower()), None)
        if plaster_mat and plaster_mat.use_nodes:
            brick_dir = os.path.join(SCRATCH, "ph_tex", "brick_wall")
            diff_img = bpy.data.images.load(os.path.join(brick_dir, "Diffuse.jpg"))
            nor_img = bpy.data.images.load(os.path.join(brick_dir, "nor_gl.jpg"))
            nor_img.colorspace_settings.name = "Non-Color"
            rough_img = bpy.data.images.load(os.path.join(brick_dir, "Rough.jpg"))
            rough_img.colorspace_settings.name = "Non-Color"
            for node in plaster_mat.node_tree.nodes:
                if node.type == "TEX_IMAGE" and node.image:
                    iname = node.image.name.lower()
                    if "diff" in iname:
                        node.image = diff_img
                    elif "nor" in iname:
                        node.image = nor_img
                    elif "arm" in iname or "rough" in iname:
                        node.image = rough_img

    templates = {o.name: o for o in bpy.data.objects}
    root_empty = bpy.data.objects.new("BuildingRoot", None)
    bpy.context.collection.objects.link(root_empty)
    created = {root_empty}

    def place_mod(names, x, y, z, rot_z=0.0):
        for name in names:
            src = templates.get(name)
            if not src:
                continue
            dup = src.copy()
            dup.data = src.data
            dup.parent = root_empty
            bpy.context.collection.objects.link(dup)
            dup.location = (x, y, z)
            dup.rotation_euler = (0, 0, rot_z)
            created.add(dup)

    W = nx * 3.0
    D = ny * 3.0

    def place_ring(z, seg_fn):
        for i in range(nx):
            x = -W / 2.0 + (i + 1) * 3.0
            place_mod(seg_fn("front", i, nx), x, -D / 2.0, z, 0.0)
            place_mod(seg_fn("back", i, nx), -W / 2.0 + i * 3.0, D / 2.0, z, math.pi)
        for j in range(ny):
            y = -D / 2.0 + (j + 1) * 3.0
            place_mod(seg_fn("right", j, ny), W / 2.0, y, z, math.pi / 2.0)
            place_mod(seg_fn("left", j, ny), -W / 2.0, -D / 2.0 + j * 3.0, z, -math.pi / 2.0)

    place_ring(0.0, lambda s, i, c: ["base_standard_01"])

    def ground_seg(side, idx, cnt):
        if side in ("front", "back") and idx == cnt // 2:
            return ["wall_door_centered_large_01", "door_centered_large_01"]
        return ["wall_window_centered_double_01", "window_centered_double_01"]

    place_ring(0.75, ground_seg)
    place_ring(3.75, lambda s, i, c: ["cornice_standard_standard_01"])

    cur_z = 3.95
    for fl in range(1, floors):
        def upper_seg(side, idx, cnt, fl=fl):
            if fl == floors - 1:
                return ["wall_window_centered_large_03", "window_centered_large_03"]
            return ["wall_window_centered_large_02", "window_centered_large_02"]

        place_ring(cur_z, upper_seg)
        cur_z += 3.0
        place_ring(cur_z, lambda s, i, c: ["cornice_standard_standard_01"])
        cur_z += 0.20

    place_ring(cur_z, lambda s, i, c: ["crown_standard_standard_01"])
    top_z = cur_z + 0.75

    pier = templates.get("wall_pier_corner_01")
    if pier:
        for cx in [-W / 2.0, W / 2.0]:
            for cy in [-D / 2.0, D / 2.0]:
                for z_p in [0.75 + k * 3.2 for k in range(floors)]:
                    dup = pier.copy()
                    dup.data = pier.data
                    dup.parent = root_empty
                    bpy.context.collection.objects.link(dup)
                    dup.location = (cx, cy, z_p)
                    created.add(dup)

    back_mat = bpy.data.materials.new("InteriorDark")
    back_mat.use_nodes = True
    back_mat.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.04, 0.045, 0.055, 1.0)
    back_mat.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.9
    bm = bmesh.new()
    bmesh.ops.create_cube(
        bm,
        size=1.0,
        matrix=Matrix.Translation((0, 0, top_z / 2.0)) @ Matrix.Diagonal((W - 0.5, D - 0.5, top_z - 0.2, 1)),
    )
    im = bpy.data.meshes.new("InteriorCore")
    io = bpy.data.objects.new("InteriorCore", im)
    io.parent = root_empty
    bpy.context.collection.objects.link(io)
    io.data.materials.append(back_mat)
    bm.to_mesh(im)
    bm.free()
    created.add(io)

    for r in create_gable_roof(W, D, 2.3, top_z - 0.15, roof_color, snow=True):
        r.parent = root_empty
        created.add(r)

    purge_unused_and_templates(created)
    mn, mx = scene_bbox()
    export_glb(out_path, apply_mods=False)
    return {
        "width": round(mx.x - mn.x, 2),
        "depth": round(mx.y - mn.y, 2),
        "height": round(mx.z - mn.z, 2),
    }


def assemble_polyhaven_factory(out_path):
    clear_scene()
    bpy.ops.import_scene.gltf(
        filepath=os.path.join(SCRATCH, "ph_fac", "modular_factory_facade_1k.gltf"),
        loglevel=50,
    )
    templates = {o.name: o for o in bpy.data.objects}
    root_empty = bpy.data.objects.new("FactoryRoot", None)
    bpy.context.collection.objects.link(root_empty)
    created = {root_empty}

    def place(names, x, y, z, rot_z=0.0):
        for n in names:
            src = templates.get(n)
            if not src:
                continue
            dup = src.copy()
            dup.data = src.data
            dup.parent = root_empty
            bpy.context.collection.objects.link(dup)
            dup.location = (x, y, z)
            dup.rotation_euler = (0, 0, rot_z)
            created.add(dup)

    W, D = 18.0, 12.0
    for i in range(6):
        place(["base_standard_standard_01"], -W / 2 + (i + 1) * 3.0, -D / 2, 0.0, 0.0)
        place(["base_standard_standard_01"], -W / 2 + i * 3.0, D / 2, 0.0, math.pi)
    for j in range(4):
        place(["base_standard_standard_01"], W / 2, -D / 2 + (j + 1) * 3.0, 0.0, math.pi / 2)
        place(["base_standard_standard_01"], -W / 2, -D / 2 + j * 3.0, 0.0, -math.pi / 2)

    place(["wall_garage_centered_01", "door_garage_centered_01"], 3.0, -D / 2, 0.75, 0.0)
    for x in [-6.0, -3.0, 6.0, 9.0]:
        place(["wall_window_tall_large_01", "window_tall_large_01"], x, -D / 2, 0.75, 0.0)
    for i in range(6):
        place(["wall_window_tall_large_01", "window_tall_large_01"], -W / 2 + i * 3.0, D / 2, 0.75, math.pi)
    for j in range(4):
        place(["wall_window_tall_large_01", "window_tall_large_01"], W / 2, -D / 2 + (j + 1) * 3.0, 0.75, math.pi / 2)
        place(["wall_window_tall_large_01", "window_tall_large_01"], -W / 2, -D / 2 + j * 3.0, 0.75, -math.pi / 2)

    for i in range(6):
        place(["wall_window_tall_large_02", "window_tall_large_02"], -W / 2 + (i + 1) * 3.0, -D / 2, 3.75, 0.0)
        place(["wall_window_tall_large_02", "window_tall_large_02"], -W / 2 + i * 3.0, D / 2, 3.75, math.pi)
        place(["cornice01_standard_standard_01"], -W / 2 + (i + 1) * 3.0, -D / 2, 6.75, 0.0)
        place(["cornice01_standard_standard_01"], -W / 2 + i * 3.0, D / 2, 6.75, math.pi)
        place(["crown_standard_standard_01"], -W / 2 + (i + 1) * 3.0, -D / 2, 6.9, 0.0)
        place(["crown_standard_standard_01"], -W / 2 + i * 3.0, D / 2, 6.9, math.pi)
    for j in range(4):
        place(["wall_window_tall_large_02", "window_tall_large_02"], W / 2, -D / 2 + (j + 1) * 3.0, 3.75, math.pi / 2)
        place(["wall_window_tall_large_02", "window_tall_large_02"], -W / 2, -D / 2 + j * 3.0, 3.75, -math.pi / 2)
        place(["cornice01_standard_standard_01"], W / 2, -D / 2 + (j + 1) * 3.0, 6.75, math.pi / 2)
        place(["cornice01_standard_standard_01"], -W / 2, -D / 2 + j * 3.0, 6.75, -math.pi / 2)
        place(["crown_standard_standard_01"], W / 2, -D / 2 + (j + 1) * 3.0, 6.9, math.pi / 2)
        place(["crown_standard_standard_01"], -W / 2, -D / 2 + j * 3.0, 6.9, -math.pi / 2)

    back_mat = bpy.data.materials.new("CoreDark")
    back_mat.use_nodes = True
    back_mat.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.05, 0.05, 0.06, 1.0)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Translation((0, 0, 3.6)) @ Matrix.Diagonal((W - 0.5, D - 0.5, 6.9, 1)))
    im = bpy.data.meshes.new("Core")
    io = bpy.data.objects.new("Core", im)
    io.parent = root_empty
    bpy.context.collection.objects.link(io)
    io.data.materials.append(back_mat)
    bm.to_mesh(im)
    bm.free()
    created.add(io)

    chim_mat = bpy.data.materials.new("Smokestack")
    chim_mat.use_nodes = True
    chim_mat.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.36, 0.22, 0.19, 1.0)
    chim_mat.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.85
    cbm = bmesh.new()
    bmesh.ops.create_cone(
        cbm,
        cap_ends=True,
        segments=16,
        radius1=1.1,
        radius2=0.72,
        depth=12.0,
        matrix=Matrix.Translation((5.5, 2.5, 12.5)),
    )
    cm = bpy.data.meshes.new("Smokestack")
    co = bpy.data.objects.new("Smokestack", cm)
    co.parent = root_empty
    bpy.context.collection.objects.link(co)
    co.data.materials.append(chim_mat)
    cbm.to_mesh(cm)
    cbm.free()
    created.add(co)

    for r in create_gable_roof(W, D, 2.0, 7.1, (0.20, 0.24, 0.29), snow=True):
        r.parent = root_empty
        created.add(r)

    purge_unused_and_templates(created)
    mn, mx = scene_bbox()
    export_glb(out_path, apply_mods=False)
    return {
        "width": round(mx.x - mn.x, 2),
        "depth": round(mx.y - mn.y, 2),
        "height": round(mx.z - mn.z, 2),
    }


def normalize_quaternius_building(src_path, out_path, target_width, max_height=25.0):
    clear_scene()
    bpy.ops.import_scene.gltf(filepath=src_path, loglevel=50)
    mn, mx = scene_bbox()
    cur_w = max(0.01, mx.x - mn.x)
    cur_h = max(0.01, mx.z - mn.z)
    scale = min(target_width / cur_w, max_height / cur_h)
    cx = (mn.x + mx.x) / 2.0
    cy = (mn.y + mx.y) / 2.0
    min_z = mn.z

    for o in bpy.data.objects:
        if o.parent is None:
            o.location = ((o.location.x - cx) * scale, (o.location.y - cy) * scale, (o.location.z - min_z) * scale)
            o.scale = (o.scale.x * scale, o.scale.y * scale, o.scale.z * scale)

    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.make_single_user(object=True, obdata=True)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    mn2, mx2 = scene_bbox()
    export_glb(out_path, apply_mods=False)
    return {
        "width": round(mx2.x - mn2.x, 2),
        "depth": round(mx2.y - mn2.y, 2),
        "height": round(mx2.z - mn2.z, 2),
    }


def optimize_polyhaven_tree(out_path):
    clear_scene()
    bpy.ops.import_scene.gltf(filepath=os.path.join(SCRATCH, "ph_tree", "fir_tree_01_1k.gltf"), loglevel=50)
    keep = bpy.data.objects.get("fir_tree_01_b_LOD0")
    purge_unused_and_templates({keep})
    keep.location = (0, 0, 0)
    mod = keep.modifiers.new("Decimate", "DECIMATE")
    mod.ratio = 0.006
    bpy.context.view_layer.objects.active = keep
    bpy.ops.object.modifier_apply(modifier="Decimate")

    mn, mx = scene_bbox()
    scale = 8.5 / max(0.01, mx.z - mn.z)
    keep.scale = (scale, scale, scale)
    keep.location = (0, 0, -mn.z * scale)
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    print("Tree tris after decimate:", len(keep.data.polygons))
    export_glb(out_path, apply_mods=True)


def optimize_polyhaven_lamp(out_path):
    clear_scene()
    bpy.ops.import_scene.gltf(filepath=os.path.join(SCRATCH, "ph_lamp", "street_lamp_01_1k.gltf"), loglevel=50)
    lamp = [o for o in bpy.data.objects if o.type == "MESH"][0]
    mod = lamp.modifiers.new("Decimate", "DECIMATE")
    mod.ratio = 0.22
    bpy.context.view_layer.objects.active = lamp
    bpy.ops.object.modifier_apply(modifier="Decimate")
    mn, mx = scene_bbox()
    scale = 5.0 / max(0.01, mx.z - mn.z)
    lamp.scale = (scale, scale, scale)
    lamp.location = (0, 0, -mn.z * scale)
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    bulb_mat = bpy.data.materials.new("LampBulb")
    bulb_mat.use_nodes = True
    bsdf = bulb_mat.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (1.0, 0.92, 0.72, 1.0)
    bsdf.inputs["Emission Color"].default_value = (1.0, 0.85, 0.52, 1.0)
    bsdf.inputs["Emission Strength"].default_value = 1.6
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.14, matrix=Matrix.Translation((0, 0, 4.35)))
    bm_m = bpy.data.meshes.new("LampBulbMesh")
    bm_o = bpy.data.objects.new("LampBulb", bm_m)
    bpy.context.collection.objects.link(bm_o)
    bm_o.data.materials.append(bulb_mat)
    bm.to_mesh(bm_m)
    bm.free()

    export_glb(out_path, apply_mods=True)


def render_assembled_preview(catalog):
    clear_scene()
    world = bpy.data.worlds.new("W")
    bpy.context.scene.world = world
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.75, 0.82, 0.90, 1)
    light_d = bpy.data.lights.new("Sun", "SUN")
    light_d.energy = 3.2
    light_o = bpy.data.objects.new("Sun", light_d)
    bpy.context.collection.objects.link(light_o)
    light_o.rotation_euler = (0.75, 0.2, 0.6)

    models = [
        ("bld_ph_plaster.glb", -24, 0),
        ("bld_ph_brick.glb", -4, 0),
        ("bld_ph_heating.glb", 18, 0),
        ("bld_q_brick.glb", -22, -20),
        ("bld_q_dormer.glb", 2, -20),
        ("bld_q_apt4.glb", 24, -20),
    ]
    for fn, x, y in models:
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=os.path.join(OUT_MODELS, fn), loglevel=50)
        for r in [o for o in bpy.data.objects if o not in before and o.parent is None]:
            r.location = (x, y, 0)

    cam_d = bpy.data.cameras.new("Cam")
    cam_o = bpy.data.objects.new("Cam", cam_d)
    bpy.context.collection.objects.link(cam_o)
    cam_o.location = (0, -68, 22)
    cam_o.rotation_euler = (math.radians(74), 0, 0)
    bpy.context.scene.camera = cam_o
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = 1400
    scene.render.resolution_y = 750
    scene.render.filepath = os.path.join(SCRATCH, "preview_assembled_buildings.png")
    bpy.ops.render.render(write_still=True)


def main():
    catalog = {}

    catalog["bld_ph_plaster"] = assemble_polyhaven_apartment(
        os.path.join(OUT_MODELS, "bld_ph_plaster.glb"),
        floors=5,
        nx=6,
        ny=4,
        use_brick=False,
        roof_color=(0.15, 0.28, 0.42),
    )
    catalog["bld_ph_brick"] = assemble_polyhaven_apartment(
        os.path.join(OUT_MODELS, "bld_ph_brick.glb"),
        floors=4,
        nx=5,
        ny=4,
        use_brick=True,
        roof_color=(0.42, 0.16, 0.14),
    )
    catalog["bld_ph_heating"] = assemble_polyhaven_factory(os.path.join(OUT_MODELS, "bld_ph_heating.glb"))

    q_specs = [
        ("bld_q_dormer", os.path.join(SCRATCH, "bld_q2", "Building1_Large.glb"), 24.0, 20.0),
        ("bld_q_brick", os.path.join(SCRATCH, "bld_q2", "Building2_Large.glb"), 20.0, 22.0),
        ("bld_q_civic", os.path.join(SCRATCH, "bld_q2", "Building3_Big.glb"), 18.0, 22.0),
        ("bld_q_house", os.path.join(SCRATCH, "bld_q2", "House1.glb"), 14.0, 16.0),
        ("bld_q_apt4", os.path.join(SCRATCH, "bld_q3", "4Story_Wide_2Doors_Roof_Mat.glb"), 22.0, 20.0),
        ("bld_q_balcony", os.path.join(SCRATCH, "bld_q3", "3Story_Balcony_Mat.glb"), 12.0, 20.0),
        ("bld_q_shop", os.path.join(SCRATCH, "bld_q3", "2Story_Sign_Mat.glb"), 13.0, 15.0),
        ("bld_q_stack6", os.path.join(SCRATCH, "bld_q3", "6Story_Stack_Mat.glb"), 12.0, 26.0),
    ]
    for key, src, tw, mh in q_specs:
        catalog[key] = normalize_quaternius_building(src, os.path.join(OUT_MODELS, f"{key}.glb"), tw, mh)

    with open(os.path.join(OUT_MODELS, "buildings_catalog.json"), "w", encoding="utf-8") as f:
        json.dump(catalog, f, indent=2)
    print("CATALOG:", json.dumps(catalog, indent=2))

    optimize_polyhaven_tree(os.path.join(OUT_MODELS, "fir_tree.glb"))
    optimize_polyhaven_lamp(os.path.join(OUT_MODELS, "streetlamp.glb"))

    char_copies = {
        "player.glb": "rpm_2.glb",
        "ped_1.glb": "Thanh.glb",
        "ped_2.glb": "Tham.glb",
        "ped_3.glb": "readyplayer.glb",
        "ped_4.glb": "rpm_6.glb",
        "anim_m_idle.glb": "M_Idle.glb",
        "anim_m_walk.glb": "M_Walk.glb",
        "anim_m_run.glb": "M_Run.glb",
        "anim_f_idle.glb": "F_Idle.glb",
        "anim_f_walk.glb": "F_Walk.glb",
    }
    for dst, src in char_copies.items():
        shutil.copy2(os.path.join(SCRATCH, "chars", src), os.path.join(OUT_MODELS, dst))

    for tex_folder in ["asphalt_snow", "sidewalk", "brick_wall", "concrete_panels"]:
        dst_dir = os.path.join(OUT_TEX, tex_folder)
        os.makedirs(dst_dir, exist_ok=True)
        for fn in os.listdir(os.path.join(SCRATCH, "ph_tex", tex_folder)):
            shutil.copy2(os.path.join(SCRATCH, "ph_tex", tex_folder, fn), os.path.join(dst_dir, fn))

    render_assembled_preview(catalog)


if __name__ == "__main__":
    main()
