# Local asset library

`createAssetLibrary(path)` stores a versioned index, content-addressed asset data and PNG previews. Library copies survive removal of the source file. Linked assets keep the original path in the local index and can be relinked to identical content. Embedded imports return validated bytes to a project integration. The public library DTO omits local paths.

The worker API in `image-codec.mjs` decodes static PNG and JPEG and supports cancellation. Output pixels are top-origin straight RGBA8. Byte, dimension, PNG inflation, JPEG memory and job limits are checked before or during decode. The library keeps its previews separate from imported content.

The asset controller exposes named IPC for browsing, imports through native pickers, favorites, relink, remove, export and applying constant materials. See `docs/STAGE08.md` for operation details and scope.
