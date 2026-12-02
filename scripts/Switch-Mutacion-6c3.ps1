<#
.SYNOPSIS
  Aplica o deshace UNA mutación de TSK-015-N28-6c-3 (ids F01 a F09) sobre el código de src/.

.DESCRIPTION
  Las mutaciones viven en una tabla dentro de la función Get-TablaMutaciones. Apply guarda los bytes
  originales del archivo en disco (fuera del repositorio) y escribe la versión mutada; Undo restaura
  esos bytes y comprueba el md5. Cada texto a reemplazar debe aparecer EXACTAMENTE una vez en su
  archivo; si no, el script se detiene sin escribir. Solo puede haber una mutación aplicada a la vez.
  No usa git ni toca nada fuera del archivo mutado y del directorio de respaldo.

.PARAMETER Action
  Apply | Undo | List | Check (Check solo verifica que cada texto aparezca una vez; no escribe).

.PARAMETER MutationId
  F01 a F09 (obligatorio con Apply y Undo).

.PARAMETER RepoRoot
  Raíz del repositorio (por defecto, la carpeta superior a scripts/). Se puede apuntar a una copia.

.PARAMETER BackupDir
  Directorio de respaldo (por defecto, uno temporal fuera del repositorio).
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)]
  [ValidateSet('Apply', 'Undo', 'List', 'Check')]
  [string]$Action,

  [string]$MutationId = '',

  [string]$RepoRoot = '',

  [string]$BackupDir = ''
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Get-TablaMutaciones {
  # Cada entrada: Id, Desc, File (relativo a la raíz) y Edits (lista de Old/New; '`n' = salto de línea,
  # que se convierte al del archivo). Cada Old debe aparecer una sola vez.
  $rutaCasoUso = 'src/modules/evaluations/application/services/create-meeting.use-case.ts'
  $rutaRepoReuniones = 'src/modules/evaluations/infrastructure/repositories/meeting-typeorm.repository.ts'
  $rutaRepoEvaluaciones = 'src/modules/evaluations/infrastructure/repositories/evaluation.typeorm.repository.ts'
  $rutaAdaptador = 'src/modules/evaluations/application/services/evaluator-assignment-adapter.service.ts'
  $rutaAlerta = 'src/modules/evaluations/application/services/unscheduled-protocols-alert.service.ts'

  $bloquePlazo = (@(
      '      if (pending.length > 0) {',
      '        throw new ConflictException(',
      '          `PLAZO_EVALUACION_NO_VENCIDO: ${pending.map(describeReviewDeadlinePending).join(''\n'')}`,',
      '        );',
      '      }',
      ''
    ) -join "`n")
  $cierrePiso = (@(
      '          `GRUPO_EVALUADORES_INCOMPLETO: ${shortfalls.join(''\n'')}`,',
      '        );',
      '      }',
      ''
    ) -join "`n")

  return @(
    @{
      Id = 'F01'; Desc = 'quitar el piso de 2'; File = $rutaCasoUso
      Edits = @(@{
          Old = '  if (group.profileNames.length < MIN_ASSIGNED_EVALUATORS) {'
          New = '  if (false) {'
        })
    },
    @{
      Id = 'F02'; Desc = 'contar el estado 5 en el piso'; File = $rutaRepoReuniones
      Edits = @(@{
          Old = '        [AssignmentStatus.ASSIGNED, AssignmentStatus.COMPLETED],'
          New = '        [AssignmentStatus.SUGGESTED, AssignmentStatus.ASSIGNED, AssignmentStatus.COMPLETED],'
        })
    },
    @{
      Id = 'F03'; Desc = 'quitar la composición'; File = $rutaCasoUso
      Edits = @(@{
          Old = '  if (missing) {'
          New = '  if (false) {'
        })
    },
    @{
      Id = 'F04'; Desc = 'invertir plazo y piso (el piso responde antes que el plazo)'; File = $rutaCasoUso
      Edits = @(
        @{ Old = $bloquePlazo; New = '' },
        @{ Old = $cierrePiso; New = ($cierrePiso + "`n" + $bloquePlazo) }
      )
    },
    @{
      Id = 'F05'; Desc = 'quitar el 409 de las rutas de asignación'; File = $rutaRepoEvaluaciones
      Edits = @(@{
          Old = '      if (Number(versionRows[0]?.numero_version ?? 1) > 1) {'
          New = '      if (false) {'
        })
    },
    @{
      Id = 'F06'; Desc = '409 solo en una ruta (assign-peer-evaluators ya no llega a la guarda)'; File = $rutaAdaptador
      Edits = @(@{
          Old = '      versionId: dto.versionId,'
          New = '      versionId: dto.versionId ?? 0,'
        })
    },
    @{
      Id = 'F07'; Desc = 'piso aplicado también a la v1'; File = $rutaRepoReuniones
      Edits = @(@{
          Old = '          AND vp.numero_version > 1'
          New = '          AND vp.numero_version > 0'
        })
    },
    @{
      Id = 'F08'; Desc = 'v2 en espera fuera de la lista'; File = $rutaRepoEvaluaciones
      Edits = @(@{
          Old = '          AND vp.numero_version > 1'
          New = '          AND vp.numero_version > 99'
        })
    },
    @{
      Id = 'F09'; Desc = 'v2 en espera fuera de la alerta'; File = $rutaAlerta
      Edits = @(@{
          Old = '        .filter((version) => version.stage !== null)'
          New = '        .filter(() => false)'
        })
    }
  )
}

