import { useState } from 'react'

const SCREENS = [
  { id: 'articles', label: 'Tin' },
  { id: 'sources', label: 'Nguồn' },
  { id: 'template', label: 'Template' },
  { id: 'settings', label: 'Cài đặt' },
] as const

type Screen = (typeof SCREENS)[number]

export function App() {
  const [screen, setScreen] = useState<Screen>(SCREENS[0])

  return (
    <div className="app">
      <nav className="sidebar" aria-label="Màn hình chính">
        <ul>
          {SCREENS.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                aria-current={item.id === screen.id ? 'page' : undefined}
                onClick={() => setScreen(item)}
              >
                {item.label}
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <main>
        <h1>{screen.label}</h1>
        <p className="muted">Chưa có nội dung.</p>
      </main>
    </div>
  )
}
