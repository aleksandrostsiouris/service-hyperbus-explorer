import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

/** Generate C# classes for an AsyncAPI document into `directory` with AsyncAPI Modelina. */
export async function generateCSharp(asyncapi: string, namespace: string, directory: string): Promise<string[]> {
  // loaded on demand: it is large and only needed for this export
  const loaded = await import('@asyncapi/modelina')
  const { CSharpFileGenerator } = (loaded as unknown as { default?: typeof loaded }).default ?? loaded

  const generator = new CSharpFileGenerator({
    collectionType: 'List',
    autoImplementedProperties: true,
    presets: [
      {
        class: {
          // keep the JSON names, so System.Text.Json reads the messages as they are sent
          property: ({ content, property }) => `[JsonPropertyName(${JSON.stringify(property.unconstrainedPropertyName)})]\n${content}`
        }
      }
    ]
  })
  await generator.generateToFiles(asyncapi, directory, { namespace })

  const files = (await readdir(directory)).filter((f) => f.endsWith('.cs')).sort()
  for (const file of files) {
    const path = join(directory, file)
    await writeFile(path, `using System.Text.Json.Serialization;\n${await readFile(path, 'utf8')}`, 'utf8')
  }
  return files
}
