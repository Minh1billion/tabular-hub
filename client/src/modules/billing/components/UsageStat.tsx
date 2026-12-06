interface UsageStatProps {
  label: string
  value: string
  description: string
}

export function UsageStat({ label, value, description }: UsageStatProps) {
  return (
    <div>
      <div className="um-top">
        <span>{label}</span>
        <span className="vals">
          <b>{value}</b>
        </span>
      </div>
      <p className="um-sub">{description}</p>
    </div>
  )
}
