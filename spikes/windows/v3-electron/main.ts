// Kiểm chứng V3: tiến trình do Task Scheduler gọi giải mã được bằng safeStorage và mở được cửa sổ ẩn.
// Chạy từ PowerShell ở gốc repo:
//   $electron = "$PWD\node_modules\electron\dist\electron.exe"
//   $main = "$PWD\spikes\windows\v3-electron\main.ts"
//   $dir = "$env:TEMP\signaldesk-spike-v3"
//   & $electron $main --mode=seal "--dir=$dir" | Out-Host
//   .\spikes\windows\v1-task.ps1 -Command $electron -Arguments "`"$main`" --mode=open `"--dir=$dir`"" -Marker "$dir\open.json"
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { getPriority } from 'node:os'
import { join } from 'node:path'
import { app, BrowserWindow, safeStorage } from 'electron'

const SECRET = 'signaldesk-spike-v3'

const arg = (name: string): string =>
  process.argv.find((value) => value.startsWith(`--${name}=`))?.slice(name.length + 3) ?? ''
const mode = arg('mode')
const dir = arg('dir')

mkdirSync(dir, { recursive: true })
// safeStorage giữ khóa trong userData, nên lần seal và lần open phải dùng chung thư mục này.
app.setPath('userData', join(dir, 'userData'))

async function seal(): Promise<object> {
  writeFileSync(join(dir, 'sealed.bin'), await safeStorage.encryptStringAsync(SECRET))
  return { sealed: true }
}

async function open(): Promise<object> {
  const { result } = await safeStorage.decryptStringAsync(readFileSync(join(dir, 'sealed.bin')))

  const window = new BrowserWindow({
    show: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  })
  await window.loadURL('data:text/html,<body><script>document.body.dataset.ran = "yes"</script></body>')
  const probe: unknown = await window.webContents.executeJavaScript(
    '({ scriptRan: document.body.dataset.ran === "yes", hasRequire: typeof require !== "undefined" })',
  )

  // getPriority: 0 là bình thường, 10 là below normal.
  return { decrypted: result === SECRET, visible: window.isVisible(), probe, priority: getPriority() }
}

app.whenReady().then(async () => {
  let report: object
  try {
    report = await (mode === 'seal' ? seal() : open())
  } catch (error) {
    report = { error: String(error) }
  }
  const line = JSON.stringify(report)
  console.log(line)
  writeFileSync(join(dir, `${mode}.json`), line)
  // app.exit() không ghi Local State, làm mất khóa safeStorage vừa tạo; app.quit() thì ghi đủ.
  if ('error' in report) app.exit(1)
  else app.quit()
})
