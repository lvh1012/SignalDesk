# Kiểm chứng V1: tạo, chạy, xóa task bằng XML bằng tài khoản thường.
# Truyền -Command/-Arguments/-Marker để task chạy chương trình khác (V3); chương trình đó phải ghi file Marker.
param(
  [string]$Command,
  [string]$Arguments,
  [string]$Marker
)
$ErrorActionPreference = 'Stop'

$taskName = 'SignalDesk\Spike'
$work = Join-Path $env:TEMP 'signaldesk-spike-v1'
New-Item -ItemType Directory -Force $work | Out-Null
if (-not $Command) {
  $Marker = Join-Path $work 'marker.txt'
  $Command = "$env:SystemRoot\System32\cmd.exe"
  $Arguments = "/c echo ran>>`"$Marker`""
}

$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$isAdmin = [bool]($identity.Groups | Where-Object Value -eq 'S-1-5-32-544') -or
  ([Security.Principal.WindowsPrincipal]$identity).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
"isAdmin=$isAdmin"

$service = New-Object -ComObject Schedule.Service
$service.Connect()
$hadFolder = [bool]($service.GetFolder('\').GetFolders(0) | Where-Object Name -eq 'SignalDesk')

function Invoke-Schtasks {
  # schtasks ghi lỗi ra stderr; với 'Stop', PowerShell 5.1 sẽ ném trước khi đọc được exit code.
  $ErrorActionPreference = 'Continue'
  $output = & schtasks.exe @args 2>&1 | Out-String
  if ($LASTEXITCODE -ne 0) { throw "schtasks $($args[0]) thất bại ($LASTEXITCODE): $output" }
  $output
}

function Wait-Marker([int]$seconds) {
  $deadline = (Get-Date).AddSeconds($seconds)
  while (-not (Test-Path $Marker)) {
    if ((Get-Date) -gt $deadline) { return $false }
    Start-Sleep -Seconds 1
  }
  $true
}

$start = (Get-Date).AddMinutes(2)
$start = $start.AddSeconds(-$start.Second)
$xml = Get-Content (Join-Path $PSScriptRoot 'v1-task.xml') -Raw -Encoding UTF8
$values = @{
  StartBoundary = $start.ToString('yyyy-MM-ddTHH:mm:ss')
  UserId        = $identity.Name
  Command       = $Command
  Arguments     = $Arguments
}
foreach ($key in $values.Keys) {
  $xml = $xml.Replace("{{$key}}", [Security.SecurityElement]::Escape($values[$key]))
}
$xmlFile = Join-Path $work 'task.xml'
Set-Content $xmlFile $xml -Encoding Unicode

try {
  Remove-Item $Marker -ErrorAction SilentlyContinue
  Invoke-Schtasks /create /xml $xmlFile /tn $taskName /f

  # Đọc qua COM vì XML của /query lược các thiết lập đang ở giá trị mặc định.
  # LogonType 3 = InteractiveToken, RunLevel 0 = LeastPrivilege, MultipleInstances 0 = Parallel.
  $definition = $service.GetFolder('\SignalDesk').GetTask('Spike').Definition
  $definition.Principal | Format-List LogonType, RunLevel | Out-String
  $definition.Settings | Format-List MultipleInstances, DisallowStartIfOnBatteries, StopIfGoingOnBatteries,
    StartWhenAvailable, WakeToRun, ExecutionTimeLimit, Priority | Out-String

  Invoke-Schtasks /run /tn $taskName
  "onDemandRun=$(Wait-Marker 60)"
  Get-Content $Marker

  # Chờ trigger tự nổ, vì /run không chứng minh được lịch hoạt động.
  Remove-Item $Marker -ErrorAction SilentlyContinue
  "scheduledStart=$($start.ToString('HH:mm:ss'))"
  "triggeredRun=$(Wait-Marker 180) at $((Get-Date).ToString('HH:mm:ss'))"
  Get-Content $Marker
}
finally {
  $ErrorActionPreference = 'Continue'
  & schtasks.exe /delete /tn $taskName /f 2>&1 | Out-String
  "deleteExit=$LASTEXITCODE"
  if (-not $hadFolder) {
    try { $service.GetFolder('\').DeleteFolder('SignalDesk', 0); 'folderDeleted=True' }
    catch { "folderDeleted=False: $($_.Exception.Message)" }
  }
}
