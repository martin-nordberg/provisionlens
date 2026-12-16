import { z } from 'zod'

// Zod compiles fast object parsers with `new Function` after probing whether eval works, and the probe alone trips the
// Content-Security-Policy's script-src (public/_headers; code review 2026-12-15, S4). Under the policy the compiled
// path is off anyway, so this skips the probe. Zod reads the setting as each object schema is built, so the app's and
// the workers' entry points import this module first.
z.config({ jitless: true })
