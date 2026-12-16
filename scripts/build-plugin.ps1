# Build the WebODM plugin zip: dist/open-gcp-editor.zip
#
#   pwsh scripts/build-plugin.ps1          # build the plugin zip
#   pwsh scripts/build-plugin.ps1 -Dev     # also put the WASM in web/pkg for local testing
#
# Needs: rustup target add wasm32-unknown-unknown
#        cargo install wasm-bindgen-cli --version <same as crates/gcp-wasm/Cargo.toml>
param([switch]$Dev)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$plugin = 'open-gcp-editor'
$dist = Join-Path $root 'dist'
$stage = Join-Path $dist "staging/$plugin"
$zip = Join-Path $dist "$plugin.zip"

Push-Location $root
try {
    cargo build -p gcp-wasm --target wasm32-unknown-unknown --release
    if ($LASTEXITCODE) { throw 'cargo build failed' }

    if (Test-Path (Join-Path $dist 'staging')) { Remove-Item -Recurse -Force (Join-Path $dist 'staging') }
    New-Item -ItemType Directory -Force $stage | Out-Null
    Copy-Item -Recurse "plugin/$plugin/*" $stage
    Copy-Item -Recurse web "$stage/public"
    if (Test-Path "$stage/public/pkg") { Remove-Item -Recurse -Force "$stage/public/pkg" }

    wasm-bindgen --target web --no-typescript --out-dir "$stage/public/pkg" `
        target/wasm32-unknown-unknown/release/gcp_wasm.wasm
    if ($LASTEXITCODE) { throw 'wasm-bindgen failed' }

    # WebODM loads index.html with ?v=<version>, but the files it loads keep
    # their plain URLs, so after an upgrade browsers can mix a new index.html
    # with a cached app.js, i18n.js or style.css. Give each one the version too.
    $version = (Get-Content "plugin/$plugin/manifest.json" -Raw | ConvertFrom-Json).version
    $stamps = @{
        'index.html' = @('href="vendor/leaflet/leaflet.css"', 'href="style.css"',
                         'src="vendor/leaflet/leaflet.js"', 'src="app.js"')
        'app.js'     = @("'./pkg/gcp_wasm.js'", "'./i18n.js'", "'./pkg/gcp_wasm_bg.wasm'")
    }
    foreach ($file in $stamps.Keys) {
        $path = Join-Path "$stage/public" $file
        $text = [IO.File]::ReadAllText($path)
        foreach ($ref in $stamps[$file]) {
            if (-not $text.Contains($ref)) { throw "build-plugin: $ref not found in $file" }
            $quote = $ref[-1]
            $text = $text.Replace($ref, $ref.Substring(0, $ref.Length - 1) + "?v=$version" + $quote)
        }
        [IO.File]::WriteAllText($path, $text)
    }

    if ($Dev) {
        if (Test-Path web/pkg) { Remove-Item -Recurse -Force web/pkg }
        Copy-Item -Recurse "$stage/public/pkg" web/pkg
    }

    # One root folder, '/' separators: WebODM extracts this on Linux.
    Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
    if (Test-Path $zip) { Remove-Item -Force $zip }
    $archive = [System.IO.Compression.ZipFile]::Open($zip, 'Create')
    try {
        $base = (Resolve-Path (Join-Path $dist 'staging')).Path
        Get-ChildItem -Recurse -File $stage | ForEach-Object {
            $entry = $_.FullName.Substring($base.Length + 1).Replace('\', '/')
            [void][System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
                $archive, $_.FullName, $entry, [System.IO.Compression.CompressionLevel]::Optimal)
        }
    } finally {
        $archive.Dispose()
    }

    $size = [math]::Round((Get-Item $zip).Length / 1KB)
    Write-Host "Plugin built: $zip ($size KB)"
} finally {
    Pop-Location
}
