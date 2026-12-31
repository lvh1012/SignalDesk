// Template của tin ngắn (data-model.md, Template).

import * as z from 'zod'

export const FIELD_KINDS = ['paragraph', 'list'] as const

const templateFieldSchema = z.strictObject({
  /** Khóa trong JSON của LLM, nên chỉ dùng ký tự mà API chấp nhận. */
  id: z.string().regex(/^[a-zA-Z0-9_.-]{1,64}$/),
  label: z.string().trim().min(1, 'Nhập tên trường.').max(80, 'Tên trường tối đa 80 ký tự.'),
  instruction: z
    .string()
    .trim()
    .min(1, 'Nhập hướng dẫn cho trường.')
    .max(1000, 'Hướng dẫn tối đa 1.000 ký tự.'),
  kind: z.enum(FIELD_KINDS),
  required: z.boolean(),
})
export type TemplateField = z.infer<typeof templateFieldSchema>

// Thông báo lỗi hiện ở màn hình Template, nơi validate bằng chính schema này.
export const templateSchema = z.strictObject({
  instructions: z.string().max(4000, 'Hướng dẫn chung tối đa 4.000 ký tự.'),
  fields: z
    .array(templateFieldSchema)
    .min(1, 'Cần ít nhất một trường.')
    .max(20, 'Tối đa 20 trường.')
    .refine(
      (fields) => new Set(fields.map((field) => field.id)).size === fields.length,
      'Trùng id của trường.',
    )
    .superRefine((fields, context) => {
      const seen = new Set<string>()
      fields.forEach((field, index) => {
        // Bộ gõ có thể tạo Unicode tổ hợp, nhìn giống hệt nhưng khác mã.
        const label = field.label.normalize('NFC').toLocaleLowerCase('vi')
        if (seen.has(label)) {
          context.addIssue({ code: 'custom', path: [index, 'label'], message: 'Tên trường bị trùng.' })
        }
        seen.add(label)
      })
    })
    .refine((fields) => fields.some((field) => field.required), 'Cần ít nhất một trường bắt buộc.'),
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
