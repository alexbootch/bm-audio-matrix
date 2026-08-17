export type MatrixSource = {
  id: string
  label: string
}

export type MatrixOutput = {
  id: string
  label: string
  sourceId?: string
}

export type AtemCapabilities = {
  connected: boolean
  host?: string
  model: string
  apiVersion?: string
  routingAvailable: boolean
  sources: MatrixSource[]
  outputs: MatrixOutput[]
}
