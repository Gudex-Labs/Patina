# Material resources

Version 1 `.patmat` is a UTF-8 JSON bundle with a material name, tags, provenance, channel maps and embedded image data. Each image is named by its SHA-256 digest. The validator requires every embedded image to be referenced by at least one channel and every texture reference to resolve inside the bundle.

Color constants follow the existing fill-layer sRGB convention. Texture channels declare color space, projection, filtering, two-component scale and offset, and rotation in radians. The reference sampler uses bottom-origin UV coordinates and repeats across tile boundaries. The library's sphere previews use the Patina studio lighting functions and resolve the resource's actual maps.

Patina currently copies constant material values into a selected fill layer as one undoable command. Texture-backed material application requires spatial fill maps in the project and viewport. See `docs/STAGE08.md`.
