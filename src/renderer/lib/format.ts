/** "08:12" nếu là hôm nay, "Hôm qua 22:40", còn lại "29/12 · 18:00" (thêm năm nếu khác năm nay). */
export function formatTime(milliseconds: number, now = new Date()): string {
  const date = new Date(milliseconds)
  const time = date.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
  const yesterday = new Date(now)
  yesterday.setDate(yesterday.getDate() - 1)

  if (date.toDateString() === now.toDateString()) return time
  if (date.toDateString() === yesterday.toDateString()) return `Hôm qua ${time}`
  const day = date.toLocaleDateString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: date.getFullYear() === now.getFullYear() ? undefined : 'numeric',
  })
  return `${day} · ${time}`
}
