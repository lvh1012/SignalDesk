// Phản hồi streaming giả của Messages API, dùng cho test connector (T048) và e2e (T074).

export interface FakeMessage {
  text: string
  model?: string
  stopReason?: string
}

/** Khối `thinking` đứng trước khối `text`, như model thật. */
export function sseMessage({ text, model = 'claude-haiku-5-5', stopReason = 'end_turn' }: FakeMessage) {
  const events: [string, object][] = [
    [
      'message_start',
      {
        message: {
          id: 'msg_test',
          type: 'message',
          role: 'assistant',
          model,
          content: [],
          stop_reason: null,
          stop_sequence: null,
          usage: { input_tokens: 1, output_tokens: 1 },
        },
      },
    ],
    ['content_block_start', { index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } }],
    ['content_block_stop', { index: 0 }],
    ['content_block_start', { index: 1, content_block: { type: 'text', text: '' } }],
    ['content_block_delta', { index: 1, delta: { type: 'text_delta', text } }],
    ['content_block_stop', { index: 1 }],
    ['message_delta', { delta: { stop_reason: stopReason, stop_sequence: null }, usage: { output_tokens: 5 } }],
    ['message_stop', {}],
  ]
  return events
    .map(([event, data]) => `event: ${event}\ndata: ${JSON.stringify({ type: event, ...data })}\n\n`)
    .join('')
}

/** Đầu ra hợp lệ theo template mặc định. */
export const BRIEF_OUTPUT = {
  title: 'Tiêu đề tin ngắn',
  summary: 'Câu tóm tắt thứ nhất. Câu tóm tắt thứ hai.',
  key_points: ['Ý một', 'Ý hai', 'Ý ba'],
  topics: ['Chủ đề'],
}
