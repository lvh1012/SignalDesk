// Dựng schema đầu ra từ template và kiểm tra kết quả (contracts/summary-output.md, FR-034).

import * as z from 'zod'
import type { BriefField } from '../../../shared/brief'
import type { Template, TemplateField } from '../../../shared/template'
import type { JsonSchema } from '../ports'

const STRING = { type: 'string' }
const LIST = { type: 'array', items: STRING }

/** Không dùng `minLength`, `minItems` hay `nullable`: API không hỗ trợ. */
export function buildOutputSchema({ fields }: Template): JsonSchema {
  return {
    type: 'object',
    additionalProperties: false,
    required: fields.map((field) => field.id),
    properties: Object.fromEntries(
      fields.map(({ id, label, instruction, kind, required }) => {
        const value = kind === 'list' ? LIST : STRING
        return [
          id,
          {
            ...(required ? value : { anyOf: [value, { type: 'null' }] }),
            description: `${label}: ${instruction}`,
          },
        ]
      }),
    ),
  }
}

const text = z.string().trim()
const list = z.array(text).transform((items) => items.filter(Boolean))

function valueSchema({ kind, required }: TemplateField) {
  if (kind === 'list') return required ? list.refine((items) => items.length > 0) : list.nullable()
  return required ? text.min(1) : text.nullable()
}

/** Trả null nếu đầu ra không đúng template. Trường không bắt buộc bị trống được bỏ đi. */
export function parseOutput(template: Template, output: unknown): BriefField[] | null {
  const shape = Object.fromEntries(template.fields.map((field) => [field.id, valueSchema(field)]))
  const parsed = z.strictObject(shape).safeParse(output)
  if (!parsed.success) return null
  return template.fields.flatMap(({ id, label, kind }) => {
    const value = parsed.data[id]
    return value?.length ? [{ label, kind, value }] : []
  })
}
