import { Link } from 'react-router-dom'
import logo from '@/assets/logo.svg'
import { Wordmark } from './Wordmark'

export function Brand() {
  return (
    <Link to="/" className="brand" aria-label="Tabular Hub home">
      <span className="brand-mark">
        <img src={logo} alt="" />
      </span>
      <Wordmark className="brand-name" />
    </Link>
  )
}
