import { Atem, AtemConnectionStatus } from 'atem-connection'
import type { AtemCapabilities } from './types.js'

const offlineCapabilities: AtemCapabilities = {
  connected: false,
  model: '',
  routingAvailable: false,
  sources: [],
  outputs: [],
}

export class AtemService {
  private atem = new Atem()
  private lastError?: string
  private connectedHost?: string

  constructor() {
    this.atem.on('error', (message) => {
      this.lastError = message
    })
  }

  async connect(host: string, port = 9910): Promise<AtemCapabilities> {
    await this.atem.disconnect().catch(() => undefined)
    this.lastError = undefined
    await this.atem.connect(host, port)
    this.connectedHost = host
    await this.waitForInitialState()
    return this.capabilities()
  }

  async disconnect(): Promise<void> {
    await this.atem.disconnect()
    this.lastError = undefined
    delete this.connectedHost
  }

  async route(outputId: string, sourceId: string) {
    const routing = this.atem.state?.fairlight?.audioRouting
    if (this.atem.status !== AtemConnectionStatus.CONNECTED || !routing) {
      throw new Error('ATEM audio routing is not available')
    }
    if (!routing.outputs[Number(outputId)] || !routing.sources[Number(sourceId)]) {
      throw new Error('Unknown routing source or output')
    }

    await this.atem.setFairlightAudioRoutingOutputProperties(Number(outputId), {
      sourceId: Number(sourceId),
    })
    return { outputId, sourceId }
  }

  async applyRoutes(routes: Record<string, string>) {
    const routing = this.atem.state?.fairlight?.audioRouting
    if (this.atem.status !== AtemConnectionStatus.CONNECTED || !routing) {
      throw new Error('ATEM audio routing is not available')
    }

    let skippedNoAudio = 0
    const changes = Object.entries(routes).filter(([outputId, sourceId]) => {
      const output = routing.outputs[Number(outputId)]
      if (!output) throw new Error(`Unknown routing output: ${outputId}`)
      if (!routing.sources[Number(sourceId)]) {
        if (Number(sourceId) === 0xffffffff) {
          skippedNoAudio += 1
          return false
        }
        throw new Error(`Unknown routing source ${sourceId} for ${output.name} (${outputId})`)
      }
      return String(output.sourceId) !== sourceId
    })

    for (const [outputId, sourceId] of changes) {
      await this.atem.setFairlightAudioRoutingOutputProperties(Number(outputId), {
        sourceId: Number(sourceId),
      })
    }

    return { routes: Object.fromEntries(changes), changes: changes.length, skippedNoAudio }
  }

  private async waitForInitialState(): Promise<void> {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      if (this.atem.status === AtemConnectionStatus.CONNECTED && this.atem.state?.fairlight?.audioRouting) return
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
  }

  capabilities(): AtemCapabilities {
    const state = this.atem.state
    if (!state || this.atem.status !== AtemConnectionStatus.CONNECTED) return offlineCapabilities

    const routing = state.fairlight?.audioRouting
    const sources = routing
      ? Object.entries(routing.sources).map(([id, source]) => ({
          // The record key is the protocol's unique routing id. audioSourceId
          // alone is shared by channel pairs such as Input 1 1/2 and 1 3/4.
          id,
          label: source.name || `SOURCE ${source.audioSourceId}`,
        }))
      : []
    const outputs = routing
      ? Object.entries(routing.outputs).map(([id, output]) => ({
          // As above, the record key distinguishes every output channel pair.
          id,
          label: output.name || `OUTPUT ${output.audioOutputId}`,
          sourceId: String(output.sourceId),
        }))
      : []

    return {
      connected: true,
      ...(this.connectedHost ? { host: this.connectedHost } : {}),
      model: state.info.productIdentifier ?? 'Blackmagic ATEM',
      apiVersion: String(state.info.apiVersion),
      routingAvailable: Boolean(routing),
      sources,
      outputs,
    }
  }

  status() {
    return { ...this.capabilities(), error: this.lastError }
  }
}
