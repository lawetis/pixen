param([ValidateSet("Run","Dev","Web","Build")][string]$Mode="Run")
$ErrorActionPreference="Stop"
$oldPath=$env:Path
$oldCargo=$env:CARGO_HOME
$oldRust=$env:RUSTUP_HOME
$oldPython=$env:PIXEN_PYTHON
Push-Location $PSScriptRoot
try {
  if(!(Test-Path .venv\Scripts\python.exe)){throw "Run uv sync --locked --extra cpu --python 3.12 first."}
  $env:PIXEN_PYTHON=(Resolve-Path .venv\Scripts\python.exe).Path
  if(Test-Path .tools\cargo\bin\cargo.exe){
    $env:CARGO_HOME="$PWD\.tools\cargo"
    $env:RUSTUP_HOME="$PWD\.tools\rustup"
    $env:Path="$env:CARGO_HOME\bin;$env:Path"
  }
  Set-Location desktop
  switch($Mode) {
    Run {
      $exe="src-tauri\target\release\pixen.exe"
      if(!(Test-Path $exe)){throw "Build first: .\dev.ps1 -Mode Build"}
      & $exe
      return
    }
    Dev {pnpm tauri dev}
    Web {pnpm dev}
    Build {pnpm tauri build --bundles nsis}
  }
  if($LASTEXITCODE){throw "pnpm failed: $LASTEXITCODE"}
} finally {
  Pop-Location
  $env:Path=$oldPath
  $env:CARGO_HOME=$oldCargo
  $env:RUSTUP_HOME=$oldRust
  $env:PIXEN_PYTHON=$oldPython
}
