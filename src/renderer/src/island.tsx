import { createRoot } from 'react-dom/client'
import './styles.css'
import { Island } from './components/Island'

createRoot(document.getElementById('root')!).render(<Island desktop onActivate={() => {}} />)
