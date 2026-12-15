# Set the project version everywhere it lives:
#   Cargo.toml ([workspace.package] version), Cargo.lock, plugin manifest.json
#
#   pwsh scripts/bump-version.ps1 0.2.0
#
# Then: move the [Unreleased] notes in CHANGELOG.md under the new version,
#       git commit -am "chore: release v0.2.0"; git tag v0.2.0; git push --follow-tags
# Pushing the tag makes GitHub Actions build the plugin zip and publish a release.
param([Parameter(Mandatory)][ValidatePattern('^\d+\.\d+\.\d+$')][string]$Version)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot

$cargo = Join-Path $root 'Cargo.toml'
$text = Get-Content -Raw $cargo
$new = $text -replace '(?ms)(\[workspace\.package\].*?^version\s*=\s*")[^"]+(")', "`${1}$Version`${2}"
if ($new -eq $text -and $text -notmatch "version = `"$Version`"") { throw 'workspace version not found in Cargo.toml' }
Set-Content -NoNewline -LiteralPath $cargo -Value $new

$manifest = Join-Path $root 'plugin/open-gcp-editor/manifest.json'
$text = Get-Content -Raw $manifest
$new = $text -replace '("version"\s*:\s*")[^"]+(")', "`${1}$Version`${2}"
Set-Content -NoNewline -LiteralPath $manifest -Value $new

Push-Location $root
try { cargo metadata --format-version 1 --offline *> $null } finally { Pop-Location }

Write-Host "Version set to $Version. Update CHANGELOG.md, then commit and tag v$Version."
