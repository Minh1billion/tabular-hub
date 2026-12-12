import { ComponentType, SVGProps } from 'react'

interface PanelHeadProps {
  icon: ComponentType<SVGProps<SVGSVGElement>>
  accent: string
  title: string
}

export function PanelHead({ icon: Icon, accent, title }: PanelHeadProps) {
  return (
    <div className="bl-head">
      <span className="bl-ico" style={{ ['--accent' as string]: accent }}>
        <Icon />
      </span>
      <h3>{title}</h3>
    </div>
  )
}
