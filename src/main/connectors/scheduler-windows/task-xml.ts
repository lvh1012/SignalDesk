// XML của task nền (contracts/background-run.md). `schtasks` không có cờ cho vài thiết lập nên phải qua XML.

export interface TaskDefinition {
  command: string
  args: readonly string[]
  intervalMinutes: number
  startAt: Date
}

const ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&apos;',
}
const escape = (text: string) => text.replace(/[&<>"']/g, (char) => ENTITIES[char]!)

/** Đường dẫn Windows không chứa được dấu nháy kép, nên chỉ cần bọc khi có khoảng trắng. */
const quote = (arg: string) => (/\s/.test(arg) ? `"${arg}"` : arg)

/** Giờ địa phương không kèm múi giờ, đúng dạng Task Scheduler hiểu. */
const localTime = (date: Date) =>
  new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 19)

// Không ghi `UserId`: Task Scheduler điền tài khoản đang tạo task.
export function buildTaskXml({ command, args, intervalMinutes, startAt }: TaskDefinition): string {
  return `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <Triggers>
    <TimeTrigger>
      <Repetition>
        <Interval>PT${intervalMinutes}M</Interval>
      </Repetition>
      <StartBoundary>${localTime(startAt)}</StartBoundary>
    </TimeTrigger>
  </Triggers>
  <Principals>
    <Principal id="Author">
      <LogonType>InteractiveToken</LogonType>
      <RunLevel>LeastPrivilege</RunLevel>
    </Principal>
  </Principals>
  <Settings>
    <MultipleInstancesPolicy>Parallel</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <StartWhenAvailable>true</StartWhenAvailable>
    <WakeToRun>false</WakeToRun>
    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>
    <Priority>4</Priority>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>${escape(command)}</Command>
      <Arguments>${escape(args.map(quote).join(' '))}</Arguments>
    </Exec>
  </Actions>
</Task>
`
}
