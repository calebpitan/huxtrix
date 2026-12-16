import { defineHuxProject } from '@hux/testing/vitest'

export default defineHuxProject({ database: true, include: ['src/**/*.test.ts'] })
