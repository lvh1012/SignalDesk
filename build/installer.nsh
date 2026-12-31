; Gỡ ứng dụng thì gỡ task crawl nền (contracts/background-run.md). Khi cập nhật, trình gỡ của bản cũ
; cũng chạy, nên phải giữ task trong trường hợp đó. Tên task trùng với TASK_NAME của connector.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    nsExec::Exec '"$SYSDIR\schtasks.exe" /delete /tn "SignalDesk\Background Crawl" /f'
    Pop $0
  ${endIf}
!macroend
