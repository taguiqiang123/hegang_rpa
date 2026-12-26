import math
import os
import random
import bpy
import bmesh
from mathutils import Matrix, Vector

OUT_DIR = r"d:\home\gta\public\models"
os.makedirs(OUT_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(name, color, roughness=0.6, metallic=0.0, coat=0.0, emission=None, emission_strength=0.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = coat
    if emission is not None and "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def append_mats(obj, mats):
    for m in mats:
        obj.data.materials.append(m)


def set_smooth(obj, angle_deg=42.0):
    mesh = obj.data
    for poly in mesh.polygons:
        poly.use_smooth = True
    bm = bmesh.new()
    bm.from_mesh(mesh)
    rad = math.radians(angle_deg)
    for e in bm.edges:
        if len(e.link_faces) == 2:
            e.smooth = e.calc_face_angle(0.0) <= rad
        else:
            e.smooth = False
    bm.to_mesh(mesh)
    bm.free()


def export_glb(filepath):
    bpy.ops.export_scene.gltf(
        filepath=filepath,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_animations=True,
        export_skins=True,
        export_nla_strips=True,
        export_animation_mode="NLA_TRACKS",
        export_draco_mesh_compression_enable=False,
    )
    size_kb = os.path.getsize(filepath) / 1024.0
    print(f"[EXPORTED] {filepath} ({size_kb:.1f} KB)")


def create_loft_tube(bm, rings, closed_ends=True):
    """Creates a smooth 3D lofted tube in Blender Z-up along arbitrary 3D center rings."""
    segs = 14
    ring_verts = []
    n_rings = len(rings)
    for r_i, ring in enumerate(rings):
        center, rx, ry = ring[0], ring[1], ring[2]
        # Estimate tangent for perpendicular cross-section, fallback to Z-up for mostly vertical tubes
        if n_rings > 1:
            p_prev = rings[max(0, r_i - 1)][0]
            p_next = rings[min(n_rings - 1, r_i + 1)][0]
            tangent = p_next - p_prev
            if tangent.length > 1e-4:
                tangent.normalize()
            else:
                tangent = Vector((0, 0, 1))
        else:
            tangent = Vector((0, 0, 1))

        # Keep human torso/limb rings horizontal when mostly vertical; align curved arms perpendicular to bend
        if abs(tangent.z) > 0.72:
            u = Vector((1, 0, 0))
            v = Vector((0, 1, 0))
        else:
            ref = Vector((0, 1, 0)) if abs(tangent.y) < 0.85 else Vector((0, 0, 1))
            u = ref.cross(tangent).normalized()
            v = tangent.cross(u).normalized()

        verts = []
        for i in range(segs):
            ang = (i / segs) * math.pi * 2.0
            offset = u * (math.cos(ang) * rx) + v * (math.sin(ang) * ry)
            verts.append(bm.verts.new(center + offset))
        ring_verts.append(verts)

    for r_idx in range(len(ring_verts) - 1):
        r0 = ring_verts[r_idx]
        r1 = ring_verts[r_idx + 1]
        for i in range(segs):
            ni = (i + 1) % segs
            bm.faces.new((r0[i], r0[ni], r1[ni], r1[i]))

    if closed_ends:
        bm.faces.new(list(reversed(ring_verts[0])))
        bm.faces.new(ring_verts[-1])
    return ring_verts


def build_humanoid_rigged(filepath, coat_color, is_player=True):
    clear_scene()

    coat_mat = make_mat("Coat", coat_color, roughness=0.82)
    fur_mat = make_mat("Fur", (0.28, 0.22, 0.17), roughness=0.95)
    pants_mat = make_mat("Pants", (0.11, 0.14, 0.20), roughness=0.85)
    skin_mat = make_mat("Skin", (0.86, 0.68, 0.56), roughness=0.68)
    boot_mat = make_mat("Boot", (0.08, 0.08, 0.10), roughness=0.65)
    glove_mat = make_mat("Glove", (0.14, 0.12, 0.11), roughness=0.75)
    eye_mat = make_mat("Eye", (0.05, 0.05, 0.06), roughness=0.2)
    button_mat = make_mat("Button", (0.72, 0.58, 0.24), roughness=0.35, metallic=0.8)

    arm_data = bpy.data.armatures.new("CharacterArmature")
    arm_obj = bpy.data.objects.new("Armature", arm_data)
    bpy.context.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")

    eb = arm_data.edit_bones

    def add_bone(name, head, tail, parent=None, connect=False):
        b = eb.new(name)
        b.head = Vector(head)
        b.tail = Vector(tail)
        if parent:
            b.parent = parent
            b.use_connect = connect
        return b

    hips = add_bone("Hips", (0, 0, 0.92), (0, 0, 1.04))
    spine = add_bone("Spine", (0, 0, 1.04), (0, 0, 1.24), hips, True)
    chest = add_bone("Chest", (0, 0, 1.24), (0, 0, 1.46), spine, True)
    neck = add_bone("Neck", (0, 0, 1.46), (0, 0, 1.54), chest, True)
    add_bone("Head", (0, 0, 1.54), (0, 0, 1.74), neck, True)

    upper_arm_l = add_bone("UpperArm.L", (0.21, 0, 1.42), (0.27, 0, 1.15), chest)
    add_bone("ForeArm.L", (0.27, 0, 1.15), (0.30, -0.04, 0.89), upper_arm_l, True)

    upper_arm_r = add_bone("UpperArm.R", (-0.21, 0, 1.42), (-0.27, 0, 1.15), chest)
    add_bone("ForeArm.R", (-0.27, 0, 1.15), (-0.30, -0.04, 0.89), upper_arm_r, True)

    thigh_l = add_bone("Thigh.L", (0.10, 0, 0.92), (0.10, 0, 0.50), hips)
    shin_l = add_bone("Shin.L", (0.10, 0, 0.50), (0.10, 0.02, 0.10), thigh_l, True)
    add_bone("Foot.L", (0.10, 0.02, 0.10), (0.10, -0.14, 0.04), shin_l, True)

    thigh_r = add_bone("Thigh.R", (-0.10, 0, 0.92), (-0.10, 0, 0.50), hips)
    shin_r = add_bone("Shin.R", (-0.10, 0, 0.50), (-0.10, 0.02, 0.10), thigh_r, True)
    add_bone("Foot.R", (-0.10, 0.02, 0.10), (-0.10, -0.14, 0.04), shin_r, True)

    bpy.ops.object.mode_set(mode="OBJECT")

    def make_mesh_part(name, mat, build_fn, weights_fn):
        mesh = bpy.data.meshes.new(name)
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.collection.objects.link(obj)
        obj.parent = arm_obj
        obj.data.materials.append(mat)

        bm = bmesh.new()
        build_fn(bm)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(mesh)
        bm.free()
        set_smooth(obj, 48.0)

        for v in mesh.vertices:
            wmap = weights_fn(v.co)
            for bname, w in wmap.items():
                if w <= 0.001:
                    continue
                vg = obj.vertex_groups.get(bname) or obj.vertex_groups.new(name=bname)
                vg.add([v.index], w, "REPLACE")

        mod = obj.modifiers.new("Armature", "ARMATURE")
        mod.object = arm_obj
        return obj

    def build_coat(bm):
        rings = [
            (Vector((0, 0.01, 0.66)), 0.22, 0.16),
            (Vector((0, 0.00, 0.80)), 0.20, 0.15),
            (Vector((0, -0.01, 0.94)), 0.18, 0.135),
            (Vector((0, -0.01, 1.08)), 0.165, 0.125),
            (Vector((0, -0.015, 1.24)), 0.19, 0.14),
            (Vector((0, -0.01, 1.38)), 0.22, 0.145),
            (Vector((0, 0.00, 1.46)), 0.19, 0.125),
            (Vector((0, 0.00, 1.50)), 0.085, 0.085),
        ]
        create_loft_tube(bm, rings, closed_ends=True)
        bmesh.ops.create_cube(
            bm,
            size=1.0,
            matrix=Matrix.Translation((0, -0.135, 1.08)) @ Matrix.Diagonal((0.045, 0.025, 0.78, 1)),
        )

    def weight_coat(co):
        z = co.z
        if z < 0.98:
            if co.x > 0.03:
                return {"Hips": 0.65, "Thigh.L": 0.35}
            elif co.x < -0.03:
                return {"Hips": 0.65, "Thigh.R": 0.35}
            return {"Hips": 1.0}
        elif z < 1.22:
            t = (z - 0.98) / 0.24
            return {"Hips": 1.0 - t, "Spine": t}
        else:
            t = min(1.0, (z - 1.22) / 0.22)
            return {"Spine": 1.0 - t, "Chest": t}

    make_mesh_part("TorsoCoat", coat_mat, build_coat, weight_coat)

    def build_collar(bm):
        rings = [
            (Vector((0, 0.00, 1.45)), 0.125, 0.125),
            (Vector((0, 0.01, 1.50)), 0.135, 0.135),
            (Vector((0, 0.01, 1.55)), 0.115, 0.115),
        ]
        create_loft_tube(bm, rings, closed_ends=True)

    make_mesh_part("FurCollar", fur_mat, build_collar, lambda co: {"Chest": 0.75, "Neck": 0.25})

    def build_buttons(bm):
        for bz in [0.95, 1.08, 1.21, 1.34]:
            bmesh.ops.create_icosphere(
                bm,
                subdivisions=1,
                radius=0.014,
                matrix=Matrix.Translation((0, -0.15, bz)) @ Matrix.Diagonal((1, 0.5, 1, 1)),
            )

    make_mesh_part("CoatButtons", button_mat, build_buttons, weight_coat)

    def build_head(bm):
        create_loft_tube(
            bm,
            [
                (Vector((0, 0, 1.46)), 0.056, 0.056),
                (Vector((0, 0, 1.56)), 0.052, 0.054),
            ],
        )
        res = bmesh.ops.create_uvsphere(bm, u_segments=20, v_segments=14, radius=0.105)
        for v in res["verts"]:
            co = v.co
            co.x *= 0.88
            co.y *= 1.02
            co.z *= 1.22
            if co.z < 0:
                jaw = max(0.55, 1.0 + co.z * 2.8)
                co.x *= jaw
                if co.y < 0:
                    co.y *= 0.92
            if co.y < -0.075 and abs(co.x) < 0.022 and -0.03 < co.z < 0.03:
                co.y -= 0.024 * (1.0 - abs(co.x) / 0.022)
            co.z += 1.645
            co.y -= 0.005

        for sx in [-0.088, 0.088]:
            bmesh.ops.create_icosphere(
                bm,
                subdivisions=1,
                radius=0.022,
                matrix=Matrix.Translation((sx, 0.01, 1.645)) @ Matrix.Diagonal((0.45, 0.8, 1.35, 1)),
            )

    make_mesh_part("HeadSkin", skin_mat, build_head, lambda co: {"Neck": 1.0} if co.z < 1.54 else {"Head": 1.0})

    def build_eyes(bm):
        for sx in [-0.032, 0.032]:
            bmesh.ops.create_icosphere(
                bm, subdivisions=1, radius=0.011, matrix=Matrix.Translation((sx, -0.095, 1.66))
            )

    make_mesh_part("Eyes", eye_mat, build_eyes, lambda co: {"Head": 1.0})

    def build_hat(bm):
        if is_player:
            res = bmesh.ops.create_uvsphere(bm, u_segments=18, v_segments=10, radius=0.114)
            for v in res["verts"]:
                if v.co.z < -0.02:
                    v.co.z = -0.02
                v.co.x *= 0.94
                v.co.y *= 1.08
                v.co.z = v.co.z * 0.95 + 1.685
            bmesh.ops.create_icosphere(
                bm,
                subdivisions=2,
                radius=0.06,
                matrix=Matrix.Translation((0, -0.092, 1.725)) @ Matrix.Diagonal((1.45, 0.48, 0.72, 1)),
            )
            for sx in [-0.105, 0.105]:
                bmesh.ops.create_icosphere(
                    bm,
                    subdivisions=2,
                    radius=0.055,
                    matrix=Matrix.Translation((sx, 0.01, 1.645)) @ Matrix.Diagonal((0.42, 1.05, 1.45, 1)),
                )
        else:
            res = bmesh.ops.create_uvsphere(bm, u_segments=16, v_segments=10, radius=0.108)
            for v in res["verts"]:
                if v.co.z < -0.015:
                    v.co.z = -0.015
                v.co.x *= 0.92
                v.co.y *= 1.06
                v.co.z = v.co.z * 1.05 + 1.68

    make_mesh_part("WinterHat", fur_mat if is_player else coat_mat, build_hat, lambda co: {"Head": 1.0})

    for side, sx, upper_b, fore_b in [
        ("L", 1, "UpperArm.L", "ForeArm.L"),
        ("R", -1, "UpperArm.R", "ForeArm.R"),
    ]:
        def build_arm(bm, sx=sx):
            rings = [
                (Vector((sx * 0.18, 0.0, 1.42)), 0.072, 0.072),
                (Vector((sx * 0.24, 0.0, 1.30)), 0.066, 0.066),
                (Vector((sx * 0.27, 0.0, 1.15)), 0.058, 0.058),
                (Vector((sx * 0.285, -0.02, 1.01)), 0.052, 0.052),
                (Vector((sx * 0.30, -0.04, 0.90)), 0.046, 0.046),
            ]
            create_loft_tube(bm, rings, closed_ends=True)

        def weight_arm(co, upper_b=upper_b, fore_b=fore_b):
            if co.z > 1.19:
                return {upper_b: 1.0}
            elif co.z > 1.11:
                t = (1.19 - co.z) / 0.08
                return {upper_b: 1.0 - t, fore_b: t}
            return {fore_b: 1.0}

        make_mesh_part(f"ArmSleeve.{side}", coat_mat, build_arm, weight_arm)

        def build_glove(bm, sx=sx):
            bmesh.ops.create_icosphere(
                bm,
                subdivisions=2,
                radius=0.048,
                matrix=Matrix.Translation((sx * 0.305, -0.048, 0.85)) @ Matrix.Diagonal((0.8, 0.95, 1.35, 1)),
            )

        make_mesh_part(f"Glove.{side}", glove_mat, build_glove, lambda co, fb=fore_b: {fb: 1.0})

    for side, sx, thigh_b, shin_b, foot_b in [
        ("L", 1, "Thigh.L", "Shin.L", "Foot.L"),
        ("R", -1, "Thigh.R", "Shin.R", "Foot.R"),
    ]:
        def build_leg(bm, sx=sx):
            rings = [
                (Vector((sx * 0.10, 0.0, 0.92)), 0.088, 0.088),
                (Vector((sx * 0.10, 0.0, 0.72)), 0.078, 0.078),
                (Vector((sx * 0.10, 0.0, 0.50)), 0.064, 0.064),
                (Vector((sx * 0.10, 0.01, 0.30)), 0.058, 0.058),
                (Vector((sx * 0.10, 0.02, 0.15)), 0.050, 0.050),
            ]
            create_loft_tube(bm, rings, closed_ends=True)

        def weight_leg(co, thigh_b=thigh_b, shin_b=shin_b):
            if co.z > 0.55:
                return {thigh_b: 1.0}
            elif co.z > 0.45:
                t = (0.55 - co.z) / 0.10
                return {thigh_b: 1.0 - t, shin_b: t}
            return {shin_b: 1.0}

        make_mesh_part(f"Leg.{side}", pants_mat, build_leg, weight_leg)

        def build_boot(bm, sx=sx):
            create_loft_tube(
                bm,
                [
                    (Vector((sx * 0.10, 0.02, 0.06)), 0.054, 0.062),
                    (Vector((sx * 0.10, 0.02, 0.17)), 0.056, 0.056),
                ],
            )
            bmesh.ops.create_icosphere(
                bm,
                subdivisions=2,
                radius=0.068,
                matrix=Matrix.Translation((sx * 0.10, -0.05, 0.048)) @ Matrix.Diagonal((0.88, 1.85, 0.72, 1)),
            )

        make_mesh_part(
            f"Boot.{side}",
            boot_mat,
            build_boot,
            lambda co, sb=shin_b, fb=foot_b: {sb: 1.0} if co.z > 0.12 else {fb: 1.0},
        )

    arm_obj.animation_data_create()

    def make_clip(name, frame_count, pose_fn):
        action = bpy.data.actions.new(name=name)
        arm_obj.animation_data.action = action
        if hasattr(action, "slots") and len(action.slots) == 0:
            slot = action.slots.new(id_type="OBJECT", name="ArmatureSlot")
            arm_obj.animation_data.action_slot = slot

        for f in range(1, frame_count + 1):
            t = ((f - 1) / frame_count) * math.pi * 2.0
            bpy.context.scene.frame_set(f)
            for pb in arm_obj.pose.bones:
                pb.rotation_mode = "XYZ"
                pb.rotation_euler = (0.0, 0.0, 0.0)
                pb.location = (0.0, 0.0, 0.0)
            pose_fn(arm_obj.pose.bones, t)
            for pb in arm_obj.pose.bones:
                pb.keyframe_insert(data_path="rotation_euler", frame=f)
                if pb.name == "Hips":
                    pb.keyframe_insert(data_path="location", frame=f)

        track = arm_obj.animation_data.nla_tracks.new()
        track.name = name
        strip = track.strips.new(name, 1, action)
        strip.action = action
        arm_obj.animation_data.action = None

    def pose_idle(pb, t):
        breath = math.sin(t) * 0.025
        pb["Chest"].rotation_euler = (breath, 0, 0)
        pb["Head"].rotation_euler = (-breath * 0.6, 0, math.sin(t * 0.5) * 0.05)
        pb["UpperArm.L"].rotation_euler = (-0.04, 0, -0.06)
        pb["UpperArm.R"].rotation_euler = (-0.04, 0, 0.06)
        pb["ForeArm.L"].rotation_euler = (-0.16, 0, 0)
        pb["ForeArm.R"].rotation_euler = (-0.16, 0, 0)

    def pose_walk(pb, t):
        s = math.sin(t)
        c = math.cos(t)
        pb["Hips"].location = (0, 0, abs(c) * 0.028 - 0.015)
        pb["Hips"].rotation_euler = (0.03, 0, s * 0.06)
        pb["Chest"].rotation_euler = (-0.04, 0, -s * 0.08)
        pb["Head"].rotation_euler = (0.03, 0, s * 0.03)

        pb["Thigh.L"].rotation_euler = (s * 0.52, 0, 0)
        pb["Thigh.R"].rotation_euler = (-s * 0.52, 0, 0)
        pb["Shin.L"].rotation_euler = (max(0.0, -c) * 0.58 + 0.05, 0, 0)
        pb["Shin.R"].rotation_euler = (max(0.0, c) * 0.58 + 0.05, 0, 0)
        pb["Foot.L"].rotation_euler = (s * 0.16, 0, 0)
        pb["Foot.R"].rotation_euler = (-s * 0.16, 0, 0)

        pb["UpperArm.L"].rotation_euler = (-s * 0.42, 0, -0.05)
        pb["UpperArm.R"].rotation_euler = (s * 0.42, 0, 0.05)
        pb["ForeArm.L"].rotation_euler = (-0.22 - max(0.0, s) * 0.25, 0, 0)
        pb["ForeArm.R"].rotation_euler = (-0.22 - max(0.0, -s) * 0.25, 0, 0)

    def pose_run(pb, t):
        s = math.sin(t)
        c = math.cos(t)
        pb["Hips"].location = (0, 0, abs(c) * 0.06 - 0.03)
        pb["Hips"].rotation_euler = (-0.14, 0, s * 0.09)
        pb["Chest"].rotation_euler = (-0.12, 0, -s * 0.14)
        pb["Head"].rotation_euler = (0.18, 0, s * 0.04)

        pb["Thigh.L"].rotation_euler = (s * 0.85, 0, 0)
        pb["Thigh.R"].rotation_euler = (-s * 0.85, 0, 0)
        pb["Shin.L"].rotation_euler = (max(0.0, -c) * 1.05 + 0.1, 0, 0)
        pb["Shin.R"].rotation_euler = (max(0.0, c) * 1.05 + 0.1, 0, 0)

        pb["UpperArm.L"].rotation_euler = (-s * 0.82, 0, -0.08)
        pb["UpperArm.R"].rotation_euler = (s * 0.82, 0, 0.08)
        pb["ForeArm.L"].rotation_euler = (-0.88, 0, 0)
        pb["ForeArm.R"].rotation_euler = (-0.88, 0, 0)

    make_clip("Idle", 48, pose_idle)
    make_clip("Walk", 32, pose_walk)
    make_clip("Run", 22, pose_run)

    for pb in arm_obj.pose.bones:
        pb.rotation_euler = (0.0, 0.0, 0.0)
        pb.location = (0.0, 0.0, 0.0)

    export_glb(filepath)


def build_wheel_glb(filepath):
    clear_scene()
    tire_mat = make_mat("Tire", (0.07, 0.075, 0.085), roughness=0.88)
    rim_mat = make_mat("AlloyRim", (0.76, 0.79, 0.84), roughness=0.25, metallic=0.88)
    brake_mat = make_mat("BrakeDisc", (0.36, 0.38, 0.42), roughness=0.45, metallic=0.75)

    mesh = bpy.data.meshes.new("WheelMesh")
    obj = bpy.data.objects.new("Wheel", mesh)
    bpy.context.collection.objects.link(obj)
    append_mats(obj, [tire_mat, rim_mat, brake_mat])

    bm = bmesh.new()
    prof = [
        (-0.10, 0.21),
        (-0.115, 0.25),
        (-0.11, 0.315),
        (-0.085, 0.34),
        (0.085, 0.34),
        (0.11, 0.315),
        (0.115, 0.25),
        (0.10, 0.21),
    ]
    segs = 24
    rings = []
    for x, r in prof:
        ring = []
        for i in range(segs):
            a = (i / segs) * math.pi * 2.0
            ring.append(bm.verts.new((x, math.cos(a) * r, math.sin(a) * r)))
        rings.append(ring)
    for pi in range(len(rings)):
        r0 = rings[pi]
        r1 = rings[(pi + 1) % len(rings)]
        for i in range(segs):
            ni = (i + 1) % segs
            f = bm.faces.new((r0[i], r0[ni], r1[ni], r1[i]))
            f.material_index = 0

    res_hub = bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=16,
        radius1=0.075,
        radius2=0.075,
        depth=0.19,
        matrix=Matrix.Rotation(math.pi / 2, 4, "Y"),
    )
    for v in res_hub["verts"]:
        for f in v.link_faces:
            f.material_index = 1

    res_disc = bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=18,
        radius1=0.17,
        radius2=0.17,
        depth=0.04,
        matrix=Matrix.Rotation(math.pi / 2, 4, "Y"),
    )
    for v in res_disc["verts"]:
        for f in v.link_faces:
            f.material_index = 2

    for side_x in [-0.085, 0.085]:
        for k in range(5):
            ang = (k / 5.0) * math.pi * 2.0
            mat_s = (
                Matrix.Translation((side_x, math.cos(ang) * 0.135, math.sin(ang) * 0.135))
                @ Matrix.Rotation(ang, 4, "X")
                @ Matrix.Diagonal((0.025, 0.145, 0.036, 1))
            )
            r_sp = bmesh.ops.create_cube(bm, size=1.0, matrix=mat_s)
            for v in r_sp["verts"]:
                for f in v.link_faces:
                    f.material_index = 1

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    set_smooth(obj, 42.0)
    export_glb(filepath)


