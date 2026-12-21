import { createRoot } from 'react-dom/client'
import './styles.css'
import { App } from './App'

// Route scripted closes through the same save and tray policy as the native X.
window.close = () => { void window.kq.invoke('window:close') }

createRoot(document.getElementById('root')!).render(<App />)
