const PREFIX = /^Node '.*?' \(.*?\) failed schema inference:\s*/

function clean(text: string) {
  return text
    .replace(/\s+for node '[^']*'/i, '')
    .replace(/\bnode '[0-9a-f]{8}-[0-9a-f-]{27}'/gi, 'this node')
    .trim()
}

export interface ErrorText {
  summary: string
  details: string
  cascade: boolean
}

export function describeError(error: string): ErrorText {
  const [first, ...rest] = error.replace(PREFIX, '').split('\n\n')
  return { summary: clean(first), details: clean(rest.join('\n\n')), cascade: PREFIX.test(error) }
}

export function shortErrorMessage(error: string) {
  return describeError(error).summary
}
