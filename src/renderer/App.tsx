import { useState } from 'react'
import { ArticlesPage } from './features/articles/ArticlesPage'
import { SettingsPage } from './features/settings/SettingsPage'
import { SourcesPage } from './features/sources/SourcesPage'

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
        <div className="brand">SignalDesk</div>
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
      {screen.id === 'articles' ? (
        <ArticlesPage
          onShowSources={() => setScreen(SCREENS[1])}
          onShowSettings={() => setScreen(SCREENS[3])}
        />
      ) : screen.id === 'sources' ? (
        <SourcesPage />
      ) : screen.id === 'settings' ? (
        <SettingsPage />
      ) : (
        <main className="placeholder">
          <h1>{screen.label}</h1>
          <p className="muted">Chưa có nội dung.</p>
        </main>
      )}
    </div>
  )
}
