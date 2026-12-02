# SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
# SPDX-License-Identifier: MIT

"""Trusted local Blender bridge. Static geometry, normals, UV0, material slot names only."""
import sys
import bpy
source, output = sys.argv[sys.argv.index('--') + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
result = bpy.ops.import_scene.fbx(filepath=source, use_image_search=False, use_anim=False, use_custom_props=False)
if 'FINISHED' not in result:
    raise RuntimeError('FBX import failed')
meshes = [ob for ob in bpy.context.scene.objects if ob.type == 'MESH']
if not meshes or any(ob.type == 'ARMATURE' for ob in bpy.context.scene.objects):
    raise RuntimeError('Static mesh required')
if sum(len(ob.data.polygons) for ob in meshes) > 20000:
    raise RuntimeError('Mesh budget')
bpy.ops.object.select_all(action='DESELECT')
for ob in meshes:
    if ob.data.shape_keys or not ob.data.uv_layers:
        raise RuntimeError('Static geometry with UV0 required')
    keep = ob.data.uv_layers.active
    for layer in list(ob.data.uv_layers):
        if layer != keep:
            ob.data.uv_layers.remove(layer)
    for attr in list(ob.data.color_attributes):
        ob.data.color_attributes.remove(attr)
    ob.select_set(True)
for mat in bpy.data.materials:
    mat.use_nodes = False
result = bpy.ops.export_scene.gltf(filepath=output, export_format='GLB', use_selection=True, export_animations=False, export_skins=False, export_morph=False, export_texcoords=True, export_normals=True, export_materials='EXPORT', export_cameras=False, export_lights=False)
if 'FINISHED' not in result:
    raise RuntimeError('GLB export failed')
