# SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
# SPDX-License-Identifier: MIT

"""Compare Patina's triangle tangent basis and bevel bake against Blender MikkTSpace."""

import json
import math
import pathlib
import subprocess

import bpy
from mathutils import Vector


ROOT = pathlib.Path(__file__).resolve().parents[1]
PROBE = """
import {fileURLToPath} from 'node:url';
import {bakeAdvanced} from './packages/baking/advanced.mjs';
import {importBakeMesh} from './packages/baking/advanced-import.mjs';
import {makeTangentBasis} from './packages/baking/tangents.mjs';
const model = role => importBakeMesh(fileURLToPath(new URL(
    './assets/starter/baking/advanced-panel_' + role + '.obj', import.meta.url)), role);
const [low, high] = await Promise.all([model('low'), model('high')]);
const mirrored = {...low.mesh, uvs: low.mesh.uvs.map((x, i) => i % 2 ? 1 - x : x)};
const resolution = 64;
const result = [];
for (const mesh of [low.mesh, mirrored]) {
    const tangent = makeTangentBasis(mesh);
    const frames = mesh.triangleSlots.map((_, triangle) => [
      [0,0], [1,0], [0,1]
    ].map(([u,v], corner) => tangent.at(triangle, u, v, mesh.normals.slice((triangle*3+corner)*3,(triangle*3+corner)*3+3))));
    const baked = [];
    for (const normalConvention of ['opengl', 'directx']) {
      const {sets} = await bakeAdvanced({low:mesh,high,resolution,settings:{
        normalConvention,maps:['tangentNormal'],frontDistance:.4,backDistance:.1,padding:0}});
      baked.push(Array.from(sets[0].maps.tangentNormal));
    }
    result.push({mesh,frames,baked,resolution});
}
console.log(JSON.stringify(result));
"""


def golden_models():
    result = subprocess.run(
        ["node", "--input-type=module", "-e", PROBE],
        cwd=ROOT,
        check=True,
        text=True,
        capture_output=True,
        encoding="utf-8",
    )
    return json.loads(result.stdout)


def create_mesh(source):
    points = [
        source["positions"][index:index + 3]
        for index in range(0, len(source["positions"]), 3)
    ]
    vertices = []
    index_by_point = {}
    indices = []
    for position in points:
        key = tuple(position)
        if key not in index_by_point:
            index_by_point[key] = len(vertices)
            vertices.append(position)
        indices.append(index_by_point[key])
    faces = [tuple(indices[index:index + 3]) for index in range(0, len(indices), 3)]
    mesh = bpy.data.meshes.new("Patina advanced bake tangent audit")
    mesh.from_pydata(vertices, [], faces)
    uvs = mesh.uv_layers.new(name="Bake UV")
    for loop in mesh.loops:
        start = loop.index * 2
        uvs.data[loop.index].uv = source["uvs"][start:start + 2]
    mesh.normals_split_custom_set([
        source["normals"][index:index + 3]
        for index in range(0, len(source["normals"]), 3)
    ])
    mesh.update()
    mesh.calc_tangents(uvmap=uvs.name)
    return mesh


def alpha_normal(blended_image, x, y, size, directx):
    index = 4 * (y * size + x)
    encoded = blended_image.pixels[index:index + 4]
    assert encoded[3] > 0.99, (x, y, encoded)
    direction = Vector((encoded[0] * 2 - 1, encoded[1] * 2 - 1, encoded[2] * 2 - 1))
    if directx:
        direction.y *= -1
    return direction.normalized()


def verify_case(case, mirrored):
    mesh = create_mesh(case["mesh"])
    try:
        for polygon, corners in zip(mesh.polygons, case["frames"], strict=True):
            for loop_id, corner in zip(polygon.loop_indices, corners, strict=True):
                loop = mesh.loops[loop_id]
                tangent = Vector(loop.tangent)
                normal = mesh.corner_normals[loop_id].vector
                bitangent = loop.bitangent_sign * normal.cross(tangent)
                assert (tangent - Vector(corner["tangent"])).length < 1e-6
                assert (bitangent - Vector(corner["bitangent"])).length < 1e-6

        # The underside UV band points down by one unit for every two units
        # forward on the high mesh. Decoding in Blender's TBN recovers it.
        world_expected = Vector((0, -0.5, 1)).normalized()
        frame = mesh.loops[0]
        normal = mesh.corner_normals[0].vector
        tangent = Vector(frame.tangent)
        bitangent = frame.bitangent_sign * normal.cross(tangent)
        size = case["resolution"]
        y = size - 1 - (size // 8) if mirrored else size // 8
        for convention, pixels in zip(("opengl", "directx"), case["baked"], strict=True):
            image = bpy.data.images.new("Patina " + convention, width=size, height=size, alpha=True, is_data=True)
            try:
                image.colorspace_settings.name = "Non-Color"
                image.pixels.foreach_set([value / 255 for value in pixels])
                direction = alpha_normal(image, size // 2, y, size, convention == "directx")
                world = (tangent * direction.x + bitangent * direction.y + normal * direction.z).normalized()
                assert world.dot(world_expected) >= math.cos(math.radians(1)), (convention, mirrored, world, world_expected)
            finally:
                bpy.data.images.remove(image)
    finally:
        bpy.data.meshes.remove(mesh)


for index, model in enumerate(golden_models()):
    verify_case(model, bool(index))
print(f"Patina advanced bake verified in Blender {bpy.app.version_string}: "
      "MikkTSpace corner tangents on ordinary and mirrored charts, "
      "OpenGL and DirectX bevel maps decoded within 1 degree.")