def build_curved_sedan_glb(filepath, body_color, accent_color, is_taxi=False):
    clear_scene()
    paint_mat = make_mat("CarPaint", body_color, roughness=0.26, metallic=0.40, coat=0.95)
    skirt_mat = make_mat("LowerTrim", accent_color, roughness=0.45, metallic=0.2, coat=0.4)
    glass_mat = make_mat("Glass", (0.07, 0.11, 0.17), roughness=0.06, metallic=0.25, coat=1.0)
    plastic_mat = make_mat("BlackTrim", (0.05, 0.055, 0.065), roughness=0.72)
    chrome_mat = make_mat("Chrome", (0.86, 0.88, 0.92), roughness=0.16, metallic=0.95)
    head_mat = make_mat("Headlight", (0.98, 0.95, 0.82), roughness=0.15, emission=(1.0, 0.95, 0.78), emission_strength=0.6)
    tail_mat = make_mat("Taillight", (0.65, 0.06, 0.06), roughness=0.2, emission=(0.9, 0.08, 0.08), emission_strength=0.4)
    taxi_mat = make_mat("TaxiSign", (0.98, 0.78, 0.12), roughness=0.25, emission=(1.0, 0.82, 0.18), emission_strength=1.2)
    plate_mat = make_mat("Plate", (0.10, 0.28, 0.68), roughness=0.35)

    # Stations: (y, z_bot, z_top, hw_bot, hw_mid, hw_top, z_belt)
    # Axles are at y=-1.386 (front +Z) and y=+1.386 (rear -Z)
    stations = [
        (-2.16, -0.26, 0.14, 0.70, 0.80, 0.76, 0.08),   # Front bumper nose
        (-1.94, -0.28, 0.34, 0.80, 0.88, 0.84, 0.26),   # Grille & hood tip
        (-1.70, -0.14, 0.40, 0.64, 0.89, 0.85, 0.34),   # Front wheel well entry (tucked lower width)
        (-1.39, 0.12, 0.44, 0.62, 0.91, 0.86, 0.38),    # Front axle wheel arch apex
        (-1.06, -0.14, 0.46, 0.64, 0.90, 0.86, 0.42),   # Front wheel well exit
        (-0.88, -0.32, 0.48, 0.84, 0.91, 0.86, 0.45),   # Base of windshield / cowl
        (-0.38, -0.32, 0.94, 0.84, 0.91, 0.70, 0.46),   # A-pillar top
        (0.24, -0.32, 0.96, 0.84, 0.91, 0.70, 0.46),    # Mid roof dome
        (0.80, -0.32, 0.91, 0.84, 0.91, 0.70, 0.46),    # C-pillar top
        (1.06, -0.14, 0.54, 0.64, 0.90, 0.85, 0.46),    # Rear wheel well entry
        (1.39, 0.12, 0.52, 0.62, 0.91, 0.84, 0.45),     # Rear axle arch apex
        (1.70, -0.14, 0.48, 0.64, 0.89, 0.83, 0.42),    # Rear wheel well exit
        (1.96, -0.26, 0.44, 0.78, 0.87, 0.81, 0.38),    # Trunk rear edge
        (2.14, -0.24, 0.32, 0.70, 0.80, 0.75, 0.28),    # Rear bumper
    ]

    mesh = bpy.data.meshes.new("SedanBody")
    obj = bpy.data.objects.new("Chassis", mesh)
    bpy.context.collection.objects.link(obj)
    append_mats(obj, [paint_mat, skirt_mat, glass_mat, plastic_mat, chrome_mat, plate_mat])

    bm = bmesh.new()
    rings = []
    for y, zb, zt, hwb, hwm, hwt, zbelt in stations:
        pts = [
            (0.0, y, zb),
            (hwb * 0.88, y, zb),
            (hwm, y, zb + 0.14),
            (hwm, y, zbelt),
            (hwt * 0.96, y, zt - 0.04),
            (0.0, y, zt + 0.03),
            (-hwt * 0.96, y, zt - 0.04),
            (-hwm, y, zbelt),
            (-hwm, y, zb + 0.14),
            (-hwb * 0.88, y, zb),
        ]
        rings.append([bm.verts.new(p) for p in pts])

    n_pts = 10
    for si in range(len(rings) - 1):
        r0 = rings[si]
        r1 = rings[si + 1]
        for pi in range(n_pts):
            npi = (pi + 1) % n_pts
            f = bm.faces.new((r0[pi], r0[npi], r1[npi], r1[pi]))
            if pi in (1, 2, 7, 8):
                f.material_index = 1
            elif 6 <= si <= 7 and pi in (3, 6):
                f.material_index = 2
            elif si == 5 and pi in (3, 4, 5, 6):
                f.material_index = 2
            elif si == 8 and pi in (3, 4, 5, 6):
                f.material_index = 2
            else:
                f.material_index = 0

    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])

    # Recessed front grille & badge
    r_grill = bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Translation((0, -2.14, 0.18)) @ Matrix.Diagonal((0.78, 0.08, 0.16, 1)))
    for v in r_grill["verts"]:
        for f in v.link_faces:
            f.material_index = 3
    r_badge = bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Translation((0, -2.17, 0.18)) @ Matrix.Diagonal((0.16, 0.04, 0.09, 1)))
    for v in r_badge["verts"]:
        for f in v.link_faces:
            f.material_index = 4

    # Side mirrors & door handles
    for sx in [-0.95, 0.95]:
        r_mir = bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Translation((sx, -0.78, 0.52)) @ Matrix.Diagonal((0.16, 0.10, 0.09, 1)))
        for v in r_mir["verts"]:
            for f in v.link_faces:
                f.material_index = 3
        for hy in [-0.25, 0.45]:
            r_hdl = bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Translation((sx * 0.96, hy, 0.36)) @ Matrix.Diagonal((0.04, 0.14, 0.04, 1)))
            for v in r_hdl["verts"]:
                for f in v.link_faces:
                    f.material_index = 3

    # License plates
    for py in [-2.18, 2.15]:
        r_pl = bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Translation((0, py, -0.04)) @ Matrix.Diagonal((0.44, 0.03, 0.13, 1)))
        for v in r_pl["verts"]:
            for f in v.link_faces:
                f.material_index = 5

    # Wheel arch dark housings
    for wx in [-0.70, 0.70]:
        for wy in [-1.39, 1.39]:
            r_ww = bmesh.ops.create_cone(
                bm,
                cap_ends=True,
                segments=14,
                radius1=0.39,
                radius2=0.39,
                depth=0.32,
                matrix=Matrix.Translation((wx, wy, -0.08)) @ Matrix.Rotation(math.pi / 2, 4, "Y"),
            )
            for v in r_ww["verts"]:
                for f in v.link_faces:
                    f.material_index = 3

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    set_smooth(obj, 40.0)

    def add_lamp_mesh(name, mat, positions, size):
        lm = bpy.data.meshes.new(name)
        lo = bpy.data.objects.new(name, lm)
        bpy.context.collection.objects.link(lo)
        lo.data.materials.append(mat)
        lbm = bmesh.new()
        for pos in positions:
            bmesh.ops.create_cube(lbm, size=1.0, matrix=Matrix.Translation(pos) @ Matrix.Diagonal((*size, 1)))
        bmesh.ops.recalc_face_normals(lbm, faces=lbm.faces)
        lbm.to_mesh(lm)
        lbm.free()
        set_smooth(lo, 35.0)

    add_lamp_mesh("Headlights", head_mat, [(-0.62, -2.09, 0.17), (0.62, -2.09, 0.17)], (0.34, 0.12, 0.14))
    add_lamp_mesh("Taillights", tail_mat, [(-0.64, 2.09, 0.27), (0.64, 2.09, 0.27)], (0.36, 0.10, 0.14))

    if is_taxi:
        add_lamp_mesh("TaxiSign", taxi_mat, [(0.0, -0.08, 1.06)], (0.60, 0.28, 0.16))

    export_glb(filepath)


