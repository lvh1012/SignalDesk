// Đổi template hoặc ngôn ngữ chỉ áp dụng cho tin ngắn tạo sau đó (FR-035).

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_TEMPLATE, type Template } from '../../src/shared/template'
import { createSummaryCore, fakeLlm, reply } from '../fixtures/summary'

const changed: Template = {
  instructions: 'Viết cho nhà đầu tư.',
  fields: [
    {
      id: 'market',
      label: 'Tác động tới thị trường',
      instruction: '1–2 câu về tác động.',
      kind: 'paragraph',
      required: true,
    },
    // Đổi nhãn một trường cũ: tin đã tạo vẫn giữ nhãn lúc tạo.
    { ...DEFAULT_TEMPLATE.fields[0]!, label: 'Tên bài' },
  ],
}
const changedReply = async () => ({
  ...reply(),
  output: { market: 'Giá tăng.', title: 'Tiêu đề mới' },
})

let dir: string
let llm: ReturnType<typeof fakeLlm>
let core: ReturnType<typeof createSummaryCore>

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'signaldesk-template-'))
  llm = fakeLlm()
  core = createSummaryCore(join(dir, 'app.db'), llm)
})

afterEach(() => {
  core.queue.cancel()
  core.db.close()
  rmSync(dir, { recursive: true, force: true })
})

async function summarize(id: number) {
  core.queue.run(id)
  await core.queue.idle()
  return core.articles.get(id)!
}

const labels = (article: Awaited<ReturnType<typeof summarize>>) =>
  article.brief!.fields.map((field) => field.label)

describe('đổi template', () => {
  it('tin cũ giữ nguyên, tin mới theo template mới, tạo lại dùng template và ngôn ngữ mới', async () => {
    const [first, second] = core.addArticles(2) as [number, number]
    const old = (await summarize(first)).brief!

    core.settings.saveTemplate(changed)
    core.settings.update({ 'summary.language': 'English' })
    llm.generate.mockImplementation(changedReply)

    expect(core.articles.get(first)!.brief).toEqual(old)

    expect(labels(await summarize(second))).toEqual(['Tác động tới thị trường', 'Tên bài'])
    expect(core.articles.get(first)!.brief).toEqual(old)

    const [request] = llm.generate.mock.lastCall!
    expect(Object.keys(request.schema['properties'] as object)).toEqual(['market', 'title'])
    expect(request.system).toContain('Viết cho nhà đầu tư.')
    expect(request.system).toContain('English')

    const regenerated = await summarize(first)
    expect(labels(regenerated)).toEqual(['Tác động tới thị trường', 'Tên bài'])
    expect(regenerated.brief!.language).toBe('English')
  })

  it('tạo lại thất bại sau khi đổi template thì giữ tin cũ', async () => {
    const [id] = core.addArticles(1) as [number]
    const old = (await summarize(id)).brief!

    core.settings.saveTemplate(changed)
    // LLM vẫn trả theo template cũ nên không đạt.
    const after = await summarize(id)

    expect(after).toMatchObject({ status: 'summarized', statusReason: 'invalid_output' })
    expect(after.brief).toEqual(old)
  })

  it('template đã lưu còn nguyên sau khi mở lại database', () => {
    core.settings.saveTemplate(changed)
    core.db.close()
    core = createSummaryCore(join(dir, 'app.db'), llm)
    expect(core.settings.getTemplate()).toEqual(changed)
  })
})
