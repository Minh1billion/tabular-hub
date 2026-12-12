import { CSSProperties } from 'react'

function Sk({ w = '100%', h = 14, r }: { w?: number | string; h?: number; r?: number }) {
  const style: CSSProperties = { width: w, height: h, borderRadius: r }
  return <span className="skeleton sk" style={style} />
}

function SkHead({ titleWidth }: { titleWidth: number }) {
  return (
    <div className="bl-head">
      <span className="bl-ico skeleton" />
      <Sk w={titleWidth} h={16} />
    </div>
  )
}

export function BillingSkeleton() {
  return (
    <div className="bl-layout" aria-hidden="true">
      <div className="bl-main">
        <div className="plans">
          {[0, 1, 2].map((index) => (
            <article key={index} className="plan">
              <header className="plan-head">
                <span className="plan-ico skeleton" />
                <Sk w={72} h={18} />
              </header>
              <Sk w={110} h={34} />
              <div className="plan-specs">
                {[0, 1, 2, 3, 4, 5].map((row) => (
                  <div key={row}>
                    <Sk w={84} h={13} />
                    <Sk w={48} h={13} />
                  </div>
                ))}
              </div>
              <Sk h={40} r={10} />
            </article>
          ))}
        </div>

        <section className="panel usage">
          <SkHead titleWidth={110} />
          <div className="usage-grid">
            {[0, 1].map((index) => (
              <div key={index}>
                <div className="um-top">
                  <Sk w={90} h={14} />
                  <Sk w={80} h={12} />
                </div>
                <Sk h={12} />
              </div>
            ))}
            {[0, 1, 2, 3].map((index) => (
              <div key={index}>
                <div className="um-top">
                  <Sk w={120} h={14} />
                  <Sk w={52} h={12} />
                </div>
                <Sk w="90%" h={13} />
              </div>
            ))}
          </div>
        </section>
      </div>

      <aside className="bl-aside">
        <div className="panel faq">
          <SkHead titleWidth={96} />
          {[0, 1, 2].map((index) => (
            <div key={index} className="faq-skel">
              <Sk w={index === 1 ? '78%' : '88%'} h={14} />
              <Sk w={15} h={15} r={4} />
            </div>
          ))}
        </div>
        <div className="panel report">
          <SkHead titleWidth={150} />
          <Sk h={14} />
          <Sk w="70%" h={14} />
          <Sk w={128} h={32} r={10} />
        </div>
      </aside>
    </div>
  )
}
