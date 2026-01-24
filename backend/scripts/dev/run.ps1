Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

Push-Location (Split-Path -Parent (Split-Path -Parent $PSScriptRoot))
try {
  uv run uvicorn app.main.main:app --reload --host 127.0.0.1 --port 8000
} finally {
  Pop-Location
}