function Get-RaizRepositorio {
  if ($RepoRoot -ne '') { return (Resolve-Path -LiteralPath $RepoRoot).Path }
  return (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
}

function Get-DirectorioRespaldo {
  if ($BackupDir -ne '') { $carpeta = $BackupDir }
  else { $carpeta = Join-Path ([System.IO.Path]::GetTempPath()) 'mutaciones-6c3' }
  if (-not (Test-Path -LiteralPath $carpeta)) { New-Item -ItemType Directory -Path $carpeta | Out-Null }
  return (Resolve-Path -LiteralPath $carpeta).Path
}

function Get-Md5Bytes {
  param([byte[]]$Contenido)
  $algoritmo = [System.Security.Cryptography.MD5]::Create()
  try { return ([System.BitConverter]::ToString($algoritmo.ComputeHash($Contenido))).Replace('-', '').ToLowerInvariant() }
  finally { $algoritmo.Dispose() }
}

function Get-Mutacion {
  param([string]$Wanted)
  $encontradas = @(Get-TablaMutaciones | Where-Object { $_.Id -eq $Wanted })
  if ($encontradas.Count -ne 1) { throw "Mutación desconocida: '$Wanted'. Use F01 a F09." }
  return $encontradas[0]
}

function ConvertTo-SaltoDelArchivo {
  param([string]$Texto, [string]$Salto)
  return $Texto.Replace("`r`n", "`n").Replace("`n", $Salto)
}

function Get-TextoMutado {
  # Devuelve el texto mutado o lanza si algún Old no aparece exactamente una vez.
  param([string]$TextoOriginal, $Mutacion)
  if ($TextoOriginal.Contains("`r`n")) { $salto = "`r`n" } else { $salto = "`n" }
  $resultado = $TextoOriginal
  foreach ($edicion in $Mutacion.Edits) {
    $buscado = ConvertTo-SaltoDelArchivo -Texto $edicion.Old -Salto $salto
    $nuevo = ConvertTo-SaltoDelArchivo -Texto $edicion.New -Salto $salto
    $apariciones = 0
    $posicion = $resultado.IndexOf($buscado, [System.StringComparison]::Ordinal)
    while ($posicion -ge 0) {
      $apariciones++
      $posicion = $resultado.IndexOf($buscado, $posicion + $buscado.Length, [System.StringComparison]::Ordinal)
    }
    if ($apariciones -ne 1) {
      throw "$($Mutacion.Id): el texto a reemplazar aparece $apariciones veces en $($Mutacion.File) (debe ser 1)."
    }
    $resultado = $resultado.Replace($buscado, $nuevo)
  }
  return $resultado
}

function Invoke-Aplicar {
  param([string]$Wanted)
  $mutacion = Get-Mutacion -Wanted $Wanted
  $raiz = Get-RaizRepositorio
  $carpetaRespaldo = Get-DirectorioRespaldo
  $pendientes = @(Get-ChildItem -LiteralPath $carpetaRespaldo -Filter '*.meta' -ErrorAction SilentlyContinue)
  if ($pendientes.Count -gt 0) {
    throw "Hay una mutación aplicada sin deshacer ($($pendientes[0].BaseName)). Ejecute Undo primero."
  }
  $archivo = Join-Path $raiz $mutacion.File
  if (-not (Test-Path -LiteralPath $archivo)) { throw "No existe $archivo" }
  $codificacion = New-Object System.Text.UTF8Encoding($false)
  $bytesOriginales = [System.IO.File]::ReadAllBytes($archivo)
  $textoMutado = Get-TextoMutado -TextoOriginal $codificacion.GetString($bytesOriginales) -Mutacion $mutacion
  # Respaldo de bytes ANTES de escribir; si falla, no se muta.
  $rutaBytes = Join-Path $carpetaRespaldo ($mutacion.Id + '.bak')
  [System.IO.File]::WriteAllBytes($rutaBytes, $bytesOriginales)
  $meta = @($archivo, (Get-Md5Bytes -Contenido $bytesOriginales))
  [System.IO.File]::WriteAllLines((Join-Path $carpetaRespaldo ($mutacion.Id + '.meta')), $meta)
  [System.IO.File]::WriteAllBytes($archivo, $codificacion.GetBytes($textoMutado))
  Write-Output ("{0} aplicada: {1} ({2})" -f $mutacion.Id, $mutacion.Desc, $mutacion.File)
}

function Invoke-Deshacer {
  param([string]$Wanted)
  $mutacion = Get-Mutacion -Wanted $Wanted
  $carpetaRespaldo = Get-DirectorioRespaldo
  $rutaMeta = Join-Path $carpetaRespaldo ($mutacion.Id + '.meta')
  $rutaBytes = Join-Path $carpetaRespaldo ($mutacion.Id + '.bak')
  if (-not (Test-Path -LiteralPath $rutaMeta) -or -not (Test-Path -LiteralPath $rutaBytes)) {
    Write-Output ("{0}: no hay nada que deshacer." -f $mutacion.Id)
    return
  }
  $lineasMeta = @(Get-Content -LiteralPath $rutaMeta)
  $archivo = $lineasMeta[0]
  $md5Esperado = $lineasMeta[1]
  $bytesOriginales = [System.IO.File]::ReadAllBytes($rutaBytes)
  [System.IO.File]::WriteAllBytes($archivo, $bytesOriginales)
  $md5Actual = Get-Md5Bytes -Contenido ([System.IO.File]::ReadAllBytes($archivo))
  if ($md5Actual -ne $md5Esperado) {
    throw "$($mutacion.Id): el md5 tras restaurar ($md5Actual) no coincide con el original ($md5Esperado). Respaldo conservado en $carpetaRespaldo."
  }
  Remove-Item -LiteralPath $rutaMeta, $rutaBytes -Force
  Write-Output ("{0} deshecha: {1} (md5 {2})" -f $mutacion.Id, $archivo, $md5Actual)
}

function Invoke-Verificar {
  $raiz = Get-RaizRepositorio
  $codificacion = New-Object System.Text.UTF8Encoding($false)
  foreach ($mutacion in (Get-TablaMutaciones)) {
    $archivo = Join-Path $raiz $mutacion.File
    $textoMutado = Get-TextoMutado -TextoOriginal $codificacion.GetString([System.IO.File]::ReadAllBytes($archivo)) -Mutacion $mutacion
    Write-Output ("{0} OK ({1} caracteres tras mutar) {2}" -f $mutacion.Id, $textoMutado.Length, $mutacion.Desc)
  }
}

switch ($Action) {
  'List' {
    foreach ($mutacion in (Get-TablaMutaciones)) { Write-Output ("{0}  {1}  [{2}]" -f $mutacion.Id, $mutacion.Desc, $mutacion.File) }
  }
  'Check' { Invoke-Verificar }
  'Apply' { Invoke-Aplicar -Wanted $MutationId }
  'Undo' { Invoke-Deshacer -Wanted $MutationId }
}
