# tools/sync-release.ps1 -- thin wrapper around `npm run sync:release`.
#
# The real logic lives in tools/sync-release.js (Node), same toolchain as
# build-3d.js / check-release.js. This file is kept ASCII-only on purpose:
# Windows PowerShell 5.1 misreads UTF-8-without-BOM scripts, so any Chinese
# text here would break depending on editor/save encoding. Do not add
# non-ASCII characters to this file.
#
# Usage:
#   npm run sync:release
#   powershell -NoProfile -ExecutionPolicy Bypass -File tools\sync-release.ps1

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
& node (Join-Path $root 'tools\sync-release.js')
exit $LASTEXITCODE