def build_curved_van_glb(filepath):
    clear_scene()
    paint_mat = make_mat("VanPaint", (0.16, 0.40, 0.64), roughness=0.32, metallic=0.28, coat=0.75)
    white_mat = make_mat("VanWhite", (0.89, 0.92, 0.96), roughness=0.42, coat=0.5)
    glass_mat = make_mat("Glass", (0.07, 0.11, 0.17), roughness=0.06, metallic=0.25, coat=1.0)
    plastic_mat = make_mat("BlackTrim", (0.05, 0.055, 0.065), roughness=0.75)
    head_mat = make_mat("Headlight", (0.98, 0.95, 0.82), roughness=0.15, emission=(1.0, 0.95, 0.78), emission_strength=0.6)
    tail_mat = make_mat("Taillight", (0.65, 0.06, 0.06), roughness=0.2, emission=(0.9, 0.08, 0.08), emission_strength=0.4)

    stations = [
        (-2.06, -0.26, 0.28, 0.72, 0.84, 0.78, 0.18),
        (-1.82, -0.26, 0.54, 0.80, 0.88, 0.82, 0.42),
        (-1.62, -0.10, 1.08, 0.64, 0.89, 0.80, 0.48),
        (-1.35, 0.12, 1.18, 0.62, 0.90, 0.78, 0.50),
        (-1.02, -0.12, 1.22, 0.64, 0.90, 0.78, 0.50),
        (-0.70, -0.32, 1.24, 0.84, 0.90, 0.78, 0.50),
        (0.84, -0.32, 1.24, 0.84, 0.90, 0.78, 0.50),
        (1.06, -0.12, 1.22, 0.64, 0.90, 0.78, 0.50),
        (1.35, 0.12, 1.20, 0.62, 0.90, 0.78, 0.50),
        (1.66, -0.12, 1.16, 0.64, 0.89, 0.78, 0.50),
        (1.96, -0.26, 1.08, 0.80, 0.88, 0.78, 0.48),
        (2.08, -0.24, 0.92, 0.74, 0.82, 0.74, 0.42),
    ]

    mesh = bpy.data.meshes.new("VanBody")
    obj = bpy.data.objects.new("Chassis", mesh)
    bpy.context.collection.objects.link(obj)
    append_mats(obj, [paint_mat, white_mat, glass_mat, plastic_mat])

    bm = bmesh.new()
    rings = []
    for y, zb, zt, hwb, hwm, hwt, zbelt in stations:
        pts = [
            (0.0, y, zb),
            (hwb * 0.88, y, zb),
            (hwm, y, zb + 0.16),
            (hwm, y, zbelt),
            (hwt, y, zt - 0.06),
            (0.0, y, zt + 0.03),
            (-hwt, y, zt - 0.06),
            (-hwm, y, zbelt),
            (-hwm, y, zb + 0.16),
            (-hwb * 0.88, y, zb),
        ]
        rings.append([bm.verts.new(p) for p in pts])

    n_pts = 10
    for si in range(len(rings) - 1):
        r0 = rings[si]
        r1 = rings[si + 1]
        for pi in range(n_pts):
            npi = (pi + 1) % n_pts
            f = bm.faces.new((r0[pi], r0[npi], r1[npi], r1[pi]))
            if pi in (1, 2, 7, 8):
                f.material_index = 1
            elif 3 <= si <= 9 and pi in (3, 6):
                f.material_index = 2
            elif si == 1 and pi in (4, 5):
                f.material_index = 2
            elif si == 10 and pi in (4, 5):
                f.material_index = 2
            else:
                f.material_index = 0

    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])

    for rx in [-0.62, 0.62]:
        r_rr = bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Translation((rx, 0.15, 1.28)) @ Matrix.Diagonal((0.06, 2.2, 0.06, 1)))
        for v in r_rr["verts"]:
            for f in v.link_faces:
                f.material_index = 3

    for wx in [-0.70, 0.70]:
        for wy in [-1.35, 1.35]:
            r_ww = bmesh.ops.create_cone(
                bm,
                cap_ends=True,
                segments=14,
                radius1=0.39,
                radius2=0.39,
                depth=0.32,
                matrix=Matrix.Translation((wx, wy, -0.08)) @ Matrix.Rotation(math.pi / 2, 4, "Y"),
            )
            for v in r_ww["verts"]:
                for f in v.link_faces:
                    f.material_index = 3

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    set_smooth(obj, 40.0)

    def add_lamp(name, mat, positions, size):
        lm = bpy.data.meshes.new(name)
        lo = bpy.data.objects.new(name, lm)
        bpy.context.collection.objects.link(lo)
        lo.data.materials.append(mat)
        lbm = bmesh.new()
        for pos in positions:
            bmesh.ops.create_cube(lbm, size=1.0, matrix=Matrix.Translation(pos) @ Matrix.Diagonal((*size, 1)))
        bmesh.ops.recalc_face_normals(lbm, faces=lbm.faces)
        lbm.to_mesh(lm)
        lbm.free()

    add_lamp("Headlights", head_mat, [(-0.60, -1.97, 0.25), (0.60, -1.97, 0.25)], (0.32, 0.12, 0.16))
    add_lamp("Taillights", tail_mat, [(-0.66, 2.04, 0.36), (0.66, 2.04, 0.36)], (0.22, 0.10, 0.34))
    export_glb(filepath)


