// Template của tin ngắn (data-model.md, Template).

import * as z from 'zod'

export const FIELD_KINDS = ['paragraph', 'list'] as const

const templateFieldSchema = z.strictObject({
  /** Khóa trong JSON của LLM, nên chỉ dùng ký tự mà API chấp nhận. */
  id: z.string().regex(/^[a-zA-Z0-9_.-]{1,64}$/),
  label: z.string().trim().min(1).max(80),
  instruction: z.string().trim().min(1).max(1000),
  kind: z.enum(FIELD_KINDS),
  required: z.boolean(),
})
export type TemplateField = z.infer<typeof templateFieldSchema>

const unique = (values: string[]) => new Set(values).size === values.length

export const templateSchema = z.strictObject({
  instructions: z.string().max(4000),
  fields: z
    .array(templateFieldSchema)
    .min(1)
    .max(20)
    .refine((fields) => unique(fields.map((field) => field.id)), 'Trùng id của trường')
    .refine(
      (fields) => unique(fields.map((field) => field.label.toLocaleLowerCase('vi'))),
      'Trùng tên trường',
    )
    .refine((fields) => fields.some((field) => field.required), 'Cần ít nhất một trường bắt buộc'),
})
export type Template = z.infer<typeof templateSchema>

export const DEFAULT_TEMPLATE: Template = {
  instructions:
    'Viết ngắn gọn, khách quan, chỉ dựa trên bài viết. Toàn bộ tin ngắn không quá 200 từ.',
  fields: [
    {
      id: 'title',
      label: 'Tiêu đề',
      instruction: 'Một tiêu đề ngắn nói đúng ý chính của bài.',
      kind: 'paragraph',
      required: true,
    },
    {
      id: 'summary',
      label: 'Tóm tắt',
      instruction: '2–3 câu tóm tắt nội dung bài.',
      kind: 'paragraph',
      required: true,
    },
    {
      id: 'key_points',
      label: 'Điểm chính',
      instruction: '3–5 ý quan trọng nhất, mỗi ý một câu ngắn.',
      kind: 'list',
      required: true,
    },
    {
      id: 'topics',
      label: 'Chủ đề',
      instruction: '1–3 chủ đề của bài, mỗi chủ đề vài từ.',
      kind: 'list',
      required: false,
    },
  ],
}
