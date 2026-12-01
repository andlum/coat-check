import { sql } from 'drizzle-orm'
import { afterAll, describe, expect, it } from 'vitest'

import { drivers } from './drivers.js'

describe.each(drivers)('$name', ({ open }) => {
  const { db, close } = open()
  afterAll(close)

  it('reaches the test database', async () => {
    const [row] = await db.select({ name: sql<string>`current_database()` }).from(sql`(select 1) as one`)
    expect(row?.name).toBe('coat_check_test')
  })
})
