import { Link } from 'react-router-dom'
import logo from '@/assets/logo.svg'

export function Brand() {
  return (
    <Link to="/" className="brand" aria-label="Tabular Hub home">
      <span className="brand-mark">
        <img src={logo} alt="" />
      </span>
      <span className="brand-name">
        Tabular<b>Hub</b>
      </span>
    </Link>
  )
}
