// @vitest-environment node
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { toAsyncApi } from '@shared/topology/asyncapi'
import { withTypeNames } from '@shared/topology/csharp'
import { emptyTopology, type Topology } from '@shared/topology/model'
import { generateCSharp } from './csharp'

const topology: Topology = {
  ...emptyTopology(),
  name: 'CRM',
  topics: [{ id: 't1', name: 'crm-events', defaultMessageTimeToLive: 'P14D', duplicateDetection: false, messageIds: ['m1'] }],
  messages: [
    {
      id: 'm1',
      name: 'OrderCreated',
      payloadSchema: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          createdAt: { type: 'string', format: 'date-time' },
          status: { type: 'string', enum: ['new', 'paid'] },
          customer: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] },
          lines: { type: 'array', items: { type: 'object', properties: { sku: { type: 'string' }, qty: { type: 'integer' } } } }
        },
        required: ['id']
      }
    }
  ]
}

const hasDotnet = (() => {
  try {
    execFileSync('dotnet', ['--version'], { stdio: 'pipe' })
    return true
  } catch {
    return false
  }
})()

describe('generateCSharp', () => {
  it('writes named classes that compile', { timeout: 180_000 }, async () => {
    const dir = mkdtempSync(join(tmpdir(), 'csharp-'))
    try {
      const files = await generateCSharp(toAsyncApi(withTypeNames(topology), { mode: 'overview' }), 'Crm.Contracts', dir)
      expect(files).toEqual(
        expect.arrayContaining(['OrderCreated.cs', 'OrderCreatedCustomer.cs', 'OrderCreatedLinesItem.cs', 'OrderCreatedStatus.cs'])
      )
      expect(files.join()).not.toContain('Anonymous')
      const main = readFileSync(join(dir, 'OrderCreated.cs'), 'utf8')
      expect(main).toContain('namespace Crm.Contracts')
      expect(main).toContain('[JsonPropertyName("createdAt")]')
      expect(main).toContain('System.Guid Id')
      expect(main).not.toContain('AdditionalProperties')

      if (hasDotnet) {
        writeFileSync(
          join(dir, 'contracts.csproj'),
          '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net8.0</TargetFramework></PropertyGroup></Project>'
        )
        execFileSync('dotnet', ['build', '--nologo'], { cwd: dir, stdio: 'pipe' })
      }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
