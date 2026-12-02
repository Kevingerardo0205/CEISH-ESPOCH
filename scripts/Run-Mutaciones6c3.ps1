<#
.SYNOPSIS
  Bucle de mutaciones E2E de TSK-015-N28-6c-3 (F01 a F09): aplica cada una con Switch-Mutacion-6c3.ps1,
  corre el E2E, la deshace SIEMPRE (finally) y comprueba que src quede limpio.

.DESCRIPTION
  - Una mutación se da por DETECTADA si el comando de pruebas termina con código distinto de cero.
  - Antes y después de cada mutación se exige `git status --porcelain -- src` vacío; si src queda sucio,
    el bucle se DETIENE (no sigue mutando sobre un árbol sucio).
  - Requiere ceish_test_db accesible, como el E2E de reposición. No imprime variables de entorno.
  - Un archivo de registro por mutación en LogDir (fuera del repositorio).

.PARAMETER Ids
  Ids a correr (por defecto, F01 a F09).

.PARAMETER RepoRoot
  Raíz del repositorio (por defecto, la carpeta superior a scripts/). Se puede apuntar a una copia.

.PARAMETER TestCommand
  Comando de pruebas (por defecto, el E2E de reposición con jest en serie).

.PARAMETER LogDir
  Directorio de los registros (por defecto, uno temporal fuera del repositorio).
#>
[CmdletBinding()]
param(
  [string[]]$Ids = @('F01', 'F02', 'F03', 'F04', 'F05', 'F06', 'F07', 'F08', 'F09'),

  [string]$RepoRoot = '',

  [string]$TestCommand = 'npx jest --config ./test/jest-e2e.json --forceExit --runInBand test/evaluations-replenishment.e2e-spec.ts',

  [string]$LogDir = ''
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

# powershell.exe -File entrega -Ids F01,F02 como un solo texto: se separa por comas.
$Ids = @($Ids | ForEach-Object { $_ -split ',' } | ForEach-Object { $_.Trim() } | Where-Object { $_ -ne '' })

if ($RepoRoot -ne '') { $raizRepo = (Resolve-Path -LiteralPath $RepoRoot).Path }
else { $raizRepo = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path }
if ($LogDir -ne '') { $carpetaRegistros = $LogDir }
else { $carpetaRegistros = Join-Path ([System.IO.Path]::GetTempPath()) 'mutaciones-6c3-registros' }
if (-not (Test-Path -LiteralPath $carpetaRegistros)) { New-Item -ItemType Directory -Path $carpetaRegistros | Out-Null }
$scriptCambio = Join-Path $PSScriptRoot 'Switch-Mutacion-6c3.ps1'

function Get-SrcSucio {
  # Líneas de `git status --porcelain -- src`; vacío si src está limpio.
  $lineas = @(& git -C $raizRepo status --porcelain -- src)
  return @($lineas | Where-Object { $_ -ne '' })
}

function Invoke-Pruebas {
  param([string]$RutaRegistro)
  # La redirección la hace cmd: en PowerShell 5.1, 2>&1 sobre un ejecutable nativo falsea el código de salida.
  $lineaCmd = '"' + $TestCommand + ' > "' + $RutaRegistro + '" 2>&1"'
  Push-Location -LiteralPath $raizRepo
  try {
    & cmd.exe /d /s /c $lineaCmd
    return $LASTEXITCODE
  }
  finally { Pop-Location }
}

function Get-ResumenPruebas {
  param([string]$RutaRegistro)
  if (-not (Test-Path -LiteralPath $RutaRegistro)) { return '' }
  $linea = Select-String -LiteralPath $RutaRegistro -Pattern '^Tests:' | Select-Object -Last 1
  if ($null -eq $linea) { return 'sin resumen de Tests' }
  return $linea.Line.Trim()
}

$sucioInicial = @(Get-SrcSucio)
if ($sucioInicial.Count -gt 0) {
  Write-Output 'src NO está limpio; el bucle no empieza:'
  $sucioInicial | ForEach-Object { Write-Output ('  ' + $_) }
  exit 2
}

$resultados = New-Object System.Collections.Generic.List[object]
$detenido = $false

foreach ($idActual in $Ids) {
  $rutaRegistro = Join-Path $carpetaRegistros ($idActual + '.log')
  $codigoSalida = -1
  $falloDeshacer = $false
  try {
    & $scriptCambio -Action Apply -MutationId $idActual -RepoRoot $raizRepo
    $codigoSalida = Invoke-Pruebas -RutaRegistro $rutaRegistro
  }
  finally {
    try { & $scriptCambio -Action Undo -MutationId $idActual -RepoRoot $raizRepo }
    catch { $falloDeshacer = $true; Write-Output ("ERROR al deshacer {0}: {1}" -f $idActual, $_.Exception.Message) }
  }

  $sucioDespues = @(Get-SrcSucio)
  $detectada = ($codigoSalida -ne 0)
  $resultados.Add([pscustomobject]@{
      Id        = $idActual
      Detectada = $(if ($detectada) { 'SI' } else { 'NO' })
      Codigo    = $codigoSalida
      Pruebas   = Get-ResumenPruebas -RutaRegistro $rutaRegistro
      SrcLimpio = $(if (($sucioDespues.Count -eq 0) -and (-not $falloDeshacer)) { 'SI' } else { 'NO' })
    })

  if (($sucioDespues.Count -gt 0) -or $falloDeshacer) {
    Write-Output ("src quedó sucio tras {0}; el bucle se detiene." -f $idActual)
    $sucioDespues | ForEach-Object { Write-Output ('  ' + $_) }
    $detenido = $true
    break
  }
}

$resultados | Format-Table -AutoSize | Out-String | Write-Output
Write-Output ("Registros en {0}" -f $carpetaRegistros)

$noDetectadas = @($resultados | Where-Object { $_.Detectada -eq 'NO' })
if ($detenido) { exit 3 }
if ($noDetectadas.Count -gt 0) {
  Write-Output ("NO detectadas: {0}" -f (($noDetectadas | ForEach-Object { $_.Id }) -join ', '))
  exit 1
}
Write-Output 'Todas las mutaciones fueron detectadas y src quedó limpio.'
exit 0
