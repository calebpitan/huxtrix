import { defineHuxProject } from '@hux/testing/vitest'

export default defineHuxProject({ database: false, include: ['src/**/*.test.ts'] })