def build_winter_tree_glb(filepath):
    clear_scene()
    bark_mat = make_mat("Bark", (0.22, 0.17, 0.13), roughness=0.95)
    snow_mat = make_mat("TreeSnow", (0.91, 0.95, 0.99), roughness=0.90)

    mesh = bpy.data.meshes.new("WinterTree")
    obj = bpy.data.objects.new("WinterTree", mesh)
    bpy.context.collection.objects.link(obj)
    append_mats(obj, [bark_mat, snow_mat])

    bm = bmesh.new()
    rng = random.Random(42)

    def grow_branch(p0, direction, length, r0, r1, depth):
        p1 = p0 + direction * length
        up = direction.normalized()
        ref = Vector((1, 0, 0)) if abs(up.x) < 0.8 else Vector((0, 1, 0))
        u = up.cross(ref).normalized()
        v = up.cross(u).normalized()

        segs = 7 if depth == 0 else 5
        ring0, ring1 = [], []
        for i in range(segs):
            a = (i / segs) * math.pi * 2.0
            off = u * math.cos(a) + v * math.sin(a)
            ring0.append(bm.verts.new(p0 + off * r0))
            ring1.append(bm.verts.new(p1 + off * r1))
        for i in range(segs):
            ni = (i + 1) % segs
            f = bm.faces.new((ring0[i], ring0[ni], ring1[ni], ring1[i]))
            f.material_index = 0

        if depth >= 2:
            res = bmesh.ops.create_icosphere(
                bm,
                subdivisions=1,
                radius=0.40 + rng.uniform(-0.08, 0.12),
                matrix=Matrix.Translation(p1 + Vector((0, 0, 0.08))) @ Matrix.Diagonal((1.25, 1.25, 0.65, 1)),
            )
            for vt in res["verts"]:
                for fc in vt.link_faces:
                    fc.material_index = 1
            return

        num_children = 3 if depth == 0 else 2
        for k in range(num_children):
            yaw = (k / num_children) * math.pi * 2.0 + rng.uniform(-0.4, 0.4)
            spread = 0.55 + depth * 0.15
            child_dir = (
                direction.normalized() * 0.72
                + u * math.cos(yaw) * spread
                + v * math.sin(yaw) * spread
                + Vector((0, 0, 0.25))
            ).normalized()
            grow_branch(p1, child_dir, length * 0.68, r1 * 0.92, r1 * 0.58, depth + 1)

    grow_branch(Vector((0, 0, 0)), Vector((0.03, 0.02, 1.0)).normalized(), 2.45, 0.22, 0.13, 0)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    set_smooth(obj, 48.0)
    export_glb(filepath)


