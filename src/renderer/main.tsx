// Stub của Phase 1. T023 dựng khung giao diện bốn màn hình.
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

const root = document.getElementById('root')
if (!root) throw new Error('Thiếu phần tử #root trong index.html')

createRoot(root).render(
  <StrictMode>
    <h1>SignalDesk</h1>
  </StrictMode>,
)
