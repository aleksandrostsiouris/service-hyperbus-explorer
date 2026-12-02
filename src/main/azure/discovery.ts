import { ServiceBusManagementClient } from '@azure/arm-servicebus'
import { SubscriptionClient } from '@azure/arm-resources-subscriptions'
import type { DiscoveredNamespace } from '@shared/types'
import { logActivity } from '../activity'
import { getCredential } from './auth'

/** List Service Bus namespaces across every subscription the account can read (needs Reader or higher). */
export async function discoverNamespaces(accountId: string): Promise<DiscoveredNamespace[]> {
  const credential = getCredential(accountId)
  const subscriptions = new SubscriptionClient(credential)
  const found: DiscoveredNamespace[] = []
  let skipped = 0

  for await (const sub of subscriptions.subscriptions.list()) {
    if (!sub.subscriptionId) continue
    try {
      const sb = new ServiceBusManagementClient(credential, sub.subscriptionId)
      for await (const ns of sb.namespaces.list()) {
        if (!ns.name || !ns.serviceBusEndpoint) continue
        found.push({
          subscriptionId: sub.subscriptionId,
          subscriptionName: sub.displayName ?? sub.subscriptionId,
          name: ns.name,
          fqdn: new URL(ns.serviceBusEndpoint).hostname,
          resourceGroup: /\/resourceGroups\/([^/]+)/i.exec(ns.id ?? '')?.[1] ?? '',
          location: ns.location ?? '',
          sku: ns.sku?.name ?? ''
        })
      }
    } catch {
      skipped++ // no Reader on this subscription, or the provider is not registered
    }
  }
  if (skipped > 0)
    logActivity('warn', 'connection', `Skipped ${skipped} subscription(s) where namespaces could not be listed (missing Reader role?)`)
  return found.sort((a, b) => a.name.localeCompare(b.name))
}