def build_streetlamp_glb(filepath):
    clear_scene()
    pole_mat = make_mat("LampPole", (0.14, 0.16, 0.19), roughness=0.52, metallic=0.65)
    bulb_mat = make_mat("LampBulb", (1.0, 0.91, 0.72), roughness=0.2, emission=(1.0, 0.85, 0.55), emission_strength=1.5)

    mesh = bpy.data.meshes.new("Streetlamp")
    obj = bpy.data.objects.new("Streetlamp", mesh)
    bpy.context.collection.objects.link(obj)
    append_mats(obj, [pole_mat, bulb_mat])

    bm = bmesh.new()
    rings = [
        (Vector((0, 0, 0.0)), 0.18, 0.18),
        (Vector((0, 0, 0.6)), 0.14, 0.14),
        (Vector((0, 0, 4.8)), 0.08, 0.08),
        (Vector((0.25, 0, 5.7)), 0.065, 0.065),
        (Vector((0.85, 0, 6.15)), 0.055, 0.055),
        (Vector((1.35, 0, 6.20)), 0.05, 0.05),
    ]
    create_loft_tube(bm, rings, closed_ends=True)

    r_head = bmesh.ops.create_icosphere(
        bm,
        subdivisions=2,
        radius=0.35,
        matrix=Matrix.Translation((1.45, 0, 6.18)) @ Matrix.Diagonal((1.65, 0.8, 0.35, 1)),
    )
    for v in r_head["verts"]:
        for f in v.link_faces:
            f.material_index = 0

    r_bulb = bmesh.ops.create_icosphere(
        bm,
        subdivisions=1,
        radius=0.26,
        matrix=Matrix.Translation((1.45, 0, 6.08)) @ Matrix.Diagonal((1.4, 0.65, 0.25, 1)),
    )
    for v in r_bulb["verts"]:
        for f in v.link_faces:
            f.material_index = 1

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    set_smooth(obj, 45.0)
    export_glb(filepath)


