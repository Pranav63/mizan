"""Path-trace the balance on the overview page, one picture per beam angle.

The page picks the picture whose angle matches the run on screen. Needs Blender's
Python module (pip install bpy, Python 3.13):

    python scripts/render_balance.py --out /tmp/balance            # all 61 angles
    python scripts/render_balance.py --out /tmp/balance --only 0,30,60 --samples 48
"""
import argparse
import json
import math
import os

import bpy
import numpy as np
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector

STEPS, REACH = 61, 12.0  # pictures, and degrees either side of level
ARM, PIVOT = 2.95, 4.55
WIDTH, HEIGHT = 1500, 1080


def material(name, color, rough, metal=0.0, coat=0.0, ior=1.5, bump=0.0, transmission=0.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    node = mat.node_tree.nodes['Principled BSDF']
    for key, value in {'Base Color': (*color, 1), 'Roughness': rough, 'Metallic': metal, 'Coat Weight': coat, 'Coat Roughness': .03, 'IOR': ior, 'Transmission Weight': transmission}.items():
        node.inputs[key].default_value = value
    if bump:  # fine circular brushing left by the lathe
        tree = mat.node_tree
        coord = tree.nodes.new('ShaderNodeTexCoord')
        scale = tree.nodes.new('ShaderNodeMapping')
        scale.inputs['Scale'].default_value = (.4, .4, 60)
        noise = tree.nodes.new('ShaderNodeTexNoise')
        noise.inputs['Scale'].default_value = 3
        height = tree.nodes.new('ShaderNodeBump')
        height.inputs['Strength'].default_value, height.inputs['Distance'].default_value = bump, .004
        tree.links.new(coord.outputs['Object'], scale.inputs[0])
        tree.links.new(scale.outputs[0], noise.inputs['Vector'])
        tree.links.new(noise.outputs[0], height.inputs['Height'])
        tree.links.new(height.outputs[0], node.inputs['Normal'])
    return mat


def add(name, verts, faces, mat, parent=None, smooth=True):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([tuple(map(float, v)) for v in verts], [], faces)
    if smooth:
        mesh.shade_smooth()
    mesh.materials.append(mat)
    obj = bpy.data.objects.new(name, mesh)
    obj.parent = parent
    bpy.context.scene.collection.objects.link(obj)
    return obj


def rounded(profile, radius=.03, steps=5):
    """Soften the corners of a turned profile so every edge catches a highlight."""
    p = [np.array(q, float) for q in profile]
    out = [p[0]]
    for a, b, c in zip(p, p[1:], p[2:]):
        r = min(radius, np.linalg.norm(a - b) * .45, np.linalg.norm(c - b) * .45)
        s, e = b + (a - b) / max(np.linalg.norm(a - b), 1e-9) * r, b + (c - b) / max(np.linalg.norm(c - b), 1e-9) * r
        out += [(1 - t) ** 2 * s + 2 * t * (1 - t) * b + t * t * e for t in np.linspace(0, 1, steps)]
    return [tuple(q) for q in (*out, p[-1])]


def lathe(name, profile, mat, parent=None, segments=128, radius=.03, at=(0, 0, 0)):
    profile = rounded(profile, radius) if radius else profile
    verts = [(r * math.cos(a), r * math.sin(a), z) for r, z in profile for a in np.linspace(0, 2 * math.pi, segments, endpoint=False)]
    faces = [(j * segments + i, j * segments + (i + 1) % segments, (j + 1) * segments + (i + 1) % segments, (j + 1) * segments + i) for j in range(len(profile) - 1) for i in range(segments)]
    obj = add(name, verts, faces, mat, parent)
    obj.location = at
    return obj


def tube(name, points, radius, mat, parent=None, radii=None, cyclic=False):
    curve = bpy.data.curves.new(name, 'CURVE')
    curve.dimensions, curve.bevel_depth, curve.bevel_resolution, curve.use_fill_caps = '3D', radius, 6, True
    spline = curve.splines.new('POLY')
    spline.points.add(len(points) - 1)
    for i, (point, co) in enumerate(zip(spline.points, points)):
        point.co = (*co, 1)
        point.radius = 1 if radii is None else radii[i]
    spline.use_cyclic_u, spline.use_smooth = cyclic, True
    curve.materials.append(mat)
    obj = bpy.data.objects.new(name, curve)
    obj.parent = parent
    bpy.context.scene.collection.objects.link(obj)
    return obj


def plate(name, outlines, thickness, mat, parent=None, bevel=.012):
    """A flat shape standing up to face the camera; later outlines are cut out of the first."""
    curve = bpy.data.curves.new(name, 'CURVE')
    curve.dimensions, curve.fill_mode, curve.extrude, curve.bevel_depth, curve.bevel_resolution = '2D', 'BOTH', thickness / 2, bevel, 4
    for line in outlines:
        spline = curve.splines.new('POLY')
        spline.points.add(len(line) - 1)
        for point, co in zip(spline.points, line):
            point.co = (*co, 0, 1)
        spline.use_cyclic_u = True
    curve.materials.append(mat)
    obj = bpy.data.objects.new(name, curve)
    obj.rotation_euler, obj.parent = (math.pi / 2, 0, 0), parent
    bpy.context.scene.collection.objects.link(obj)
    return obj


def empty(name, at, parent=None):
    obj = bpy.data.objects.new(name, None)
    obj.location, obj.parent = at, parent
    bpy.context.scene.collection.objects.link(obj)
    return obj


def star(outer, inner, points=8, turn=0.0):
    return [((outer if k % 2 == 0 else inner) * math.sin(turn + k * math.pi / points), (outer if k % 2 == 0 else inner) * math.cos(turn + k * math.pi / points)) for k in range(points * 2)]


def circle(radius, count=64, at=(0, 0)):
    return [(at[0] + radius * math.cos(a), at[1] + radius * math.sin(a)) for a in np.linspace(0, 2 * math.pi, count, endpoint=False)]


def build():
    steel = material('steel', (.74, .75, .76), .17, metal=1, bump=.25)
    polish = material('polish', (.80, .81, .82), .055, metal=1)
    satin = material('satin', (.66, .67, .68), .30, metal=1)
    dark = material('dark', (.055, .06, .065), .28, metal=1)
    stone = material('stone', (.012, .014, .015), .12, coat=1)
    face = material('face', (.72, .73, .73), .5)
    ink = material('ink', (.01, .01, .012), .4)
    green = material('green', (.004, .14, .085), .09, coat=1, ior=1.6)
    copper = material('copper', (.86, .30, .11), .10, metal=1)

    lathe('foot', [(0, 0), (1.62, 0), (1.62, .20), (0, .20)], stone, radius=.05, segments=192)
    lathe('step', [(0, .20), (1.22, .20), (1.22, .30), (1.08, .34), (.62, .40), (.34, .52), (.20, .74), (0, .74)], steel, radius=.05, segments=192)
    lathe('column', [(.0, .7), (.17, .72), (.17, .86), (.115, .92), (.098, 1.9), (.098, 1.9)], steel, radius=.03)
    lathe('collar', [(0, 1.86), (.16, 1.86), (.185, 1.92), (.185, 1.98), (.16, 2.04), (0, 2.04)], polish, radius=.02)
    lathe('shaft', [(.092, 2.0), (.080, 4.02), (.0, 4.02)], steel, radius=.02)
    lathe('neck', [(0, 3.96), (.13, 3.96), (.15, 4.02), (.15, 4.10), (.11, 4.18), (.07, 4.26), (.07, 4.36), (0, 4.36)], polish, radius=.02)
    for side in (-1, 1):  # the fork that carries the pivot
        tube('fork', [(0, side * .02, 4.28), (0, side * .13, 4.36), (0, side * .15, 4.48), (0, side * .15, PIVOT + .06)], .034, polish)
    tube('axle', [(0, -.24, PIVOT), (0, .24, PIVOT)], .036, dark)

    # A graduated arc behind the needle's tip: long mark at level, one mark every two degrees.
    arc = empty('arc', (0, -.15, PIVOT))
    r0, r1, span = 2.02, 2.34, math.radians(17)
    band = [(r1 * math.sin(a), -r1 * math.cos(a)) for a in np.linspace(-span, span, 40)] + [(r0 * math.sin(a), -r0 * math.cos(a)) for a in np.linspace(span, -span, 40)]
    plate('band', [band], .03, face, arc)
    for k in range(-7, 8):
        a = math.radians(k * 2)
        top = 2.24 if k % 2 else (2.12 if k else 2.05)
        tube('mark', [(r * math.sin(a), -.03, -r * math.cos(a)) for r in (top, 2.31)], .011 if k else .017, ink, arc)
    rim = [(r1 * math.sin(a), 0, -r1 * math.cos(a)) for a in np.linspace(-span, span, 40)]
    tube('rim', rim, .026, polish, arc)

    beam = empty('beam', (0, 0, PIVOT))
    # Two arms, deeper at the middle and pierced so the light comes through.
    for side in (-1, 1):
        xs = np.linspace(.10, ARM - .02, 60)
        t = (xs - xs[0]) / (xs[-1] - xs[0])
        mid = .16 * np.sin(np.pi * t) * (1 - .35 * t)
        half = .235 * (1 - t) ** 1.15 + .042
        outer = [(side * x, m + h) for x, m, h in zip(xs, mid, half)] + [(side * x, m - h) for x, m, h in zip(xs[::-1], mid[::-1], half[::-1])]
        holes = []
        for a, b in ((.10, .27), (.31, .46), (.50, .62)):
            q = np.linspace(a, b, 14)
            m, h = np.interp(q, t, mid), np.interp(q, t, half) - .062
            soft = np.sin(np.linspace(0, np.pi, 14)) ** .45
            x = xs[0] + q * (xs[-1] - xs[0])
            holes.append([(side * u, v + w * s) for u, v, w, s in zip(x, m, h, soft)] + [(side * u, v - w * s) for u, v, w, s in zip(x[::-1], m[::-1], h[::-1], soft[::-1])])
        plate('arm', [outer, *holes], .11, satin, beam)
        lathe('bearing', [(0, -.10), (.062, -.10), (.062, .10), (0, .10)], dark, beam, 48, .012, (side * ARM, 0, 0)).rotation_euler = (math.pi / 2, 0, 0)
    plate('star', [star(.40, .285), circle(.135)], .17, polish, beam, bevel=.018)
    plate('ring', [circle(.205), circle(.135)], .215, steel, beam, bevel=.014)
    lathe('boss', [(0, -.16), (.10, -.16), (.10, .16), (0, .16)], dark, beam, 64, .02).rotation_euler = (math.pi / 2, 0, 0)
    tube('needle', [(0, -.22, -.30), (0, -.22, -1.2), (0, -.22, -2.27)], .030, dark, beam, radii=(1.15, .8, .22))
    tube('finial', [(0, 0, .38), (0, 0, .50)], .03, polish, beam)
    lathe('drop', [(0, .46), (.06, .50), (.085, .58), (.06, .68), (.018, .80), (0, .86)], polish, beam, 64, .02)

    pans = []
    for side, ball in ((-1, green), (1, copper)):
        pan = empty('pan', (0, 0, 0))
        drop = 2.32
        tube('hook', [(0, 0, .0), (0, 0, -.20)], .018, dark, pan)
        lathe('cap', [(0, -.18), (.075, -.20), (.10, -.25), (.075, -.31), (0, -.33)], polish, pan, 64, .015)
        for k in range(3):
            a = math.radians(90 + 120 * k)
            tube('chain', [(.05 * math.cos(a), .05 * math.sin(a), -.29), (1.055 * math.cos(a), 1.055 * math.sin(a), -drop + .02)], .0135, polish, pan)
            lathe('stud', [(0, -.05), (.04, -.03), (.04, .03), (0, .05)], dark, pan, 32, .01, (1.055 * math.cos(a), 1.055 * math.sin(a), -drop + .02))
        lathe('dish', [(0, -drop - .30), (.42, -drop - .275), (.82, -drop - .16), (1.06, -drop + .015), (1.095, -drop + .02), (1.095, -drop - .012), (.86, -drop - .20), (.44, -drop - .32), (.0, -drop - .345)], polish, pan, 192, .012)
        lathe('foot', [(0, -drop - .33), (.16, -drop - .335), (.15, -drop - .39), (0, -drop - .395)], polish, pan, 64, .015)
        t = np.linspace(-math.pi / 2, math.pi / 2, 64)
        lathe('ball', [(.50 * math.cos(a) + (0 if abs(abs(a) - math.pi / 2) > 1e-6 else 0), .50 * math.sin(a)) for a in t], ball, pan, 128, 0, (0, 0, -drop + .205))
        pans.append((side, pan))
    return beam, pans, drop


def light(at, target, size, energy, color=(1, 1, 1)):
    data = bpy.data.lights.new('light', 'AREA')
    data.shape, data.size, data.size_y, data.energy, data.color = 'RECTANGLE', *size, energy, color
    obj = bpy.data.objects.new('light', data)
    obj.location = at
    obj.rotation_euler = (Vector(target) - Vector(at)).to_track_quat('-Z', 'Y').to_euler()
    bpy.context.scene.collection.objects.link(obj)


def stage(samples):
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    prefs = bpy.context.preferences.addons['cycles'].preferences
    prefs.compute_device_type = 'METAL'
    prefs.get_devices()
    for device in prefs.devices:
        device.use = device.type == 'METAL'
    c = scene.cycles
    c.device, c.samples, c.use_adaptive_sampling, c.adaptive_threshold = 'GPU', samples, True, .015
    c.use_denoising, c.denoiser, c.max_bounces, c.glossy_bounces = True, 'OPENIMAGEDENOISE', 8, 6
    c.caustics_reflective = c.caustics_refractive = False
    scene.render.use_persistent_data = True
    scene.render.film_transparent = True
    scene.render.image_settings.file_format, scene.render.image_settings.color_mode = 'PNG', 'RGBA'
    scene.view_settings.view_transform, scene.view_settings.look = 'AgX', 'AgX - High Contrast'
    scene.view_settings.exposure = .35
    scene.render.resolution_x, scene.render.resolution_y = WIDTH, HEIGHT

    # A studio: grey room, tall soft boxes at the sides, a big one overhead, darkness behind the camera.
    world = bpy.data.worlds.new('room')
    scene.world, world.use_nodes = world, True
    tree = world.node_tree
    back = tree.nodes['Background']
    coord, split, ramp = tree.nodes.new('ShaderNodeTexCoord'), tree.nodes.new('ShaderNodeSeparateXYZ'), tree.nodes.new('ShaderNodeValToRGB')
    tree.links.new(coord.outputs['Generated'], split.inputs[0])
    tree.links.new(split.outputs[2], ramp.inputs[0])
    ramp.color_ramp.elements[0].position, ramp.color_ramp.elements[0].color = .0, (.05, .055, .06, 1)
    ramp.color_ramp.elements[1].position, ramp.color_ramp.elements[1].color = .75, (.62, .66, .70, 1)
    tree.links.new(ramp.outputs[0], back.inputs[0])
    back.inputs[1].default_value = .75
    light((-7.5, -4.5, 5.5), (0, 0, 2.6), (1.6, 8), 620)
    light((7.8, -3.2, 5.0), (0, 0, 2.6), (1.1, 8), 420, (1, .95, .90))
    light((0, -1.5, 10.5), (0, 0, 2), (9, 4), 520)
    light((-3.5, -13, 9), (0, 0, 3.4), (7, 5), 300)
    light((-1.5, 7.5, 5.5), (0, 0, 3), (7, 3), 260, (.88, .95, 1))

    bpy.ops.mesh.primitive_plane_add(size=60)
    floor = bpy.context.object
    floor.is_shadow_catcher = True

    data = bpy.data.cameras.new('camera')
    camera = bpy.data.objects.new('camera', data)
    scene.collection.objects.link(camera)
    scene.camera = camera
    data.lens, data.sensor_width = 85, 36
    camera.location = (3.6, -19.6, 4.9)
    camera.rotation_euler = (Vector((0, 0, 2.56)) - camera.location).to_track_quat('-Z', 'Y').to_euler()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--out', required=True)
    parser.add_argument('--only')
    parser.add_argument('--samples', type=int, default=160)
    parser.add_argument('--scale', type=int, default=100)
    args = parser.parse_args()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    stage(args.samples)
    beam, pans, drop = build()
    scene = bpy.context.scene
    scene.render.resolution_percentage = args.scale
    os.makedirs(args.out, exist_ok=True)
    spots = []
    wanted = [int(i) for i in args.only.split(',')] if args.only else range(STEPS)
    for index in range(STEPS):
        # Picture 0 has the left pan fully down, the last one the right pan.
        angle = math.radians(-REACH + 2 * REACH * index / (STEPS - 1))
        beam.rotation_euler = (0, angle, 0)
        row = []
        for side, pan in pans:
            pan.location = (side * ARM * math.cos(angle), 0, PIVOT - side * ARM * math.sin(angle))
            bpy.context.view_layer.update()
            foot = world_to_camera_view(scene, scene.camera, pan.location + Vector((0, 0, -drop - .40)))
            row.append([round(foot.x, 4), round(1 - foot.y, 4)])
        spots.append(row)
        if index in wanted:
            scene.render.filepath = f'{args.out}/{index:02d}.png'
            bpy.ops.render.render(write_still=True)
    with open(f'{args.out}/pans.json', 'w') as file:
        json.dump(spots, file, separators=(',', ':'))


if __name__ == '__main__':
    main()
