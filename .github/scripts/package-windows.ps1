# SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
# SPDX-License-Identifier: MIT

$ErrorActionPreference = 'Stop'
$source = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).Path
$electron = Join-Path $source 'node_modules/electron/dist'
$output = Join-Path $source 'dist/github-windows'
$app = Join-Path $output 'resources/app'

if (Test-Path -LiteralPath $output) {
    throw "Build output already exists: $output"
}

New-Item -ItemType Directory -Path $app -Force | Out-Null
Get-ChildItem -LiteralPath $electron | Where-Object Name -ne 'resources' |
    Copy-Item -Destination $output -Recurse
Get-ChildItem -LiteralPath (Join-Path $electron 'resources') |
    Where-Object Name -ne 'default_app.asar' |
    Copy-Item -Destination (Join-Path $output 'resources') -Recurse
Rename-Item -LiteralPath (Join-Path $output 'electron.exe') -NewName 'Patina.exe'

$files = @('package.json', 'LICENSE', 'NOTICE', 'ASSET-LICENSE.txt', 'desktop', 'packages', 'vendor', 'scripts/convert-fbx.py')
$files += Get-ChildItem -LiteralPath (Join-Path $source 'assets/brand') -File -Exclude '*.md' |
    ForEach-Object { 'assets/brand/' + $_.Name }
$files += @('assets/starter/LICENSE', 'assets/starter/CC0-MESHES.txt', 'assets/starter/CC0-1.0.txt',
    'assets/starter/mesh', 'assets/starter/baking', 'assets/starter/tools')
$files += @('node_modules/pngjs', 'node_modules/jpeg-js')
foreach ($file in $files) {
    $destination = Join-Path $app $file
    New-Item -ItemType Directory -Path (Split-Path -Parent $destination) -Force | Out-Null
    Copy-Item -LiteralPath (Join-Path $source $file) -Destination $destination -Recurse
}

$legal = New-Item -ItemType Directory -Path (Join-Path $app 'legal')
foreach ($name in @('TERMS.txt', 'USE.txt', 'PRIVACY.txt', 'THIRD-PARTY.txt')) {
    Copy-Item -LiteralPath (Join-Path $source "packaging/legal/$name") -Destination $legal.FullName
}
