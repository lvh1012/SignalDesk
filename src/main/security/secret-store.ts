// Bí mật được mã hóa bằng `safeStorage` trước khi vào database (FR-038).
// Giá trị gốc không rời tiến trình Main.

import type { DatabaseSync } from 'node:sqlite'

export const API_KEY = 'anthropic-api-key'

/** `safeStorage` của Electron. */
export interface Crypto {
  encryptStringAsync(text: string): Promise<Buffer>
  decryptStringAsync(data: Buffer): Promise<{ result: string; shouldReEncrypt: boolean }>
}

export function createSecretStore(db: DatabaseSync, crypto: Crypto) {
  const read = (name: string) =>
    db.prepare('SELECT ciphertext FROM secrets WHERE name = ?').get(name)?.['ciphertext']

  async function set(name: string, value: string): Promise<void> {
    const ciphertext = await crypto.encryptStringAsync(value)
    db.prepare(
      'INSERT INTO secrets (name, ciphertext) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET ciphertext = excluded.ciphertext',
    ).run(name, ciphertext)
  }

  async function get(name: string): Promise<string | null> {
    const ciphertext = read(name)
    if (!ciphertext) return null
    const { result, shouldReEncrypt } = await crypto.decryptStringAsync(
      Buffer.from(ciphertext as Uint8Array),
    )
    if (shouldReEncrypt) await set(name, result)
    return result
  }

  return {
    set,
    get,
    has: (name: string) => read(name) !== undefined,
    /** Bốn ký tự cuối để người dùng nhận ra key; null nếu không có hoặc không giải mã được. */
    async hint(name: string): Promise<string | null> {
      try {
        return (await get(name))?.slice(-4) ?? null
      } catch {
        return null
      }
    },
    delete(name: string): void {
      db.prepare('DELETE FROM secrets WHERE name = ?').run(name)
    },
  }
}
export type SecretStore = ReturnType<typeof createSecretStore>
