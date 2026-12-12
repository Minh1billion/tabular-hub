import { CubeIcon } from '@/shared/components/ui/icons'
import { DOCS_URL } from '@/app/lib/links'

export function EngineLink() {
  return (
    <a href={DOCS_URL} target="_blank" rel="noreferrer" className="hm-engine">
      <CubeIcon />
      Tabular Manner
    </a>
  )
}
