export interface MaintenanceConfig {
  /** `MAINTENANCE_MODE` is `true` or `1`. */
  enabled: boolean
  /** `MAINTENANCE_UNTIL`, free text shown as "Back by …", such as `2:30 PM WAT`. */
  until?: string
}

const ENABLED_VALUES = new Set(['true', '1'])

/**
 * Reads maintenance mode from the environment on every call, so the proxy picks up the values the
 * server was started with rather than ones inlined at build time.
 */
export function getMaintenanceConfig(env: NodeJS.ProcessEnv = process.env): MaintenanceConfig {
  const enabled = ENABLED_VALUES.has(env.MAINTENANCE_MODE?.trim().toLowerCase() ?? '')
  const until = env.MAINTENANCE_UNTIL?.trim()

  return { enabled, until: until === '' ? undefined : until }
}
