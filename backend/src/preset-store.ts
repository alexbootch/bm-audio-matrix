import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

export type StoredPreset = {
  id: string
  name: string
  routes: Record<string, string>
}

type PresetDatabase = Record<string, StoredPreset[]>

export class PresetStore {
  private readonly filePath: string
  private database: PresetDatabase = {}

  constructor(dataDirectory = 'data') {
    this.filePath = join(dataDirectory, 'presets.json')
  }

  async initialize() {
    await mkdir(dirname(this.filePath), { recursive: true })
    try {
      this.database = JSON.parse(await readFile(this.filePath, 'utf8')) as PresetDatabase
    } catch {
      this.database = {}
    }
  }

  list(host: string) {
    return this.database[host] ?? []
  }

  async save(host: string, preset: StoredPreset) {
    this.database[host] = [...this.list(host), preset]
    await this.persist()
    return this.list(host)
  }

  async remove(host: string, presetId: string) {
    this.database[host] = this.list(host).filter((preset) => preset.id !== presetId)
    await this.persist()
    return this.list(host)
  }

  private async persist() {
    const temporaryPath = `${this.filePath}.tmp`
    await writeFile(temporaryPath, JSON.stringify(this.database), 'utf8')
    await rename(temporaryPath, this.filePath)
  }
}
