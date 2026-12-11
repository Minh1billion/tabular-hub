import { inputColumns } from '../lib/params'
import { FormulaBuilder } from './FormulaBuilder'
import { ParamContext } from './ParamControls'

interface ExpressionFieldProps {
  value: unknown
  onChange: (value: unknown) => void
  ctx: ParamContext
  nodeType: string
}

export function ExpressionField({ value, onChange, ctx, nodeType }: ExpressionFieldProps) {
  const columns = inputColumns(ctx.schema, undefined, ctx.inPorts)
  return (
    <div className="expr">
      <FormulaBuilder onNote={ctx.onFormulaNote} draftKey={`${ctx.workspaceId}:${ctx.nodeId}`} value={typeof value === 'string' ? value : ''} onChange={onChange} columns={columns} nodeType={nodeType} />
    </div>
  )
}
