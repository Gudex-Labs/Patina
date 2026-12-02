<p align="center">
  <img src="assets/brand/patina-256.png" width="112" height="112" alt="Patina logo">
</p>

<h1 align="center">Patina</h1>

<p align="center"><strong>A desktop editor for 3D texture painting and PBR materials.</strong></p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-087F65" alt="MIT license"></a>
  <a href="#quick-start"><img src="https://img.shields.io/badge/Node.js-22.12%2B-2F6F3E" alt="Node.js 22.12 or newer"></a>
  <a href="#quick-start"><img src="https://img.shields.io/badge/platform-Windows-2464A0" alt="Windows"></a>
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#features">Features</a> ·
  <a href="#development">Development</a> ·
  <a href="#license">License</a>
</p>

![Patina workspace showing the mesh map baking controls](screenshots/10-advanced-bake.png)

## Quick start

Use Windows, Node.js 22.12 or newer, and a GPU with WebGL2 support. From PowerShell:

```powershell
git clone https://github.com/Gudex-Labs/Patina.git
cd Patina
npm ci
npm start
```

Create a project, import a mesh with UVs, and paint in the 3D viewport or on the UV canvas. Save your editable project as a `.patina` file and export its texture maps when ready.

## Features

- Import static OBJ, glTF/GLB, PLY, and supported FBX meshes. Inspect UVs and work with separate UDIM tiles.
- Paint and erase across PBR channels using layers, masks, projection, and smart materials.
- Bake mesh maps and export individual or packed 8-bit PNG textures.
- Work at up to 4K for one texture set or up to 2K for four texture sets. Static meshes are limited to 60,000 triangles.
- Work offline with local projects, undo, and recovery.

## Development

```powershell
npm run check
npm test
npm exec --no -- install-electron
npm run qa:native
```

The native smoke test requires Electron and WebGL2. [Changelog](CHANGELOG.md)

### Windows builds on GitHub

The **Windows build** workflow packages Patina for Windows x64 on pushes to `main` and on manual runs. It requires no signing keys or release QA approvals. Download the `Patina-Windows-x64` artifact, extract the ZIP, and launch `Patina.exe`. [GitHub Actions](https://github.com/Gudex-Labs/Patina/actions/workflows/windows-build.yml)

### Optional PBR material library

Use Python 3 to download the ambientCG material catalog. Patina reads the prepared catalog from `assets/starter/real-materials/`. The catalog is also required by `npm run qa:assets` and `npm run qa:release`.

```powershell
python scripts/download-real-materials.py
npm run qa:assets
```

## License

Patina's source code and software documentation are available under the MIT License. The included starter graphics and third-party components carry their respective licenses. [MIT License](LICENSE) · [Asset license](ASSET-LICENSE.txt) · [Notices](NOTICE) · [Third-party licenses](packaging/legal/THIRD-PARTY.txt)
