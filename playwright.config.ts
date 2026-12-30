import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests/e2e',
  // Ứng dụng dùng khóa single-instance nên các test không chạy song song.
  workers: 1,
  forbidOnly: !!process.env.CI,
  reporter: 'list',
})
