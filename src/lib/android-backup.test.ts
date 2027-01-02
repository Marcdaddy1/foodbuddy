import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (path: string) => readFileSync(`android/app/src/main/${path}`, 'utf-8')

// The privacy policy promises the profile stays on the phone (CLAUDE.md rule 3).
describe('Android backup', () => {
  it('is off, for cloud backups and for moving to a new phone', () => {
    const manifest = read('AndroidManifest.xml')
    expect(manifest).toContain('android:allowBackup="false"')
    expect(manifest).toContain('android:dataExtractionRules="@xml/data_extraction_rules"')
    const rules = read('res/xml/data_extraction_rules.xml')
    for (const section of ['cloud-backup', 'device-transfer']) {
      const body = rules.split(`<${section}>`)[1].split(`</${section}>`)[0]
      for (const domain of ['root', 'file', 'database', 'sharedpref', 'external']) {
        expect(body).toContain(`<exclude domain="${domain}" />`)
      }
    }
  })
})
