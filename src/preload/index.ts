import { contextBridge, ipcRenderer } from 'electron'
import { channels, events } from '../shared/ipc'
import { buildApi } from './api'

contextBridge.exposeInMainWorld(
  'signaldesk',
  buildApi(ipcRenderer, Object.keys(channels), Object.keys(events)),
)