def build_bus_stop_glb(filepath):
    clear_scene()
    frame_mat = make_mat("ShelterFrame", (0.16, 0.24, 0.33), roughness=0.45, metallic=0.6)
    glass_mat = make_mat("ShelterGlass", (0.55, 0.72, 0.85), roughness=0.1, metallic=0.1, coat=0.9)
    snow_mat = make_mat("RoofSnow", (0.92, 0.96, 1.0), roughness=0.92)
    wood_mat = make_mat("BenchWood", (0.45, 0.26, 0.14), roughness=0.78)
    ad_mat = make_mat("AdLightbox", (0.95, 0.78, 0.35), roughness=0.25, emission=(0.95, 0.75, 0.35), emission_strength=0.65)

    mesh = bpy.data.meshes.new("BusStop")
    obj = bpy.data.objects.new("BusStop", mesh)
    bpy.context.collection.objects.link(obj)
    append_mats(obj, [frame_mat, glass_mat, snow_mat, wood_mat, ad_mat])

    bm = bmesh.new()
    for px in [-1.8, 0.0, 1.8]:
        r = bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Translation((px, 0.5, 1.25)) @ Matrix.Diagonal((0.1, 0.1, 2.5, 1)))
        for v in r["verts"]:
            for f in v.link_faces:
                f.material_index = 0

    r_g = bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Translation((0.0, 0.5, 1.35)) @ Matrix.Diagonal((3.5, 0.03, 1.9, 1)))
    for v in r_g["verts"]:
        for f in v.link_faces:
            f.material_index = 1

    r_c = bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Translation((0.0, 0.0, 2.52)) @ Matrix.Diagonal((4.2, 1.65, 0.1, 1)))
    for v in r_c["verts"]:
        for f in v.link_faces:
            f.material_index = 0
    r_s = bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Translation((0.0, 0.0, 2.61)) @ Matrix.Diagonal((4.24, 1.68, 0.1, 1)))
    for v in r_s["verts"]:
        for f in v.link_faces:
            f.material_index = 2

    r_b = bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Translation((-0.4, 0.18, 0.48)) @ Matrix.Diagonal((2.2, 0.44, 0.08, 1)))
    for v in r_b["verts"]:
        for f in v.link_faces:
            f.material_index = 3

    r_ad = bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Translation((1.85, 0.0, 1.25)) @ Matrix.Diagonal((0.18, 0.95, 2.2, 1)))
    for v in r_ad["verts"]:
        for f in v.link_faces:
            f.material_index = 4

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    set_smooth(obj, 40.0)
    export_glb(filepath)


