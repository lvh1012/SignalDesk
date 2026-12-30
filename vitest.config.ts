import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['tests/{unit,contract,integration}/**/*.test.ts'],
    environment: 'node',
    // Phase 1 chưa có test nào. Bỏ dòng này khi có test đầu tiên để glob sai không lọt qua.
    passWithNoTests: true,
  },
})