def build_snow_mound_glb(filepath):
    """Organic curved snowbank / snow pile along streets."""
    clear_scene()
    snow_mat = make_mat("SnowMound", (0.90, 0.94, 0.98), roughness=0.92)
    mesh = bpy.data.meshes.new("SnowMound")
    obj = bpy.data.objects.new("SnowMound", mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(snow_mat)

    bm = bmesh.new()
    res = bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1.0)
    rng = random.Random(101)
    for v in res["verts"]:
        if v.co.z < 0:
            v.co.z = 0
        else:
            v.co.z *= 0.42 + rng.uniform(-0.06, 0.08)
        v.co.x *= 1.8 + rng.uniform(-0.15, 0.15)
        v.co.y *= 1.15 + rng.uniform(-0.1, 0.1)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    set_smooth(obj, 60.0)
    export_glb(filepath)


if __name__ == "__main__":
    build_humanoid_rigged(os.path.join(OUT_DIR, "player.glb"), (0.21, 0.29, 0.18), is_player=True)
    build_humanoid_rigged(os.path.join(OUT_DIR, "pedestrian.glb"), (0.55, 0.55, 0.55), is_player=False)
    build_wheel_glb(os.path.join(OUT_DIR, "wheel.glb"))
    build_curved_sedan_glb(os.path.join(OUT_DIR, "taxi.glb"), (0.09, 0.42, 0.28), (0.78, 0.82, 0.86), is_taxi=True)
    build_curved_sedan_glb(os.path.join(OUT_DIR, "traffic_sedan.glb"), (0.65, 0.68, 0.72), (0.14, 0.15, 0.17), is_taxi=False)
    build_curved_van_glb(os.path.join(OUT_DIR, "van.glb"))
    build_winter_tree_glb(os.path.join(OUT_DIR, "winter_tree.glb"))
    build_streetlamp_glb(os.path.join(OUT_DIR, "streetlamp.glb"))
    build_bus_stop_glb(os.path.join(OUT_DIR, "bus_stop.glb"))
    build_snow_mound_glb(os.path.join(OUT_DIR, "snow_mound.glb"))
    print("ALL BLENDER ASSETS BUILT SUCCESSFULLY!")
